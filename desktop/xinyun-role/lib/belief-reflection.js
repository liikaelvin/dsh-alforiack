/**
 * lib/belief-reflection.js —— 信念反思 agent（v2）
 *
 * 这不是「把一批条目汇总成一句」：它每次对过门的桩做两次阅读——
 *   ① 先重读角色自己的过往，只做观察（模式／变化／例外／张力／候选项）；
 *   ② 再回到同一批条目，检验候选是否只是用户画像、是否只是一次性事件、是否有反证，
 *      然后才决定：产生、补充、修订、升格、标出矛盾、或什么都不产生。
 *
 * 产物不是口号，而是会进入后续提示词的「她自己的信念」：
 *  - 一个桩可以同时有多个当前信念（`standing` 主信念 + `held` 并行信念）；
 *  - 矛盾不强行二选一：两句都保留，记在 `tensions`，提示词会带着拉扯；
 *  - 两个看似无关的信念如在更高一层说同一件事，用 `ascend` 升格成父信念，
 *    子信念留痕（`status:'absorbed'` / `replacedBy` 指向父信念），不删除；
 *  - `abstain` 合法：证据不够就不产生，不按 KPI 凑数。
 *
 * 复用 compiled 的门、材料、桩表读取与旧版原子写；不复制门/材料算法。
 * 旧 v1 信念库只读兼容并在下次写入时升级为 v2。
 */
import './compiled-data-paths.js';

import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname } from 'node:path';

import { writeJsonAtomic } from '../../../app/dist/core/cache/atomic.js';
import { XinyunError } from './errors.js';
import { loadSync } from './lazy-load.js';
import {
  memoryV2BeliefPaths,
  createBeliefLlmOfPort,
  resolveBeliefLlmOf,
} from './belief.js';

export const BELIEF_REFLECTION_SCHEMA = 'xinyun-memory-v2-belief-reflection/v2';
export const BELIEF_REFLECTION_STORE_VERSION = 'belief-store/v2';
export const BELIEF_REFLECTION_PROMPT_VERSION = 'memory-v2-belief-reflection/v2';

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const messageOf = (error) => (error instanceof Error ? error.message : String(error));
const textOf = (value) => (typeof value === 'string' ? value.trim() : '');
const stringsOf = (value) => (Array.isArray(value) ? value.filter((item) => typeof item === 'string' && item.trim() !== '').map((item) => item.trim()) : []);
const hasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const clone = (value) => JSON.parse(JSON.stringify(value));

const ACTIVE_STATUSES = new Set(['standing', 'held', 'candidate']);
const STATUSES = new Set(['standing', 'held', 'candidate', 'absorbed', 'superseded']);

const compiled = {
  beliefWire: () => loadSync('../../../app/dist/adapters/belief-wire.js'),
  beliefCore: () => loadSync('../../../app/dist/core/memory/belief.js'),
  memoryIndex: () => loadSync('../../../app/dist/adapters/memory-index-file.js'),
  topicStore: () => loadSync('../../../app/dist/adapters/topic-store-file.js'),
  chainWire: () => loadSync('../../../app/dist/adapters/expectation-chain-wire.js'),
  topicAgent: () => loadSync('../../../app/dist/core/memory/topic-agent.js'),
  daypart: () => loadSync('../../../app/dist/core/subconscious/daypart.js'),
};

function fail(message) {
  throw new Error(`[belief-reflection] ${message}`);
}

function requireText(value, where) {
  if (!isNonEmptyText(value)) {
    throw new XinyunError('INVALID_INPUT', `信念反思需要显式 ${where}（不允许依赖 cwd）`, {
      stage: 'belief', retryable: false, detail: { [where]: value },
    });
  }
  return value.trim();
}

function freezeReading(fields) {
  return Object.freeze({
    schema: BELIEF_REFLECTION_SCHEMA,
    ok: fields.ok === true,
    at: fields.at,
    pegs: fields.pegs ?? 0,
    possible: Object.freeze([...(fields.possible ?? [])]),
    calls: fields.calls ?? 0,
    created: Object.freeze([...(fields.created ?? [])]),
    replaced: Object.freeze([...(fields.replaced ?? [])]),
    kept: Object.freeze([...(fields.kept ?? [])]),
    errors: Object.freeze([...(fields.errors ?? [])]),
    settleChainIds: Object.freeze([...(fields.settleChainIds ?? [])]),
    gaps: Object.freeze([...(fields.gaps ?? [])]),
    storeFile: fields.storeFile,
    readingsFile: fields.readingsFile,
    promptVersion: fields.promptVersion ?? BELIEF_REFLECTION_PROMPT_VERSION,
    ...(fields.written === undefined ? {} : { written: fields.written }),
    abstained: Object.freeze([...(fields.abstained ?? [])]),
    added: Object.freeze([...(fields.added ?? [])]),
    ascended: Object.freeze([...(fields.ascended ?? [])]),
    tensionsOpened: Object.freeze([...(fields.tensionsOpened ?? [])]),
    tensionsResolved: Object.freeze([...(fields.tensionsResolved ?? [])]),
    reflections: Object.freeze([...(fields.reflections ?? [])]),
  });
}

const queues = new Map();
async function serialized(key, task) {
  const previous = queues.get(key) ?? Promise.resolve();
  const run = previous.then(task, task);
  const tail = run.then(() => undefined, () => undefined);
  queues.set(key, tail);
  try {
    return await run;
  } finally {
    if (queues.get(key) === tail) queues.delete(key);
  }
}

function emptyStore() {
  return { kind: 'belief-store', version: BELIEF_REFLECTION_STORE_VERSION, beliefs: [], memos: [], tensions: [] };
}

function normalizeRefs(value, where) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) fail(`${where} 须为数组`);
  const out = [];
  for (const item of value) {
    if (!isNonEmptyText(item)) fail(`${where} 里有空串或非字符串`);
    out.push(item.trim());
  }
  return out;
}

