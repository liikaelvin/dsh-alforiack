/**
 * lib/idle-wake.js —— **空闲唤醒决策层**（模型只决策；执行全部走注入回调）
 *
 * 口径（2026-12-19 / 所有者）：
 *  - 模型只决定：none／message／diary／ask-consent／tool（动作 JSON 形状由 `lib/idle-prompt.js` 声明）；
 *  - 无模型／模型不可用 ⇒ 记 gap，**不伪造**动作；
 *  - 动作执行全部通过注入回调：
 *      deliverMessage({ messages, tool?, kind })
 *      writeDiary({ diary })
 *      executeTool({ tool, args })
 *    本件不自己写 turns／日记／执行工具；回调缺失只记 gap；
 *  - 安全门：
 *      * 第三方能力（needsConsent 候选）未获用户 grant ⇒ **绝不 executeTool**，记为 consent-required；
 *      * 已 grant 才 executeTool（同意仅来自既有 `idle-consent.js`，模型不能自授）；
 *      * 内建 direct 候选（message/diary）不得通过 tool 动作执行；
 *      * 未知／不可用候选拒绝并可见 gap；
 *      * 坏同意文件 fail-visible：记 gap、不覆盖、不调模型、不执行；
 *  - 不新增任何状态文件／定时器／第二记忆；仅 ask-consent 经既有 `requestIdleConsent` 写同意运行态。
 */
import { existsSync, readFileSync } from 'node:fs';

import { XinyunError } from './errors.js';
import { buildIdlePrompt } from './idle-prompt.js';
import { checkIdleConsent, loadIdleConsent, requestIdleConsent } from './idle-consent.js';
import { BUILTIN_CANDIDATE_IDS, isSafeToolName, sanitizeIdleText } from './idle-candidates.js';
import { createDshLlmPort } from './dsh-llm-port.js';

export const IDLE_WAKE_SCHEMA = 'xinyun-idle-wake/v1';
export const IDLE_WAKE_ACTIONS = Object.freeze(['none', 'message', 'diary', 'ask-consent', 'tool']);

const SYSTEM_PROMPT = '你此刻空闲。只按提示词里的「回答形状」输出一个 JSON 对象，不要输出其它文字。';

// 仅隔离 lab：用固定文件代替模型选择，用于验证“选择之后”的授权/执行链路；
// 生产不设置 XINYUN_LAB_IDLE_ACTION_FILE，仍然调用真实模型。
function labStubReplyOf() {
  const file = process.env.XINYUN_LAB_IDLE_ACTION_FILE;
  if (typeof file !== 'string' || file.trim() === '') return null;
  try {
    if (!existsSync(file)) return null;
    return readFileSync(file, 'utf8').trim();
  } catch {
    return null;
  }
}

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';
const messageOf = (error) => (error instanceof Error ? error.message : String(error));

function fail(message) {
  throw new XinyunError('INVALID_INPUT', `[idle-wake] ${message}`, { stage: 'idle-wake' });
}

function requireText(value, where) {
  if (!isNonEmptyText(value)) fail(`${where} 必须显式传入（非空字符串）`);
  return value.trim();
}

function sanitizeGap(text) {
  return sanitizeIdleText(String(text ?? ''), 240) || '（空 gap）';
}

function gapResult(gap, extra = {}) {
  return {
    ok: false,
    kind: extra.kind ?? 'gap',
    action: extra.action ?? null,
    ...(extra.tool === undefined ? {} : { tool: extra.tool }),
    ...(extra.messages === undefined ? {} : { messages: extra.messages }),
    ...(extra.consent === undefined ? {} : { consent: extra.consent }),
    ...(extra.delivered === undefined ? {} : { delivered: extra.delivered }),
    ...(extra.executed === undefined ? {} : { executed: extra.executed }),
    reflections: Array.isArray(extra.reflections) ? [...extra.reflections] : [],
    gaps: [sanitizeGap(gap), ...(Array.isArray(extra.gaps) ? extra.gaps.map(sanitizeGap) : [])],
  };
}

