/**
 * lib/idle-prompt.js —— **空闲提示词装配**（纯拼接 · 零 I/O · 不调模型）
 *
 * 输入：
 *  - `sensor`：`lib/activity-sensor.js` 的读数（初始 15 轴语义摘要／此刻情绪感情／世界时段睡眠／
 *    他的最近活动／悬着与未结的期待／可选能力清单变化／`changes`）；
 *  - `candidates`：`lib/idle-candidates.js` 的结果（或候选人数组）；
 *  - `consent`：`lib/idle-consent.js` 的同意运行态（或 `loadIdleConsent` 返回值）；
 *  - `now`：检查同意是否到期用（缺省取 `sensor.now`）。
 *
 * 口径（2026-12-19 / 所有者）：
 *  - 初始 15 轴只作**人格语义**进提示词，不是任务、不是触发阈值；
 *  - 明确写「没有想做的就 none」——清单不是任务；
 *  - 第三方／需要同意的能力：未授权只能显示「需先问用户是否允许用该能力」，不能直接执行；
 *    已获用户同意的才标「已授权」；
 *  - 明确写「不编造外部世界」；
 *  - 所有嵌进提示词的外部文字都过 `sanitizeIdleText`，不泄漏内部路径／密钥样式。
 */
import { XinyunError } from './errors.js';
import { sanitizeIdleText } from './idle-candidates.js';
import { checkIdleConsent } from './idle-consent.js';
import { capabilityOfToolName } from './idle-capabilities.js';

export const IDLE_PROMPT_SCHEMA = 'xinyun-idle-prompt/v1';

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const textOf = (value, max = 400) => (typeof value === 'string' ? sanitizeIdleText(value, max) : '');

function fail(message) {
  throw new XinyunError('INVALID_INPUT', `[idle-prompt] ${message}`, { stage: 'idle-prompt' });
}

/** 从 sensor／candidates／consent 结果里取出稳定结构（容错但不编内容）。 */
function normalizeCandidates(value) {
  if (Array.isArray(value)) return value.filter(isRecord);
  if (isRecord(value) && Array.isArray(value.candidates)) return value.candidates.filter(isRecord);
  return null;
}

function normalizeConsentState(value) {
  if (value === undefined || value === null) return null;
  if (isRecord(value) && isRecord(value.state) && value.schema === undefined) return value.state;
  return isRecord(value) ? value : null;
}

/**
 * 装配一份给模型的空闲提示词（纯函数）。
 *
 * @param {object} input
 * @param {object} input.sensor 活动感受器读数
 * @param {object|readonly object[]} input.candidates 候选结果或候选数组
 * @param {object|null} [input.consent] 同意运行态
 * @param {number} [input.now] 此刻（epoch 秒；缺省 sensor.now）
 * @param {boolean} [input.nativeToolAuth=false] 工具权限由 DSH 原生权限管理（true 时不再把 needsConsent 说成必须 ask-consent）
 */