function normalizeBeliefOf(raw, version, source, index) {
  if (!isRecord(raw)) fail(`${source} 的 beliefs[${String(index)}] 须为对象`);
  for (const key of ['id', 'peg', 'text']) {
    if (!isNonEmptyText(raw[key])) fail(`${source} 的 beliefs[${String(index)}].${key} 须为非空串`);
  }
  if (!isFiniteNumber(raw.at)) fail(`${source} 的信念 ${raw.id} at 须为有限数`);
  let status = raw.status ?? 'standing';
  if (status === 'active' && version === 'belief-store/v1') status = 'standing';
  if (!STATUSES.has(status)) fail(`${source} 的信念 ${raw.id} status 不支持：${JSON.stringify(raw.status)}`);
  const replacedBy = raw.replacedBy ?? null;
  if (replacedBy !== null && !isNonEmptyText(replacedBy)) fail(`${source} 的信念 ${raw.id} replacedBy 须为非空串或 null`);
  const absorbedBy = raw.absorbedBy;
  if (absorbedBy !== undefined && !isNonEmptyText(absorbedBy)) fail(`${source} 的信念 ${raw.id} absorbedBy 须为非空串`);
  const from = normalizeRefs(raw.from, `${source} 的信念 ${raw.id}.from`);
  const supports = normalizeRefs(raw.supports, `${source} 的信念 ${raw.id}.supports`);
  const counters = normalizeRefs(raw.counters, `${source} 的信念 ${raw.id}.counters`);
  const output = {
    id: raw.id.trim(),
    peg: raw.peg.trim(),
    face: typeof raw.face === 'string' ? raw.face : '',
    text: raw.text.trim(),
    at: raw.at,
    since: isFiniteNumber(raw.since) ? raw.since : raw.at,
    supports,
    counters,
    status,
    replacedBy,
    ...(isFiniteNumber(raw.supersededAt) ? { supersededAt: raw.supersededAt } : {}),
    ...(isNonEmptyText(raw.supersededBy) ? { supersededBy: raw.supersededBy.trim() } : {}),
    ...(absorbedBy === undefined ? {} : { absorbedBy: absorbedBy.trim() }),
    from,
    ...(typeof raw.kind === 'string' && raw.kind.trim() !== '' ? { kind: raw.kind.trim() } : {}),
    ...(isRecord(raw.push) ? { push: { ...raw.push } } : {}),
  };
  return output;
}

/** 读取并校验 v1/v2 信念库；v1 在内存中升级，损坏文件直接抛（不覆盖）。 */
export function normalizeBeliefStore(raw, source = 'beliefs.json') {
  if (!isRecord(raw)) fail(`${source} 须为 JSON 对象`);
  if (raw.kind !== 'belief-store') fail(`${source} kind 须为 'belief-store'，实得 ${JSON.stringify(raw.kind)}`);
  if (raw.version !== 'belief-store/v1' && raw.version !== BELIEF_REFLECTION_STORE_VERSION) {
    fail(`${source} version 不支持：${JSON.stringify(raw.version)}`);
  }
  if (!Array.isArray(raw.beliefs)) fail(`${source} 缺 beliefs 数组`);
  if (!Array.isArray(raw.memos)) fail(`${source} 缺 memos 数组`);
  const beliefs = raw.beliefs.map((item, index) => normalizeBeliefOf(item, raw.version, source, index));
  const ids = new Set();
  for (const belief of beliefs) {
    if (ids.has(belief.id)) fail(`${source} 信念 id 重复：${belief.id}`);
    ids.add(belief.id);
  }
  const byId = new Map(beliefs.map((belief) => [belief.id, belief]));
  for (const belief of beliefs) {
    if (belief.replacedBy !== null && !byId.has(belief.replacedBy)) {
      fail(`${source} 信念 ${belief.id} 的 replacedBy 指向不存在的信念：${belief.replacedBy}`);
    }
    if (belief.absorbedBy !== undefined && !byId.has(belief.absorbedBy)) {
      fail(`${source} 信念 ${belief.id} 的 absorbedBy 指向不存在的信念：${belief.absorbedBy}`);
    }
    for (const child of belief.from ?? []) {
      if (!byId.has(child)) fail(`${source} 信念 ${belief.id} 的 from 指向不存在的信念：${child}`);
    }
  }
  const standingByPeg = new Map();
  const standingByFace = new Map();
  for (const belief of beliefs) {
    if (belief.replacedBy !== null || belief.status !== 'standing') continue;
    if (standingByPeg.has(belief.peg)) fail(`${source} 桩 ${belief.peg} 上出现两条 standing 主信念`);
    standingByPeg.set(belief.peg, belief.id);
    if (belief.face !== '') {
      if (standingByFace.has(belief.face)) fail(`${source} 面 ${belief.face} 上出现两条 standing 主信念`);
      standingByFace.set(belief.face, belief.id);
    }
  }
  const rawTensions = raw.version === 'belief-store/v1' ? [] : (raw.tensions ?? []);
  if (!Array.isArray(rawTensions)) fail(`${source} tensions 须为数组`);
  const tensions = rawTensions.map((item, index) => {
    if (!isRecord(item)) fail(`${source} tensions[${String(index)}] 须为对象`);
    for (const key of ['id', 'peg', 'a', 'b']) {
      if (!isNonEmptyText(item[key])) fail(`${source} tension.${key} 须为非空串`);
    }
    if (!byId.has(item.a) || !byId.has(item.b)) fail(`${source} tension ${item.id} 指向不存在的信念`);
    if (item.a === item.b) fail(`${source} tension ${item.id} 的两边不能是同一条信念`);
    if (byId.get(item.a).peg !== item.peg || byId.get(item.b).peg !== item.peg) fail(`${source} tension ${item.id} 的两边必须与 peg 相同`);
    if (!isFiniteNumber(item.since)) fail(`${source} tension ${item.id}.since 须为有限数`);
    if (item.status !== 'open' && item.status !== 'resolved') fail(`${source} tension ${item.id}.status 须是 open/resolved`);
    if (!Array.isArray(item.history) || item.history.length === 0) fail(`${source} tension ${item.id}.history 须为非空数组`);
    const history = item.history.map((trace) => {
      if (!isRecord(trace) || !isFiniteNumber(trace.at) || !isNonEmptyText(trace.kind) || !isNonEmptyText(trace.why)) {
        fail(`${source} tension ${item.id}.history 形状不对`);
      }
      return { at: trace.at, kind: trace.kind, why: trace.why.trim() };
    });
    const out = {
      id: item.id.trim(), peg: item.peg.trim(), a: item.a.trim(), b: item.b.trim(),
      since: item.since, status: item.status, history,
    };
    if (isFiniteNumber(item.resolvedAt)) out.resolvedAt = item.resolvedAt;
    if (isNonEmptyText(item.winnerId)) out.winnerId = item.winnerId.trim();
    if (isNonEmptyText(item.loserId)) out.loserId = item.loserId.trim();
    return out;
  });
  const memoPegs = new Set();
  const memos = raw.memos.map((memo, index) => {
    if (!isRecord(memo) || !isNonEmptyText(memo.pegId)) fail(`${source} memos[${String(index)}] 形状不对`);
    if (memoPegs.has(memo.pegId)) fail(`${source} 同一桩出现两条备忘：${memo.pegId}`);
    memoPegs.add(memo.pegId);
    return { ...memo };
  });
  return {
    kind: 'belief-store', version: BELIEF_REFLECTION_STORE_VERSION,
    beliefs, memos, tensions,
  };
}