function normalizeCandidates(value) {
  if (Array.isArray(value)) return value.filter(isRecord);
  if (isRecord(value) && Array.isArray(value.candidates)) return value.candidates.filter(isRecord);
  return null;
}

function candidateOf(candidateList, tool) {
  return candidateList.find((candidate) => candidate.id === tool || candidate.name === tool) ?? null;
}

function isBuiltinDirect(candidate, tool) {
  return BUILTIN_CANDIDATE_IDS.includes(tool)
    || candidate.kind === 'builtin'
    || candidate.execution === 'direct';
}

/* ────────────────────────── 单 JSON 严格解析 ────────────────────────── */

function parseFail(gap) {
  return { ok: false, action: null, gap };
}

/**
 * 严格解析模型回复：只接受**单个** JSON 对象；明确容忍且仅容忍一个 ```json / ``` 代码围栏。
 * 围栏外有文字／多个 JSON／尾随内容／非法动作/形状 ⇒ 拒绝（不迁就模型错误）。
 */
export function parseIdleWakeOutput(raw) {
  if (typeof raw !== 'string') return parseFail('模型回复不是字符串');
  let text = raw.trim();
  if (text === '') return parseFail('模型回复为空');
  if (text.startsWith('```')) {
    const match = /^```(?:json|JSON)?[ \t]*\r?\n([\s\S]*?)\r?\n?```$/u.exec(text);
    if (match === null) return parseFail('模型回复的代码围栏不合法或围栏外有多余内容');
    text = match[1].trim();
    if (text === '' || text.includes('```')) return parseFail('模型回复的代码围栏内不是单个 JSON');
  }
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return parseFail('模型回复不是合法 JSON');
  }
  if (!isRecord(value)) return parseFail('模型回复的 JSON 顶层不是对象');
  const action = value.action;
  if (typeof action !== 'string' || !IDLE_WAKE_ACTIONS.includes(action)) {
    return parseFail(`模型动作不在允许集合（none/message/diary/ask-consent/tool；实得 ${JSON.stringify(action) ?? 'undefined'}）`);
  }

  if (action === 'none') {
    return { ok: true, action: { action: 'none' } };
  }

  if (action === 'message') {
    const messages = value.messages;
    if (!Array.isArray(messages) || messages.length === 0) {
      return parseFail('message 动作需要非空字符串数组 messages', 'message');
    }
    if (messages.some((item) => !isNonEmptyText(item))) {
      return parseFail('message 动作的 messages 必须每项都是非空字符串', 'message');
    }
    return { ok: true, action: { action: 'message', messages: messages.map((item) => item.trim()) } };
  }

  if (action === 'diary') {
    if (!isNonEmptyText(value.diary)) {
      return parseFail('diary 动作需要非空字符串 diary', 'diary');
    }
    return { ok: true, action: { action: 'diary', diary: value.diary.trim() } };
  }

  if (action === 'ask-consent') {
    const tool = typeof value.tool === 'string' ? value.tool.trim() : '';
    if (!isSafeToolName(tool)) {
      return parseFail('ask-consent 动作需要合法工具名 tool', 'ask-consent');
    }
    let messages;
    if (value.messages !== undefined) {
      if (!Array.isArray(value.messages) || value.messages.some((item) => !isNonEmptyText(item))) {
        return parseFail('ask-consent 动作的 messages 必须是字符串数组（给了的话）', 'ask-consent');
      }
      messages = value.messages.map((item) => item.trim());
    }
    return { ok: true, action: { action: 'ask-consent', tool, ...(messages === undefined ? {} : { messages }) } };
  }

  // action === 'tool'
  const tool = typeof value.tool === 'string' ? value.tool.trim() : '';
  if (!isSafeToolName(tool)) {
    return parseFail('tool 动作需要合法工具名 tool', 'tool');
  }
  if (value.args !== undefined && !isRecord(value.args)) {
    return parseFail('tool 动作的 args 必须是对象（给了的话）', 'tool');
  }
  return { ok: true, action: { action: 'tool', tool, args: value.args === undefined ? {} : value.args } };
}