export function buildIdlePrompt(input = {}) {
  if (!isRecord(input)) fail('buildIdlePrompt 需要对象入参');
  const sensor = input.sensor;
  if (!isRecord(sensor)) fail('需要 sensor 读数对象');
  const candidates = normalizeCandidates(input.candidates);
  if (candidates === null) fail('需要候选结果（含 candidates 数组）或候选数组');
  const now = input.now ?? sensor.now;
  if (!isFiniteNumber(now)) fail(`now 必须是有限 epoch 秒（实得 ${JSON.stringify(now) ?? 'undefined'}）`);
  const consentState = normalizeConsentState(input.consent);
  const nativeToolAuth = input.nativeToolAuth === true;

  const lines = [];
  lines.push('=== 此刻（空闲感受器读数）===');
  lines.push('你此刻没有在跟任何人说话。软件开着，他暂时没来找你。');
  lines.push('');

  /* ── 人格底色（15 轴，只作语义） ── */
  const axesItems = Array.isArray(sensor.axes?.items) ? sensor.axes.items.filter(isRecord) : [];
  lines.push('【她的人格底色（初始 15 轴 · 只是语义倾向，不是任务，也不是触发阈值）】');
  if (axesItems.length === 0) {
    lines.push('- （这次没读到轴语义）');
  } else {
    for (const item of axesItems) {
      const id = textOf(item.id, 16);
      const question = textOf(item.question, 80);
      const semantic = textOf(item.semantic, 100);
      lines.push(`- ${id}${question === '' ? '' : ` ${question}`}：${semantic === '' ? '（语义缺失）' : semantic}`);
    }
  }
  lines.push('');

  /* ── 当前状态／感受 ── */
  lines.push('【她此刻的情绪与感情】');
  const emotionText = textOf(sensor.emotion?.text, 500);
  lines.push(`- 情绪：${emotionText === '' ? '（没读到当前情绪）' : emotionText}`);
  const affectionText = textOf(sensor.affection?.text, 400);
  lines.push(`- 感情：${affectionText === '' ? '（没读到当前感情）' : affectionText}`);
  /* spec-emotion-v4：派生量（valence/ambivalence/arousal）已退役，不再作为提示材料；
   * 仅保留给 UI / 状态读数。空闲提示同样只给九维原值，不给「底色／张力」。 */
  lines.push('');

  /* ── 世界／时段／睡眠 ── */
  lines.push('【世界与时段】');
  const worldText = textOf(sensor.world?.text, 300);
  lines.push(`- ${worldText === '' ? '（没读到世界／时段）' : worldText}`);
  const sleepText = textOf(sensor.sleep?.text, 160);
  lines.push(`- 睡眠：${sleepText === '' ? '（没读到睡眠状态）' : sleepText}`);
  lines.push('');

  /* ── 他的最近活动 ── */
  lines.push('【他最近的活动】');
  const activity = sensor.lastUserActivity;
  if (!isRecord(activity)) {
    lines.push('- （没读到他的活动）');
  } else {
    const turn = Number.isInteger(activity.turn) ? activity.turn : null;
    const at = isFiniteNumber(activity.at) ? activity.at : null;
    const idleSeconds = isFiniteNumber(activity.idleSeconds) ? Math.max(0, Math.round(activity.idleSeconds)) : null;
    const parts = [];
    if (turn !== null) parts.push(`最近一轮第 ${String(turn)} 轮`);
    if (at !== null) parts.push(`最后活动时刻 ${textOf(activity.atIso, 40) || new Date(at * 1000).toISOString()}`);
    if (idleSeconds !== null) parts.push(`距今约 ${String(idleSeconds)} 秒`);
    const excerpt = textOf(activity.lastUserMessage, 80);
    lines.push(`- ${parts.length === 0 ? '（活动记录不完整）' : parts.join('；')}${excerpt === '' ? '' : `；他最后说：「${excerpt}」`}`);
  }
  lines.push('');

  /* ── 悬着／未结 ── */
  lines.push('【她还悬着的事】');
  const expectationsText = textOf(sensor.expectations?.text, 600);
  lines.push(`- 期待：${expectationsText === '' ? '（没读到期待）' : expectationsText}`);
  const chainsText = textOf(sensor.chains?.text, 500);
  lines.push(`- 未结的期待链：${chainsText === '' ? '（没读到期待链）' : chainsText}`);
  lines.push('');

  /* ── 变化 ── */
  lines.push('【变化】');
  const changes = Array.isArray(sensor.changes) ? sensor.changes.filter(isRecord) : [];
  if (changes.length === 0) {
    lines.push('- （此刻没有新的变化）');
  } else {
    for (const change of changes) {
      lines.push(`- ${textOf(change.text, 160) || textOf(change.kind, 40)}`);
    }
  }
  lines.push('');

  /* ── 候选（带需同意／已授权） ── */
  lines.push('【你能做的候选（不是任务清单）】');
  const annotated = [];
  for (const candidate of candidates) {
    const id = textOf(candidate.id ?? candidate.name, 100);
    if (id === '') continue;
    const label = textOf(candidate.label ?? id, 100);
    const description = textOf(candidate.description, 200);
    const available = candidate.available !== false;
    const needsConsent = candidate.needsConsent === true;
    const capability = needsConsent ? capabilityOfToolName(id) : null;
    let granted = true;
    let consentCode = 'NOT_REQUIRED';
    if (needsConsent) {
      if (nativeToolAuth) {
        granted = false;
        consentCode = 'NATIVE_AUTH';
      } else {
        let checked;
        try {
          checked = checkIdleConsent({ state: consentState, tool: id, now });
        } catch {
          checked = { allowed: false, code: 'CONSENT_REQUIRED' };
        }
        granted = checked.allowed === true;
        consentCode = checked.code;
      }
    }
    annotated.push({
      id,
      label,
      ...(capability === null ? {} : {
        capabilityId: capability.capabilityId,
        capabilityLabel: capability.label,
        capabilityMapped: capability.mapped,
      }),
      available,
      needsConsent,
      granted,
      consentCode,
      execution: !available
        ? 'unavailable'
        : needsConsent
          ? (nativeToolAuth ? 'native-tool' : (granted ? 'tool' : 'ask-consent'))
          : 'direct',
    });
    let status;
    if (!available) {
      const reason = textOf(candidate.reason, 120);
      status = `暂时不可用${reason === '' ? '' : `：${reason}`}`;
    } else if (!needsConsent) {
      status = '可以直接做';
    } else if (nativeToolAuth) {
      status = '由 DSH 原生权限管理：首次使用会请求用户授权，之后仅提示；可以直接选择 tool 动作';
    } else if (granted) {
      status = '他已同意你可以用';
    } else {
      status = '还没征得他同意：现在不能直接做，只能先问用户是否允许用该能力';
    }
    const capabilityPrefix = capability === null ? '' : `【能力：${capability.label}】`;
    lines.push(`- ${capabilityPrefix}${label}${description === '' ? '' : `：${description}`}［${status}］`);
  }
  if (annotated.length === 0) lines.push('- （此刻没有候选）');
  lines.push('');

  /* ── 规矩 ── */
  lines.push('【规矩】');
  lines.push('- 没有想做的事，就选 none（什么都不做是允许的；清单不是任务，不要为了显得有事做而行动）。');
  if (nativeToolAuth) {
    lines.push('- 能力工具权限由 DSH 原生权限管理：可以直接选择 tool 动作；首次使用会请求用户授权，之后仅提示；若系统要求授权按流程请求用户；不要伪造执行结果。');
  } else {
    lines.push('- 需要同意的能力按“能力”授权，不是单个工具逐项审批：同一能力下的多个工具共享一次同意；没有他同意时不能直接执行，只能先向他请求同意。');
  }
  lines.push('- 不编造外部世界：你不知道外面发生了什么，说不清的东西别编。');
  lines.push('- 你心里悬着的事，如果候选里正好有工具能查或能做，就选 tool 去做；tool 必须填候选清单里的工具名（例如 taskboard_list），不是能力中文名。');
  lines.push('- 初始 15 轴只是你的人格倾向的语义描述，不是必须完成的目标，也不是触发阈值。');
  lines.push('- 说话和平时一样：短句、口语、不解释、不旁白。');
  lines.push('');
  lines.push('【回答形状（只回这一个 JSON，不要别的话）】');
  lines.push('{"action":"none"} ／ {"action":"message","messages":["…"]} ／ {"action":"diary","diary":"…"}');
  lines.push('{"action":"ask-consent","tool":"<候选里的工具名>","messages":["…"]} ／ {"action":"tool","tool":"<候选里的工具名>","args":{}}');

  const text = lines.join('\n');
  return {
    schema: IDLE_PROMPT_SCHEMA,
    now,
    text,
    annotatedCandidates: annotated,
    nativeToolAuth,
    consentRequired: nativeToolAuth ? [] : annotated.filter((row) => row.needsConsent && !row.granted && row.available).map((row) => row.id),
    grantedCapabilities: annotated.filter((row) => row.needsConsent && row.granted && row.available).map((row) => row.id),
  };
}

export default { IDLE_PROMPT_SCHEMA, buildIdlePrompt };