function readStoreFile(file) {
  if (!existsSync(file)) return emptyStore();
  let raw;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/u, ''));
  } catch (error) {
    fail(`信念库 ${file} 不是合法 JSON：${messageOf(error)}`);
  }
  return normalizeBeliefStore(raw, file);
}

/** 旧版 `beliefRequestsOf` 只接受 v1；这里提供一个只含「每桩一条当前」的只读投影用于组材料/过门。 */
function legacyViewOf(store) {
  const chosen = new Map();
  for (const belief of store.beliefs) {
    if (belief.replacedBy !== null || !ACTIVE_STATUSES.has(belief.status)) continue;
    const previous = chosen.get(belief.peg);
    if (previous === undefined || (previous.status !== 'standing' && belief.status === 'standing')) chosen.set(belief.peg, belief);
  }
  return {
    kind: 'belief-store', version: 'belief-store/v1',
    beliefs: [...chosen.values()].map((belief) => ({
      id: belief.id, peg: belief.peg, face: belief.face, text: belief.text, at: belief.at,
      since: belief.since, supports: [...belief.supports], counters: [...belief.counters],
      status: 'candidate', replacedBy: null,
      ...(belief.push === undefined ? {} : { push: { ...belief.push } }),
    })),
    memos: store.memos,
  };
}

const isActive = (belief) => belief.replacedBy === null && ACTIVE_STATUSES.has(belief.status);

function activeOfPeg(store, peg) {
  return store.beliefs.filter((belief) => belief.peg === peg && isActive(belief));
}

function historyOfPeg(store, peg, limit = 8) {
  return store.beliefs
    .filter((belief) => belief.peg === peg && !isActive(belief))
    .sort((left, right) => right.at - left.at)
    .slice(0, limit);
}

function openTensionsOfPeg(store, peg) {
  return store.tensions.filter((tension) => tension.peg === peg && tension.status === 'open');
}

function summarizeMaterial(material) {
  const lines = [];
  const shaped = material;
  lines.push(`桩：${shaped.pegId}`);
  lines.push(`五路输入：内容 ${String(shaped.summary.contentEntries)} 条有原文／${String(shaped.summary.contentChars)} 字；`
    + `情绪 最高 ${shaped.summary.emotion.max.toFixed(4)}／均值 ${shaped.summary.emotion.mean.toFixed(4)}；`
    + `主动标记 ${Object.entries(shaped.summary.marks).map(([mark, count]) => `${mark}×${String(count)}`).join('，') || '没有'}；`
    + `被回忆 ${String(shaped.summary.recallCount)} 次（${String(shaped.summary.recalledEntries)} 条）；`
    + `期待链 ${String(shaped.chains.length)} 条（闭合 ${String(shaped.summary.closedChains)}）`);
  if (shaped.summary.truncated) lines.push(`（条目超过单次上限，只带最近 ${String(shaped.entries.length)} 条）`);
  lines.push('');
  lines.push('角色自己的过往条目（时间顺序；ref 只能从这里取）：');
  for (const entry of shaped.entries) {
    const text = entry.text === null ? '（原文已遗忘，只剩词元）' : entry.text;
    lines.push(`- [${entry.ref}] at=${String(entry.at)} 情绪=${entry.emotion.toFixed(2)} 标记=${entry.marks.join('/') || '-'} 次数=${String(entry.recallCount)} 完整挂桩=${entry.fullPeg ? '是' : '否'} ${text}`);
  }
  if (shaped.entries.length === 0) lines.push('（没有可读条目）');
  lines.push('');
  lines.push('期待链：');
  if (shaped.chains.length === 0) lines.push('（没有期待链）');
  for (const chain of shaped.chains) {
    lines.push(`- ${chain.topic}（${chain.status}，${String(chain.points)} 段${chain.completed ? '，已闭合' : ''}）`);
  }
  return lines;
}

function beliefLines(store, peg) {
  const lines = [];
  const active = activeOfPeg(store, peg);
  const history = historyOfPeg(store, peg);
  const tensions = openTensionsOfPeg(store, peg);
  lines.push('这个桩上现在已有的信念（可以同时存在多条；不是必须合并成一条）：');
  if (active.length === 0) lines.push('（现在没有信念；但「没有」不是必须产出的理由）');
  for (const belief of active) {
    const marks = [belief.status, belief.kind, (belief.from ?? []).length > 0 ? `升格自 ${belief.from.join('+')}` : ''].filter(Boolean).join('，');
    lines.push(`- ${belief.id} [${marks}] ${belief.text}`);
  }
  if (history.length > 0) {
    lines.push('已经不在当前、但仍是她的来路（只读，不拿来当现信念）：');
    for (const belief of history) lines.push(`- ${belief.id} [${belief.status}] ${belief.text}`);
  }
  if (tensions.length > 0) {
    lines.push('现在还没有想清楚的拉扯（两句都还活着，不要假装只有一句）：');
    for (const tension of tensions) {
      const a = store.beliefs.find((belief) => belief.id === tension.a);
      const b = store.beliefs.find((belief) => belief.id === tension.b);
      lines.push(`- ${tension.id}: 「${a?.text ?? tension.a}」 ↔ 「${b?.text ?? tension.b}」`);
    }
  }
  return lines;
}