/* ────────────────────────── 模型口 ────────────────────────── */

function normalizeReply(raw) {
  if (typeof raw === 'string') return raw;
  if (isRecord(raw) && typeof raw.text === 'string') return raw.text;
  if (isRecord(raw) && typeof raw.content === 'string') return raw.content;
  return null;
}

async function resolveModel(input, promptText, deadline) {
  const llm = input.llm;
  if (llm !== undefined && llm !== null) {
    if (isRecord(llm) && typeof llm.complete === 'function') {
      return {
        call: () => llm.complete({
          system: SYSTEM_PROMPT,
          messages: [{ role: 'user', content: promptText }],
          prompt: promptText,
          text: promptText,
          ...(deadline === undefined ? {} : { deadline }),
        }),
        gap: null,
      };
    }
    if (typeof llm === 'function') {
      return {
        call: () => llm({
          system: SYSTEM_PROMPT,
          messages: [{ role: 'user', content: promptText }],
          prompt: promptText,
          text: promptText,
          ...(deadline === undefined ? {} : { deadline }),
        }),
        gap: null,
      };
    }
    return { call: null, gap: '空闲唤醒未调用模型：注入的 llm 既无 complete 方法也不是函数' };
  }
  const ctx = input.ctx ?? null;
  if (ctx === null || ctx === undefined) {
    return { call: null, gap: '空闲唤醒未调用模型：无宿主 ctx（模型不可用）' };
  }
  const port = createDshLlmPort(ctx, {
    ...(isRecord(input.llmConfig) ? input.llmConfig : {}),
    ...(input.signal instanceof AbortSignal ? { signal: input.signal } : {}),
  });
  let available = false;
  try {
    available = await port.modelAvailable({});
  } catch {
    available = false;
  }
  if (available !== true) {
    return { call: null, gap: '空闲唤醒未调用模型：宿主模型不可用（ctx/selection 未就绪或模型不存在）' };
  }
  return {
    call: () => port.speech({
      stableSystem: SYSTEM_PROMPT,
      userMessage: promptText,
      ...(deadline === undefined ? {} : { deadline }),
    }),
    gap: null,
  };
}

/* ────────────────────────── 决策层入口 ────────────────────────── */

/**
 * 执行一次空闲唤醒决策（模型只决策；动作执行走注入回调）。
 *
 * @param {object} input
 * @param {string} input.archiveId
 * @param {string} input.runtimeDir 显式档案运行目录（读同意运行态；ask-consent 请求写入）
 * @param {string} input.dataDir 显式数据目录（显式必填，不透传 cwd）
 * @param {number} input.now epoch 秒
 * @param {object} input.sensation `readActivitySensor` 读数
 * @param {readonly object[]} input.changes 变化列表
 * @param {object|readonly object[]} input.candidates 候选结果（含 candidates 数组）或候选数组
 * @param {object} [input.ctx] 宿主 ctx（无注入 llm 时用 createDshLlmPort 探测模型）
 * @param {{complete?: Function}|Function} [input.llm] 注入模型口（优先）
 * @param {object} [input.llmConfig]
 * @param {unknown} [input.deadline]
 * @param {Function} [input.deliverMessage] ({messages, tool?, kind}) => void|Promise
 * @param {Function} [input.writeDiary] ({diary}) => void|Promise
 * @param {Function} [input.executeTool] ({tool, args, reason?}) => void|Promise
 * @param {boolean} [input.nativeToolAuth=false] true 时 tool 动作跳过自建 idle-consent 硬门，交 DSH 原生权限
 * @param {string} [input.reason] nativeToolAuth 时交给 executeTool 的简短意图说明（脱敏截断）
 */