function baseContextLines(material, store, peg) {
  return [...summarizeMaterial(material), '', ...beliefLines(store, peg)];
}

/** 第一次阅读：只做观察与候选，不产生最终信念。 */
export function renderReflectSurveyPrompt({ material, store, peg }) {
  const context = baseContextLines(material, store, peg).join('\n');
  const system = [
    '你是心云记忆的「信念反思 agent」。你不是给用户的行为写总结，而是回到角色「我」自己的过往，反思我信什么、我怎样活、我和他之间怎样。',
    '这是第一次阅读，只观察、不产出最终信念。请慢一点读完全部条目，而不是找一句可以概括的话。',
    '',
    '# 你要看什么',
    '- 哪些事在不同时间重复出现？哪些只是情绪很重的一次性事件？',
    '- 哪些是「用户是什么样」的事实，哪些是我从这些事里长出来的、关于我自己的人生结论？',
    '- 有没有例外或反证？有没有两个看似不相关的点，在更高一层其实是同一件事？',
    '- 有没有两件事在我心里互相拉扯，两句都真、但方向相反？',
    '- 现在已有信念只是需要补充、需要被改写、需要被升格，还是已经够了？',
    '',
    '# 纪律',
    '- 候选必须从「我」出发：我信……／我愿意……／我宁可……／我和他之间……；不要写成「用户总是……」的画像。不要求出现「他」，我独处时怎样活、怎样对待自己的日子，也是我的人生信念。',
    '- 不是复述条目，而是从她的角度提炼人生母题；证据不够时 enough=false，允许候选为空。',
    '- 不要为了产出而产出；没有够格的结论就不产生。',
    '',
    '# 输出（只输出一个 JSON 对象）',
    '{"enough":true,"notes":"<这轮看到了什么>","patterns":["<重复出现>"],"changes":["<变化>"],"exceptions":["<反证/例外>"],"tensions":["<还在拉扯什么>"],"candidates":[{"text":"<第一人称候选信念>","refs":["<条目 ref>"],"why":"<为什么算得上人生结论>"}]}',
  ].join('\n');
  return Object.freeze({
    system,
    messages: Object.freeze([Object.freeze({
      role: 'user',
      content: `【第一次阅读：先看，不急着下结论】\n\n${context}`,
    })]),
  });
}

/** 第二次阅读：回到同一批证据，检验第一次的候选，再决定操作。 */
export function renderReflectDecidePrompt({ material, store, peg, survey }) {
  const context = baseContextLines(material, store, peg).join('\n');
  const system = [
    '你是同一个「信念反思 agent」。现在第二次阅读：回到同一批条目与旧信念，检验第一次的观察，再决定你要不要改变什么。',
    '同一条条目可能被读两遍；不要因为读了两遍就以为它更重要。你只看它是否真的支撑一个关于我自己的人生结论。',
    '',
    '# 可以做的动作（可以同时有多个；空数组也完全合法）',
    '- add：出现一条与旧信念不同的、也站得住的人生结论。一个桩可以同时有多条信念，不必挤成一条。',
    '- revise：旧信念已经被新的经历改写（旧结论不再成立）。旧信念保留历史，不删除。',
    '- ascend：两条或更多当前信念，看似在说不同的事，升到更高一层后在说同一件事；生成一条父信念，子信念作为来路留下。**已有当前信念时，先检查能不能升格；如果新结论其实是已有两条的共同更高层，就用 ascend，不要再用 add 堆一条并列的话。**',
    '- tension：两句都活着、彼此矛盾；不要强行二选一，也不要用一个 replace 假装解决。将两边标成拉扯。',
    '- resolve：只有新证据真的让拉扯落定，才把其中一边放下；没有落定就继续 tension。',
    '- abstain：证据不够、只是用户画像、只是一次性事件、或者没有新的东西——什么都不要产生。',
    '',
    '# 判据',
    '- 只能使用下面条目里的 ref；写材料里没有的 ref 会被整条拒绝。',
    '- 一条信念必须是「我」的：不要写「用户总是……」；不要做行为摘要。',
    '- 旧信念与新证据只是细节不同、语气更重，不要 revise；若只是补充一个新的侧面，可以 add。',
    '- 若两句互相矛盾，先 tension；只有旧结论确实被证伪时才 revise。**只有一句为真时另一句就为假，才算矛盾。**',
    '- 不要把互补、递进、同一件事的两种说法标成 tension。例如「先做最小的一件」和「剩下的明天再说」不是矛盾，它们可以一起为真。',
    '- 升格不是把两条拼成一句更长的话：父信念必须真的高一层，能解释两个子信念为什么是同一件事。',
    '- 同一对信念不能一边 ascend、一边又对它们 tension／resolve：升格已经处理它们的关系；不要把已经不在当前的子信念再当 tension 两边。',
    '- 当这个桩上还没有任何当前信念时，没有子信念可升格；如果你已经提炼出更高一层的结论，就用 add 写出来。',
    '- 没有够格的，宁可 abstain；不允许为了配额写一条。若 abstain=false，就必须至少给出一个实际动作（add/revise/ascend/tension/resolve）。',
    '',
    '# 引用新产生的信念',
    'tension.a / tension.b 可以写已有信念 id，也可以写 new:<add 的序号>（从 0 开始）。resolve 的 winner 必须是该 tension 的一边。',
    '',
    '# 输出（只输出一个 JSON 对象）',
    '{"abstain":false,"why":"<一句话>","add":[{"text":"...","refs":["..."],"counters":[],"why":"..."}],"revise":[{"id":"<旧 id>","text":"...","refs":["..."],"why":"..."}],"ascend":[{"from":["<id>","<id>"],"text":"...","refs":["..."],"why":"..."}],"tension":[{"a":"<id 或 new:0>","b":"<id 或 new:1>","why":"..."}],"resolve":[{"id":"<tension id>","winner":"<id>","why":"..."}]}',
  ].join('\n');
  return Object.freeze({
    system,
    messages: Object.freeze([Object.freeze({
      role: 'user',
      content: `【第二次阅读：回到同一批条目，检验后再决定】\n\n${context}\n\n【第一次观察（只作参考，不是结论）】\n${JSON.stringify(survey)}`,
    })]),
  });
}

function parseJsonObjectOf(raw, label) {
  if (!isNonEmptyText(raw)) fail(`${label} 须为非空字符串`);
  const text = raw.trim().replace(/^```[a-zA-Z]*\s*/u, '').replace(/\s*```$/u, '');
  const start = text.indexOf('{');
  if (start < 0) fail(`${label} 里找不到 JSON 对象`);
  // 取第一个成对的 JSON 对象：模型常在对象后补一句解释，不能因此把整条反思判失败。
  let depth = 0;
  let inString = false;
  let escaped = false;
  let end = -1;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') { inString = true; continue; }
    if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) { end = index; break; }
    }
  }
  if (end < 0) fail(`${label} 里找不到完整 JSON 对象`);
  try {
    const parsed = JSON.parse(text.slice(start, end + 1));
    if (!isRecord(parsed)) fail(`${label} 的 JSON 须为对象`);
    return parsed;
  } catch (error) {
    fail(`${label} 的 JSON 解析失败：${messageOf(error)}`);
  }
}

export function parseReflectSurvey(raw) {
  const parsed = parseJsonObjectOf(raw, '第一次观察');
  if (typeof parsed.enough !== 'boolean') fail('第一次观察缺布尔 enough');
  const out = { enough: parsed.enough, notes: textOf(parsed.notes) };
  for (const key of ['patterns', 'changes', 'exceptions', 'tensions']) out[key] = stringsOf(parsed[key]);
  out.candidates = (Array.isArray(parsed.candidates) ? parsed.candidates : []).map((item, index) => {
    if (!isRecord(item) || !isNonEmptyText(item.text)) fail(`第一次观察候选[${String(index)}] 缺 text`);
    return { text: item.text.trim(), refs: stringsOf(item.refs), why: textOf(item.why) };
  });
  return out;
}

export function parseReflectPlan(raw) {
  const parsed = parseJsonObjectOf(raw, '最终反思');
  if (typeof parsed.abstain !== 'boolean') fail('最终反思缺布尔 abstain');
  const out = { abstain: parsed.abstain, why: textOf(parsed.why) };
  for (const key of ['add', 'revise', 'ascend', 'tension', 'resolve']) {
    if (parsed[key] !== undefined && !Array.isArray(parsed[key])) fail(`最终反思 ${key} 须为数组`);
    out[key] = Array.isArray(parsed[key]) ? parsed[key] : [];
  }
  const hasAction = ['add', 'revise', 'ascend', 'tension', 'resolve'].some((key) => out[key].length > 0);
  if (parsed.abstain === false && !hasAction) {
    fail('最终反思 abstain=false 却没有任何动作：若没有够格的结论，请 abstain=true；否则把 add/revise/ascend/tension/resolve 写出来');
  }
  return out;
}

function normalizeStandings(store) {
  const openSides = new Set();
  for (const tension of store.tensions) {
    if (tension.status === 'open') { openSides.add(tension.a); openSides.add(tension.b); }
  }
  const standingByFace = new Map();
  const standingByPeg = new Map();
  // 先保住已有的 standing（但正在拉扯里的不能继续当主信念）。
  for (const belief of store.beliefs) {
    if (!isActive(belief)) continue;
    if (belief.status !== 'standing') continue;
    if (openSides.has(belief.id) || standingByPeg.has(belief.peg) || standingByFace.has(belief.face)) {
      belief.status = 'held';
      continue;
    }
    standingByPeg.set(belief.peg, belief.id);
    if (belief.face !== '') standingByFace.set(belief.face, belief.id);
  }
  // 每个桩：若非拉扯中还没有 standing，就选一条不在拉扯中的当前信念成为主信念。
  const pegs = [...new Set(store.beliefs.filter(isActive).map((belief) => belief.peg))];
  for (const peg of pegs) {
    if (standingByPeg.has(peg)) continue;
    const candidate = activeOfPeg(store, peg)
      .filter((belief) => !openSides.has(belief.id) && !standingByFace.has(belief.face))
      .sort((left, right) => left.at - right.at)[0];
    if (candidate === undefined) continue;
    candidate.status = 'standing';
    standingByPeg.set(peg, candidate.id);
    if (candidate.face !== '') standingByFace.set(candidate.face, candidate.id);
  }
  // 一个桩只留一条 standing。
  for (const belief of store.beliefs) {
    if (!isActive(belief)) continue;
    if (belief.status === 'standing' && standingByPeg.get(belief.peg) !== belief.id) belief.status = 'held';
  }
}

function newBeliefOf({ id, peg, face, text, at, refs, counters, why, status, kind, from = [] }) {
  return {
    id, peg, face, text: text.trim(), at, since: at,
    supports: [...refs], counters: [...counters], status, replacedBy: null,
    ...(from.length === 0 ? {} : { from: [...from] }),
    ...(kind === undefined ? {} : { kind }),
    why,
  };
}

function tensionIdOf(peg, a, b, at) {
  const hash = createHash('sha256').update(`${peg}\u0000${a}\u0000${b}\u0000${String(at)}`, 'utf8').digest('hex');
  return `ten:${hash.slice(0, 16)}`;
}

function resolveOpenTensionsInvolving(store, beliefId, winnerId, at, why) {
  const resolved = [];
  for (const tension of store.tensions) {
    if (tension.status !== 'open') continue;
    if (tension.a !== beliefId && tension.b !== beliefId) continue;
    tension.status = 'resolved';
    tension.resolvedAt = at;
    tension.winnerId = winnerId;
    tension.loserId = beliefId;
    tension.history.push({ at, kind: 'resolve', why });
    resolved.push(tension.id);
  }
  return resolved;
}

/**
 * 纯的落地函数：把一次最终反思应用到 (store, peg)，返回新库与读数。
 * 只接受最终 plan 里已列出的操作；不合形状/引用不存在 ⇒ 抛（不静默兜底）。
 */