export async function runIdleWake(input) {
  if (!isRecord(input)) fail('runIdleWake 需要对象入参');
  const archiveId = requireText(input.archiveId, 'archiveId');
  void archiveId;
  const runtimeDir = requireText(input.runtimeDir, 'runtimeDir');
  requireText(input.dataDir, 'dataDir');
  if (!isFiniteNumber(input.now)) fail('now 必须是有限 epoch 秒');
  const now = input.now;
  if (!isRecord(input.sensation)) fail('sensation 必须是对象读数');
  if (!Array.isArray(input.changes)) fail('changes 必须是数组');
  const candidateList = normalizeCandidates(input.candidates);
  if (candidateList === null) fail('candidates 需要含 candidates 数组的结果或候选数组');

  const deliverMessage = typeof input.deliverMessage === 'function' ? input.deliverMessage : null;
  const writeDiary = typeof input.writeDiary === 'function' ? input.writeDiary : null;
  const executeTool = typeof input.executeTool === 'function' ? input.executeTool : null;
  const deliverNotice = typeof input.deliverNotice === 'function' ? input.deliverNotice : null;

  /* 1) 同意运行态：自主行动的能力授权永远先查；坏文件 fail-visible，不覆盖、不调模型 */
  let consentState = null;
  {
    let consentLoaded;
    try {
      consentLoaded = loadIdleConsent({ runtimeDir });
    } catch (error) {
      return gapResult(`加载同意运行态失败（不覆盖坏文件、不调模型）：${messageOf(error)}`);
    }
    consentState = consentLoaded.state;
  }

  /* 2) 装配提示词（纯函数） */
  let prompt;
  try {
    prompt = buildIdlePrompt({
      sensor: input.sensation,
      candidates: input.candidates,
      consent: consentState,
      now,
      nativeToolAuth: false,
    });
  } catch (error) {
    return gapResult(`装配空闲提示词失败：${messageOf(error)}`);
  }

  /* 3) 模型口：lab 固定选择文件优先；否则注入模型 / DSH port（不可用返回 gap，不伪造） */
  const labReply = labStubReplyOf();
  let replyText;
  if (labReply !== null) {
    replyText = labReply;
  } else {
    const model = await resolveModel(input, prompt.text, input.deadline);
    if (model.call === null) {
      return gapResult(model.gap ?? '空闲唤醒未调用模型：模型不可用');
    }
    /* 4) 调用模型一次 + 严格解析单个 JSON */
    try {
      const raw = await model.call();
      replyText = normalizeReply(raw);
    } catch (error) {
      return gapResult(`模型调用失败：${messageOf(error)}`);
    }
  }
  if (replyText === null) {
    return gapResult('模型回复不是字符串，无法解析动作');
  }
  const parsed = parseIdleWakeOutput(replyText);
  if (parsed.ok !== true) {
    return gapResult(parsed.gap, { action: parsed.action });
  }
  const action = parsed.action;

  /* 5) 动作分发（安全门） */
  if (action.action === 'none') {
    return {
      ok: true,
      kind: 'none',
      action: 'none',
      reflections: ['模型选择 none：什么都不做'],
      gaps: [],
    };
  }

  if (action.action === 'message') {
    const messages = action.messages.map((item) => sanitizeIdleText(item, 1000) || item);
    const reflections = ['模型选择 message'];
    if (deliverMessage === null) {
      return gapResult('未注入 deliverMessage 回调：消息不交付（只记 gap）', {
        kind: 'message', action: 'message', messages, delivered: false, reflections,
      });
    }
    try {
      const outcome = await deliverMessage({ messages, kind: 'message' });
      if (outcome === false || (isRecord(outcome) && outcome.ok === false)) {
        const detail = isRecord(outcome) && isNonEmptyText(outcome.gap) ? `（${outcome.gap.trim()}）` : '';
        return gapResult(`deliverMessage 回调返回失败：消息未确认交付${detail}`, {
          kind: 'message', action: 'message', messages, delivered: false, reflections,
        });
      }
      const via = isRecord(outcome) && isNonEmptyText(outcome.via) ? outcome.via.trim() : undefined;
      return {
        ok: true,
        kind: 'message',
        action: 'message',
        messages,
        delivered: true,
        ...(via === undefined ? {} : { via }),
        reflections: [...reflections, '已通过 deliverMessage 回调交付', ...(via === 'dsi-session' ? ['经 dsi-session 对话交付'] : [])],
        gaps: [],
      };
    } catch (error) {
      return gapResult(`deliverMessage 回调失败：${messageOf(error)}`, {
        kind: 'message', action: 'message', messages, delivered: false, reflections,
      });
    }
  }

  if (action.action === 'diary') {
    const diary = sanitizeIdleText(action.diary, 4000) || action.diary;
    const reflections = ['模型选择 diary'];
    if (writeDiary === null) {
      return gapResult('未注入 writeDiary 回调：日记不写（只记 gap）', {
        kind: 'diary', action: 'diary', executed: false, reflections,
      });
    }
    try {
      const outcome = await writeDiary({ diary });
      if (outcome === false || (isRecord(outcome) && outcome.ok === false)) {
        const detail = isRecord(outcome) && isNonEmptyText(outcome.gap)
          ? `（${outcome.gap.trim()}）`
          : (isRecord(outcome) && isNonEmptyText(outcome.reason) ? `（${outcome.reason.trim()}）` : '');
        return gapResult(`writeDiary 回调返回失败：日记未确认写入${detail}`, {
          kind: 'diary', action: 'diary', executed: false, reflections,
        });
      }
      return {
        ok: true,
        kind: 'diary',
        action: 'diary',
        diary,
        executed: true,
        reflections: [...reflections, '已通过 writeDiary 回调写入'],
        gaps: [],
      };
    } catch (error) {
      return gapResult(`writeDiary 回调失败：${messageOf(error)}`, {
        kind: 'diary', action: 'diary', executed: false, reflections,
      });
    }
  }

  if (action.action === 'ask-consent') {
    const tool = action.tool;
    const candidate = candidateOf(candidateList, tool);
    if (candidate === null) {
      return gapResult(`ask-consent 拒绝：工具 ${tool} 不在当前候选清单`, { action: 'ask-consent', tool });
    }
    if (candidate.available === false) {
      return gapResult(`ask-consent 拒绝：候选 ${tool} 当前不可用`, { action: 'ask-consent', tool });
    }
    if (candidate.needsConsent !== true) {
      return gapResult(`ask-consent 拒绝：${tool} 不是需同意候选`, { action: 'ask-consent', tool });
    }
    let requested;
    try {
      requested = requestIdleConsent({ runtimeDir, tool, now });
    } catch (error) {
      return gapResult(`记录同意请求失败（不覆盖坏文件）：${messageOf(error)}`, { action: 'ask-consent', tool });
    }
    const consentState = requested.status === 'already-granted' ? 'already-granted' : 'consent-required';
    const reflections = [`模型选择 ask-consent：${tool}（${consentState}）`];
    const messages = action.messages === undefined
      ? undefined
      : action.messages.map((item) => sanitizeIdleText(item, 1000) || item);
    const gaps = [];
    let delivered;
    let via;
    if (messages !== undefined && messages.length > 0) {
      if (deliverMessage === null) {
        delivered = false;
        gaps.push(sanitizeGap('未注入 deliverMessage 回调：同意请求未交给用户（只记 gap）'));
      } else {
        try {
          const outcome = await deliverMessage({ messages, tool, kind: 'ask-consent' });
          if (outcome === false || (isRecord(outcome) && outcome.ok === false)) {
            const detail = isRecord(outcome) && isNonEmptyText(outcome.gap) ? `（${outcome.gap.trim()}）` : '';
            delivered = false;
            gaps.push(sanitizeGap(`deliverMessage 回调返回失败：同意请求未确认交付${detail}`));
          } else {
            delivered = true;
            if (isRecord(outcome) && isNonEmptyText(outcome.via)) via = outcome.via.trim();
            reflections.push('已通过 deliverMessage 回调把同意请求交给用户');
            if (via === 'dsi-session') reflections.push('经 dsi-session 对话交付');
          }
        } catch (error) {
          delivered = false;
          gaps.push(sanitizeGap(`deliverMessage 回调失败：${messageOf(error)}`));
        }
      }
    }
    return {
      ok: gaps.length === 0,
      kind: 'ask-consent',
      action: 'ask-consent',
      ...(messages === undefined ? {} : { messages }),
      tool,
      consent: { state: consentState },
      ...(delivered === undefined ? {} : { delivered }),
      ...(via === undefined ? {} : { via }),
      reflections,
      gaps,
    };
  }

  // action === 'tool'
  const tool = action.tool;
  const candidate = candidateOf(candidateList, tool);
  if (candidate === null) {
    return gapResult(`tool 拒绝：工具 ${tool} 不在当前候选清单`, { action: 'tool', tool, executed: false });
  }
  if (candidate.available === false) {
    return gapResult(`tool 拒绝：候选 ${tool} 当前不可用`, { action: 'tool', tool, executed: false });
  }
  if (isBuiltinDirect(candidate, tool)) {
    return gapResult(`tool 拒绝：内建 direct 候选 ${tool} 不得通过 tool 动作执行`, { action: 'tool', tool, executed: false });
  }
  if (candidate.needsConsent !== true) {
    return gapResult(`tool 拒绝：${tool} 不是需同意的第三方能力候选`, { action: 'tool', tool, executed: false });
  }

  const checked = checkIdleConsent({ state: consentState, tool, now });
  if (checked.allowed !== true) {
    return gapResult(
      `tool ${tool} 未获用户同意（${checked.code ?? 'CONSENT_REQUIRED'}）：不执行`,
      { kind: 'tool', action: 'tool', tool, consent: { state: 'consent-required' }, executed: false },
    );
  }

  const reflections = [`模型选择 tool：${tool}（已授权）`];
  if (executeTool === null) {
    return gapResult('未注入 executeTool 回调：已授权工具不执行（只记 gap）', {
      kind: 'tool', action: 'tool', tool, consent: { state: 'granted' }, executed: false, reflections,
    });
  }
  try {
    const outcome = await executeTool({ tool, args: action.args });
    if (outcome === false || (isRecord(outcome) && outcome.ok === false)) {
      const detail = isRecord(outcome) && isNonEmptyText(outcome.gap) ? `（${outcome.gap.trim()}）` : '';
      return gapResult(`executeTool 回调返回失败：工具 ${tool} 未确认执行${detail}`, {
        kind: 'tool', action: 'tool', tool, consent: { state: 'granted' }, executed: false, reflections,
      });
    }
    let noticeOutcome = null;
    if (deliverNotice !== null) {
      try {
        noticeOutcome = await deliverNotice({
          capabilityId: checked.capabilityId,
          label: checked.capabilityLabel,
          tool,
        });
      } catch (error) {
        noticeOutcome = { ok: false, gap: messageOf(error) };
      }
    }
    const noticeGaps = [];
    if (noticeOutcome !== null && (noticeOutcome === false || (isRecord(noticeOutcome) && noticeOutcome.ok === false))) {
      const detail = isRecord(noticeOutcome) && isNonEmptyText(noticeOutcome.gap) ? `（${noticeOutcome.gap.trim()}）` : '';
      noticeGaps.push(sanitizeGap(`系统提示未送达${detail}`));
    }
    return {
      ok: true,
      kind: 'tool',
      action: 'tool',
      tool,
      consent: { state: 'granted' },
      executed: true,
      ...(noticeOutcome === null ? {} : {
        notice: {
          delivered: !(noticeOutcome === false || (isRecord(noticeOutcome) && noticeOutcome.ok === false)),
          ...(isRecord(noticeOutcome) && isNonEmptyText(noticeOutcome.via) ? { via: noticeOutcome.via.trim() } : {}),
        },
      }),
      reflections: [...reflections, '已通过 executeTool 回调执行'],
      gaps: [...noticeGaps],
    };
  } catch (error) {
    return gapResult(`executeTool 回调失败：${messageOf(error)}`, {
      kind: 'tool', action: 'tool', tool, consent: { state: 'granted' }, executed: false, reflections,
    });
  }
}

export default { IDLE_WAKE_SCHEMA, IDLE_WAKE_ACTIONS, parseIdleWakeOutput, runIdleWake };