export function applyReflectionPlan({ store: rawStore, peg, face, at, plan, allowedRefs }) {
  const source = normalizeBeliefStore(rawStore);
  if (!isNonEmptyText(peg)) fail('applyReflectionPlan 需要 peg');
  if (!isFiniteNumber(at)) fail('applyReflectionPlan 需要有限 at');
  if (!isRecord(plan)) fail('最终反思须为对象');
  const allowed = new Set(allowedRefs ?? []);
  const next = clone(source);
  const reading = {
    createdPeg: false, replaced: [], added: [], ascended: [], tensionsOpened: [], tensionsResolved: [],
    abstained: false, changed: false,
  };
  const checkRefs = (refs, where) => {
    const known = stringsOf(refs);
    const unknown = known.filter((ref) => !allowed.has(ref));
    if (unknown.length > 0) fail(`${where} 引用了材料里不存在的 ref：${unknown.join('、')}`);
    return known;
  };
  const activeById = (id) => next.beliefs.find((belief) => belief.id === id && belief.peg === peg && isActive(belief));
  const anyById = (id) => next.beliefs.find((belief) => belief.id === id && belief.peg === peg);
  const addTargets = new Map();
  const addBeliefs = [];

  // revise：旧结论被证伪，保留旧记录，新结论接上。
  for (const [index, item] of (plan.revise ?? []).entries()) {
    if (!isRecord(item) || !isNonEmptyText(item.id) || !isNonEmptyText(item.text)) fail(`revise[${String(index)}] 需要 id 与 text`);
    const old = activeById(item.id);
    if (old === undefined) fail(`revise[${String(index)}] 指向的信念不是当前信念：${item.id}`);
    const refs = checkRefs(item.refs, `revise[${String(index)}]`);
    const counters = checkRefs(item.counters, `revise[${String(index)}]`);
    const text = item.text.trim();
    if (text === old.text) continue;
    const id = compiled.beliefCore().beliefIdOf(peg, text, at);
    if (next.beliefs.some((belief) => belief.id === id)) continue;
    const replacement = newBeliefOf({
      id, peg, face: face ?? old.face, text, at, refs, counters, why: textOf(item.why) || '反思改写',
      status: old.status === 'standing' ? 'standing' : 'held',
    });
    old.status = 'superseded'; old.replacedBy = id; old.supersededAt = at; old.supersededBy = id;
    next.beliefs.push(replacement);
    reading.changed = true; reading.createdPeg = true;
    reading.replaced.push({ peg, id, replacedId: old.id });
    reading.tensionsResolved.push(...resolveOpenTensionsInvolving(next, old.id, id, at, '旧结论被证伪，改由新信念承载'));
  }

  // add：同一桩可以有多条当前信念；相同文本不重复造。
  for (const [index, item] of (plan.add ?? []).entries()) {
    if (!isRecord(item) || !isNonEmptyText(item.text)) fail(`add[${String(index)}] 需要 text`);
    const refs = checkRefs(item.refs, `add[${String(index)}]`);
    const counters = checkRefs(item.counters, `add[${String(index)}]`);
    const text = item.text.trim();
    const duplicate = next.beliefs.find((belief) => belief.peg === peg && belief.text === text && (isActive(belief) || belief.replacedBy !== null));
    if (duplicate !== undefined) {
      // 已经有过同一句：视作幂等；若当前仍在，参与 new 引用。
      if (isActive(duplicate)) addTargets.set(index, duplicate.id);
      addBeliefs.push({ index, id: duplicate.id, skipped: true });
      continue;
    }
    const id = compiled.beliefCore().beliefIdOf(peg, text, at);
    const status = activeOfPeg(next, peg).length === 0 ? 'standing' : 'held';
    const belief = newBeliefOf({
      id, peg, face: face ?? '', text, at, refs, counters, why: textOf(item.why) || '反思产生',
      status, kind: 'grounded',
    });
    next.beliefs.push(belief);
    addTargets.set(index, id);
    addBeliefs.push({ index, id, skipped: false });
    reading.changed = true; reading.createdPeg = true;
    reading.added.push({ peg, id, text: belief.text });
  }

  // ascend：把两条以上当前信念升格到更高一层；子信念留痕。
  for (const [index, item] of (plan.ascend ?? []).entries()) {
    if (!isRecord(item) || !isNonEmptyText(item.text) || !Array.isArray(item.from)) fail(`ascend[${String(index)}] 需要 from 与 text`);
    const from = stringsOf(item.from);
    if (from.length < 2 || new Set(from).size !== from.length) fail(`ascend[${String(index)}] 至少需要两条不同的当前信念`);
    const children = from.map((id) => activeById(id));
    if (children.some((belief) => belief === undefined)) fail(`ascend[${String(index)}] 的 from 里有不存在或已不在当前的信念`);
    const refs = checkRefs(item.refs, `ascend[${String(index)}]`);
    const counters = checkRefs(item.counters, `ascend[${String(index)}]`);
    const text = item.text.trim();
    if (children.some((belief) => belief.text === text)) continue;
    const id = compiled.beliefCore().beliefIdOf(peg, text, at);
    if (next.beliefs.some((belief) => belief.id === id)) continue;
    const parent = newBeliefOf({
      id, peg, face: face ?? children[0].face, text, at, refs, counters,
      why: textOf(item.why) || '更高一层的同一件事', status: 'standing', kind: 'ascended', from,
    });
    for (const child of children) {
      child.status = 'absorbed'; child.replacedBy = id; child.absorbedBy = id; child.supersededAt = at; child.supersededBy = id;
      reading.tensionsResolved.push(...resolveOpenTensionsInvolving(next, child.id, id, at, `升格为父信念 ${id}`));
    }
    next.beliefs.push(parent);
    reading.changed = true; reading.createdPeg = true;
    reading.ascended.push({ peg, id, from, text: parent.text });
  }

  // tension：两句都留下，不强行 replace；引用可用已有 id 或 new:<add 序号>。
  for (const [index, item] of (plan.tension ?? []).entries()) {
    if (!isRecord(item) || !isNonEmptyText(item.a) || !isNonEmptyText(item.b)) fail(`tension[${String(index)}] 需要 a/b`);
    const resolve = (value) => {
      const match = /^new:(\d+)$/u.exec(value);
      if (match === null) return value;
      const target = addTargets.get(Number(match[1]));
      if (target === undefined) fail(`tension[${String(index)}] 引用了不存在的 new:${match[1]}`);
      return target;
    };
    const aId = resolve(item.a); const bId = resolve(item.b);
    if (aId === bId) fail(`tension[${String(index)}] 两边不能是同一条信念`);
    const a = activeById(aId); const b = activeById(bId);
    if (a === undefined || b === undefined) fail(`tension[${String(index)}] 两边都必须是当前信念`);
    const existing = next.tensions.find((tension) => tension.status === 'open'
      && ((tension.a === aId && tension.b === bId) || (tension.a === bId && tension.b === aId)));
    if (existing !== undefined) continue;
    const id = tensionIdOf(peg, aId, bId, at);
    if (next.tensions.some((tension) => tension.id === id)) continue;
    next.tensions.push({
      id, peg, a: aId, b: bId, since: at, status: 'open',
      history: [{ at, kind: 'open', why: textOf(item.why) || '两句都还活着，先保留拉扯' }],
    });
    a.status = 'held'; b.status = 'held';
    reading.changed = true;
    reading.tensionsOpened.push({ peg, id, a: aId, b: bId });
  }

  // resolve：只有证据真的落定，才让一边退下。
  for (const [index, item] of (plan.resolve ?? []).entries()) {
    if (!isRecord(item) || !isNonEmptyText(item.id) || !isNonEmptyText(item.winner)) fail(`resolve[${String(index)}] 需要 id 与 winner`);
    const tension = next.tensions.find((row) => row.id === item.id && row.status === 'open');
    if (tension === undefined) fail(`resolve[${String(index)}] 找不到 open 的 tension：${item.id}`);
    if (item.winner !== tension.a && item.winner !== tension.b) fail(`resolve[${String(index)}] winner 必须是该 tension 的一边`);
    const winner = activeById(item.winner);
    if (winner === undefined) fail(`resolve[${String(index)}] winner 已不在当前信念里`);
    const loserId = item.winner === tension.a ? tension.b : tension.a;
    const loser = anyById(loserId);
    if (loser !== undefined && isActive(loser)) {
      loser.status = 'superseded'; loser.replacedBy = winner.id; loser.supersededAt = at; loser.supersededBy = winner.id;
    }
    tension.status = 'resolved'; tension.resolvedAt = at; tension.winnerId = winner.id; tension.loserId = loserId;
    tension.history.push({ at, kind: 'resolve', why: textOf(item.why) || '证据落定' });
    reading.changed = true;
    reading.tensionsResolved.push(tension.id);
  }

  if (plan.abstain === true && reading.changed) fail('最终反思同时 abstain 与产生动作，语义冲突');
  if (plan.abstain === false && !reading.changed) fail('最终反思 abstain=false 却没有产生任何变化');
  if (!reading.changed) reading.abstained = true;
  else reading.abstained = false;
  normalizeStandings(next);
  // 再校验一次：任何不变量破坏都在写盘前暴露。
  const normalized = normalizeBeliefStore(next);
  return { store: normalized, reading };
}

function readingOfError(message, where, at, extra = {}) {
  return freezeReading({
    ok: false, at, errors: [message], gaps: [message],
    storeFile: where.storeFile, readingsFile: where.readingsFile, ...extra,
  });
}

async function callModel(llm, prompt, deadline) {
  const raw = await llm.complete({ system: prompt.system, messages: prompt.messages, deadline });
  return typeof raw === 'string' ? raw : String(raw ?? '');
}

export async function runBeliefReflection(input = {}) {
  const paths = memoryV2BeliefPaths(input.runtimeDir, input.dataDir);
  const where = {
    at: input.at,
    storeFile: isNonEmptyText(input.beliefStoreFile) ? input.beliefStoreFile.trim() : paths.beliefStoreFile,
    readingsFile: isNonEmptyText(input.readingsFile) ? input.readingsFile.trim() : paths.readingsFile,
    topicStoreFile: isNonEmptyText(input.topicStoreFile) ? input.topicStoreFile.trim() : paths.topicStoreFile,
    memoryIndexFile: isNonEmptyText(input.memoryIndexFile) ? input.memoryIndexFile.trim() : paths.memoryIndexFile,
    expectationChainFile: isNonEmptyText(input.expectationChainFile) ? input.expectationChainFile.trim() : paths.expectationChainFile,
    paramsFile: isNonEmptyText(input.paramsFile) ? input.paramsFile.trim() : paths.paramsFile,
    motifsFile: isNonEmptyText(input.motifsFile) ? input.motifsFile.trim() : paths.motifsFile,
  };
  if (!isFiniteNumber(where.at)) {
    throw new XinyunError('INVALID_INPUT', '信念反思需要显式 at（epoch 秒，有限数）', {
      stage: 'belief', retryable: false, detail: { at: where.at },
    });
  }
  return serialized(where.storeFile, () => runReflectionLocked(input, where));
}

async function runReflectionLocked(input, where) {
  const at = Math.floor(where.at);
  const log = typeof input.log === 'function' ? input.log : () => {};
  let params; let table; let index; let blocks; let chains; let store;
  try { params = compiled.beliefWire().loadBeliefParams(where.paramsFile); }
  catch (error) { return readingOfError(`读取信念参数件失败：${messageOf(error)}`, where, at); }
  try {
    const raw = JSON.parse(readFileSync(where.motifsFile, 'utf8').replace(/^\uFEFF/u, ''));
    table = compiled.topicAgent().parseTidyPegTable(raw, where.motifsFile);
  } catch (error) { return readingOfError(`读取桩表失败：${messageOf(error)}`, where, at); }
  try { index = compiled.memoryIndex().readMemoryIndex(where.memoryIndexFile).index; }
  catch (error) { return readingOfError(`读取记忆索引失败：${messageOf(error)}`, where, at); }
  try { blocks = compiled.topicStore().readTopicStore(where.topicStoreFile, table).store.blocks ?? []; }
  catch (error) { return readingOfError(`读取话题库/块链失败：${messageOf(error)}`, where, at); }
  try { chains = compiled.chainWire().readExpectationChainStore(params, where.expectationChainFile).chains ?? []; }
  catch (error) { return readingOfError(`读取期待链失败：${messageOf(error)}`, where, at); }
  try { store = readStoreFile(where.storeFile); }
  catch (error) { return readingOfError(`读取信念库失败（旧文件未动）：${messageOf(error)}`, where, at); }

  let requests;
  try {
    requests = compiled.beliefWire().beliefRequestsOf({
      index, blocks, chains, store: legacyViewOf(store), params,
    });
  } catch (error) { return readingOfError(`信念门预判失败：${messageOf(error)}`, where, at); }
  const possible = requests.filter((request) => request.gate.possible === true);
  const possibleReading = possible.map((request) => Object.freeze({
    peg: request.peg,
    reasons: Object.freeze(request.gate.reasons.map((reason) => reason.kind)),
  }));
  if (possible.length === 0) {
    const reading = freezeReading({
      ok: true, at, pegs: requests.length, possible: possibleReading, calls: 0, written: false,
      storeFile: where.storeFile, readingsFile: where.readingsFile,
    });
    try { writeReading(where.readingsFile, { step: 'belief-reflection', ...reading }); } catch { /* 读数失败不影响结果 */ }
    return reading;
  }

  const resolvedLlm = await resolveBeliefLlmOf(input);
  if (resolvedLlm.llm === null) return readingOfError(resolvedLlm.gap, where, at, {
    pegs: requests.length, possible: possibleReading,
  });
  const llm = resolvedLlm.llm;
  const deadline = isRecord(input.deadline) && isFiniteNumber(input.deadline.epochSeconds)
    ? input.deadline
    : Object.freeze({ __kind: 'timestamp', epochSeconds: at + 180 });
  const created = new Set();
  const kept = new Set();
  const abstained = new Set();
  const replaced = [];
  const added = [];
  const ascended = [];
  const tensionsOpened = [];
  const tensionsResolved = [];
  const errors = [];
  const reflections = [];
  const settleChainIds = new Set();
  let calls = 0;
  let anySuccess = false;
  let working = store;

  for (const request of possible) {
    const peg = request.peg;
    const face = table.faces.find((row) => row.pegs.some((item) => item.id === peg))?.id ?? '';
    const material = request.material;
    const allowedRefs = material.entries.map((entry) => entry.ref);
    let survey;
    try {
      calls += 1;
      const reply = await callModel(llm, renderReflectSurveyPrompt({ material, store: working, peg }), deadline);
      survey = parseReflectSurvey(reply);
    } catch (error) {
      errors.push(`${peg}：第一次阅读失败：${messageOf(error)}`);
      continue;
    }
    let plan;
    let surveyEnough = survey.enough;
    if (surveyEnough === false) {
      plan = { abstain: true, why: '第一次阅读判断证据不足', add: [], revise: [], ascend: [], tension: [], resolve: [] };
    } else {
      let lastReason = '';
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        try {
          const prompt = renderReflectDecidePrompt({ material, store: working, peg, survey });
          const messages = lastReason === ''
            ? prompt.messages
            : [...prompt.messages, { role: 'user', content: `【上一轮不合】\n${lastReason}\n按这个原因改一次，仍然只输出一个 JSON 对象。` }];
          calls += 1;
          const reply = await callModel(llm, { ...prompt, messages }, deadline);
          plan = parseReflectPlan(reply);
          break;
        } catch (error) {
          lastReason = messageOf(error);
        }
      }
      if (plan === undefined) {
        errors.push(`${peg}：最终反思两次都没过：${lastReason}`);
        continue;
      }
    }
    try {
      const memo = compiled.beliefCore().beliefMemoOf({ pegId: peg, entries: material.entries, chains: material.chains, params, at });
      const applied = applyReflectionPlan({ store: working, peg, face, at, plan, allowedRefs });
      const otherMemos = working.memos.filter((item) => item.pegId !== peg);
      working = normalizeBeliefStore({ ...applied.store, memos: [...otherMemos, memo] });
      anySuccess = true;
      if (applied.reading.abstained) abstained.add(peg);
      if (applied.reading.createdPeg) created.add(peg);
      if (!applied.reading.changed) kept.add(peg);
      replaced.push(...applied.reading.replaced);
      added.push(...applied.reading.added);
      ascended.push(...applied.reading.ascended);
      tensionsOpened.push(...applied.reading.tensionsOpened);
      tensionsResolved.push(...applied.reading.tensionsResolved);
      for (const chain of material.chains) if (chain.status === 'closed') settleChainIds.add(chain.id);
      reflections.push(Object.freeze({
        peg, survey, plan, changed: applied.reading.changed, abstained: applied.reading.abstained,
      }));
    } catch (error) {
      errors.push(`${peg}：反思落地失败：${messageOf(error)}`);
    }
  }

  let written = false;
  if (anySuccess) {
    try {
      writeJsonAtomic(where.storeFile, working);
      written = true;
    } catch (error) {
      return readingOfError(`信念库写盘失败（旧文件未动）：${messageOf(error)}`, where, at, {
        pegs: requests.length, possible: possibleReading, calls,
        errors: [...errors, `信念库写盘失败：${messageOf(error)}`],
        storeFile: where.storeFile, readingsFile: where.readingsFile,
      });
    }
  }
  const reading = freezeReading({
    ok: errors.length === 0,
    at, pegs: requests.length, possible: possibleReading, calls,
    created: [...created], replaced, kept: [...kept], abstained: [...abstained],
    errors, gaps: errors, settleChainIds: [...settleChainIds],
    added, ascended, tensionsOpened, tensionsResolved, reflections,
    storeFile: where.storeFile, readingsFile: where.readingsFile, written,
  });
  try { writeReading(where.readingsFile, { step: 'belief-reflection', ...reading }); } catch (error) {
    log(`[memory-v2] 信念反思读数追加失败：${messageOf(error)}`);
  }
  log(`[memory-v2] 信念反思：过门 ${String(possible.length)}／桩 ${String(requests.length)}；调用 ${String(calls)}；`
    + `新增 ${String(added.length)}／替换 ${String(replaced.length)}／升格 ${String(ascended.length)}／`
    + `拉扯 ${String(tensionsOpened.length)}／落下 ${String(tensionsResolved.length)}／不产生 ${String(abstained.size)}`);
  return reading;
}

function writeReading(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify(value)}\n`, 'utf8');
}

export default {
  BELIEF_REFLECTION_SCHEMA,
  BELIEF_REFLECTION_STORE_VERSION,
  BELIEF_REFLECTION_PROMPT_VERSION,
  normalizeBeliefStore,
  parseReflectSurvey,
  parseReflectPlan,
  applyReflectionPlan,
  renderReflectSurveyPrompt,
  renderReflectDecidePrompt,
  runBeliefReflection,
};
