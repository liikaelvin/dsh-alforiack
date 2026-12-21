/**
 * lib/role-tools.js —— 角色七件固定工具（DSH ToolDefinition 形状）
 *
 * 固定七件（无启停/卸载）：
 *   - edit_cognition  : 角色自改，走 lib/self-edit.js 权限层 + lib/self-edit-store.js 落盘
 *   - memory_recall   : 只读心云（lib/memory-recall.js），单次约 3000 字预算，超了明说
 *   - cognition_read  : 只读认知层（cognition.json + cognition-side.json），不含 work
 *   - diary_read      : 只读日记（复用 compiled diary-read + searchDiary；from/to/keyword；诚实空）
 *   - lexicon_query   : 查说法（读档案内 <runtimeDir>/cognition-lexicon.json；缺表读 seed）
 *   - lexicon_remember: 记说法（同说法覆盖 + 写后回读；表唯一）
 *   - request_sleep   : 请求入睡（当前绑定 state/runtimeDir 下调 lib/sleep-wake.js:requestSleep）
 *
 * 〔DSH 工具名校验〕DSH 要求 tools[].name 匹配 ^[a-zA-Z0-9_-]+$；旧名带点号
 * （memory.recall / cognition.read / diary.read）会被端点以 INVALID_REQUEST 拒绝，
 * 因此线上注册名统一用下划线（memory_recall / cognition_read / diary_read / lexicon_query / lexicon_remember）。
 * 导出常量名仍保留 TOOL_* 以兼容旧引用。
 *
 * 所有工具定义直接使用 DSH ToolDefinition 对象形状
 * （name / description / parameters / output:{schema,render} / execute），
 * 不依赖 @deepseek-ai/dsh-tools 包；由 lib/loop-bridge.js 在 agent.ctx.get('tools') 上按 agent 作用域注册。
 *
 * 纪律：
 *  - 工具失败一律回给模型（不抛穿 / 不关轮次）；
 *  - 只读三件绝不写盘、不编内容；查不到如实空 + 原因；
 *  - edit_cognition 只调用权限层/存储适配，本件不复制第二份权限表；
 *  - 说法两件只碰档案内语言经验表（不碰封存档案/快照/认知层/记忆等其它文件），输出人话不吐内部路径。
 */

import { readJsonFile, NODE_IO } from '../../../app/dist/core/cache/atomic.js';
import { xinyunPaths } from './archive-store.js';
import { executeArchiveSelfEdit } from './self-edit-store.js';
import { recallMemories } from './memory-recall.js';
import { recordActionMemory } from './memory-store.js';
import { NOTE_MAX } from './self-edit.js';
import { queryDiary, DIARY_DIR_NAME } from './diary-store.js';
import { requestSleep } from './sleep-wake.js';
import { readBinding } from './session-binding.js';
import { sanitizeIdleText } from './idle-candidates.js';
import {
  COGNITION_KINDS,
  TRIGGER_STRENGTHS,
  LEXICON_QUERY_TOOL,
  LEXICON_REMEMBER_TOOL,
  queryArchiveLexicon,
  rememberArchiveLexicon,
} from './lexicon-tools.js';

export const TOOL_EDIT_COGNITION = 'edit_cognition';
export const TOOL_MEMORY_RECALL = 'memory_recall';
export const TOOL_COGNITION_READ = 'cognition_read';
export const TOOL_DIARY_READ = 'diary_read';
export const TOOL_LEXICON_QUERY = LEXICON_QUERY_TOOL;
export const TOOL_LEXICON_REMEMBER = LEXICON_REMEMBER_TOOL;
export const TOOL_REQUEST_SLEEP = 'request_sleep';
export const REQUEST_SLEEP_REASON_MAX_CHARS = 80;

/** 七件固定成员（顺序固定；没有 enabled / unload / 启停）。 */
export const ROLE_TOOL_NAMES = Object.freeze([
  TOOL_EDIT_COGNITION,
  TOOL_MEMORY_RECALL,
  TOOL_COGNITION_READ,
  TOOL_DIARY_READ,
  TOOL_LEXICON_QUERY,
  TOOL_LEXICON_REMEMBER,
  TOOL_REQUEST_SLEEP,
]);

export const ROLE_RECEIPT_BUDGET_CHARS = 3000;
export { DIARY_DIR_NAME };

/** 已登记缺口（日记链已接入，当前无剩余缺口；保留导出供对账）。 */
export const ROLE_TOOL_GAPS = Object.freeze([]);

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const textOf = (value) => (typeof value === 'string' ? value.trim() : '');
const charCount = (text) => [...String(text)].length;

const NULLABLE_STRING = Object.freeze({ oneOf: Object.freeze([{ type: 'string' }, { type: 'null' }]) });

const EDIT_COGNITION_PARAMETERS = Object.freeze({
  type: 'object',
  properties: {
    type: {
      type: 'string',
      enum: ['note', 'diary', 'self', 'user', 'relation', 'self_preference', 'self_habit', 'user_preference', 'user_habit', 'appearance', 'name', 'user_name', 'user_gender', 'user_birth_month'],
      description: '留在哪一栏（self＝你对自己的看法，user＝你对他的看法，relation＝你对你们关系的看法，name＝你对自己名字的看法，user_name＝你对他名字的认知，user_gender＝他的性别，user_birth_month＝他的生日月份，appearance＝你可改的外貌；名字不是命令，性别/生日等档案事实也只是你接受下来的认知）',
    },
    action: {
      type: 'string',
      enum: ['list', 'write', 'edit', 'delete', 'pin'],
      description: '你想怎么做（list＝看看现在记着什么，write＝写下你接受的看法，edit＝改成新的说法，delete＝放下它，pin＝放在心上）',
    },
    id: { type: 'string', description: 'type=note 的 edit/delete/pin 要先 list 拿到 id' },
    text: { type: 'string', description: '那条你接受下来的话（type=name 就是你觉得属于自己的名字；type=user_name 只写他告诉你的名字本身；type=user_gender 写性别如「男」；type=user_birth_month 写生日月份如「1998-05」）' },
    about: { type: 'string', description: '关于谁、哪件事' },
    pinned: { type: 'boolean', description: '置顶与否' },
  },
  required: ['type', 'action'],
});

const MEMORY_RECALL_PARAMETERS = Object.freeze({
  type: 'object',
  properties: {
    keyword: { type: 'string', description: '关键词（可多词，空格分隔）；可省略，改用时间/行为/锚点/翻页条件' },
    from: { type: 'string', description: '起始时间（含）：YYYY-MM-DD 或 YYYY-MM-DD HH:MM[:SS]（上海时区），也收 ISO/epoch。例：{"from":"2026-12-20","to":"2026-12-20"}' },
    to: { type: 'string', description: '结束时间（含）：YYYY-MM-DD；只写日期时含当天全天' },
    before: { type: 'string', description: '锚点：已有结果里的 id，或时间。只查严格早于它的；配 limit=1 就是“那件事之前最近的一件事”。例：{"before":"act-cognition-1790000102","limit":1}' },
    after: { type: 'string', description: '锚点：已有结果里的 id，或时间。只查严格晚于它的；配 limit=1 就是“那件事之后最近的一件事”' },
    action: { type: 'string', enum: ['diary', 'sleep', 'wake', 'note', 'cognition', 'lexicon', 'migration'], description: '按行为查：diary 写日记 / sleep 睡觉 / wake 醒来 / note 写便签 / cognition 改认知 / lexicon 记说法 / migration 迁移档案' },
    kind: { type: 'string', enum: ['conversation', 'action', 'memory'], description: '按大类查：conversation 对话 / action 动作 / memory 其他记忆' },
    order: { type: 'string', enum: ['relevance', 'time_asc', 'time_desc'], description: '排序：relevance 相关度 / time_asc 由早到晚 / time_desc 由晚到早；省略时关键词走相关度、时间锚点走最近优先，只给结构条件走由晚到早' },
    limit: { type: 'integer', minimum: 1, maximum: 20, description: '最多返回几条，默认 5；找前/后一件事用 1；翻页配合 offset' },
    offset: { type: 'integer', minimum: 0, description: '跳过前几条（翻页）' },
  },
});

const PART_VALUES = Object.freeze([
  'self', 'about-him', 'world', 'relation',
  'self-preference', 'self-habit', 'user-preference', 'user-habit', 'appearance', 'notes',
]);
const COGNITION_READ_PARAMETERS = Object.freeze({
  type: 'object',
  properties: {
    part: {
      oneOf: [
        { type: 'string', enum: [...PART_VALUES] },
        { type: 'array', items: { type: 'string', enum: [...PART_VALUES] } },
      ],
      description: '只取一块（省略＝全部）；也可以给数组同时取多块（world/relation/喜好/习惯/外貌都在这份认知层里）',
    },
  },
});

const DIARY_READ_PARAMETERS = Object.freeze({
  type: 'object',
  properties: {
    from: { type: 'string', description: '起始日期 YYYY-MM-DD（含）' },
    to: { type: 'string', description: '结束日期 YYYY-MM-DD（含）' },
    keyword: { type: 'string', description: '关键词（可多词，空格分隔）' },
  },
});

const LEXICON_QUERY_PARAMETERS = Object.freeze({
  type: 'object',
  properties: {
    说法: { type: 'string', description: '你想查的那个说法（原话里的词或短句）' },
    audience: { type: 'string', description: '只对某段关系成立的私人约定才填对谁（普通说法不用给）' },
  },
  required: ['说法'],
});

const LEXICON_REMEMBER_PARAMETERS = Object.freeze({
  type: 'object',
  properties: {
    说法: { type: 'string', description: '你要记下的那个说法（同一个说法再记一次会覆盖旧的，不并存）' },
    读法: { type: 'string', description: '这个说法是什么意思、该怎么接' },
    强弱: {
      type: 'string',
      enum: [...TRIGGER_STRENGTHS],
      description: 'strong＝直接认定／weak＝只是留意（认不出会被拒，不会默认弱）',
    },
    类别: {
      type: 'string',
      enum: [...COGNITION_KINDS],
      description: `这个说法属于哪一类：${COGNITION_KINDS.join('／')}（表里已有的说法可以省略，沿用原类别）`,
    },
    audience: { type: 'string', description: '只对某段关系成立的私人约定必须填对谁；不是私人约定不用给' },
  },
  required: ['说法', '读法', '强弱'],
});

const REQUEST_SLEEP_PARAMETERS = Object.freeze({
  type: 'object',
  properties: {
    reason: {
      type: 'string',
      maxLength: REQUEST_SLEEP_REASON_MAX_CHARS,
      description: '为什么想睡（可选，很短的一句；不给也行）',
    },
  },
});

const EDIT_COGNITION_OUTPUT = Object.freeze({
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    tool: { type: 'string' },
    reason: NULLABLE_STRING,
    result: { oneOf: [{ type: 'object' }, { type: 'null' }] },
    changedFiles: { type: 'array', items: { type: 'string' } },
    content: { type: 'string' },
  },
  required: ['ok', 'tool', 'content'],
});

const MEMORY_RECALL_OUTPUT = Object.freeze({
  type: 'object',
  properties: {
    keyword: { type: 'string' },
    hits: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '记忆 id；可直接填进下一次 before/after 当锚点' },
          text: { type: 'string' },
          meta: {
            type: 'object',
            description: '时间与来源：at/atText（上海时间）/atIso/agoSeconds/kind/action/source/about，以及 rank/score/level/matched',
            properties: {
              rank: { type: 'integer' },
              score: { type: 'number' },
              level: { type: 'string' },
              matched: { type: 'array', items: { type: 'string' } },
              at: { oneOf: [{ type: 'number' }, { type: 'null' }] },
              atText: { oneOf: [{ type: 'string' }, { type: 'null' }] },
              atIso: { oneOf: [{ type: 'string' }, { type: 'null' }] },
              agoSeconds: { oneOf: [{ type: 'number' }, { type: 'null' }] },
              kind: { oneOf: [{ type: 'string' }, { type: 'null' }] },
              action: { oneOf: [{ type: 'string' }, { type: 'null' }] },
              source: { oneOf: [{ type: 'string' }, { type: 'null' }] },
              about: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            },
          },
        },
        required: ['id', 'text'],
      },
    },
    empty: { type: 'boolean' },
    emptyReason: NULLABLE_STRING,
    code: NULLABLE_STRING,
    truncated: { type: 'boolean' },
    content: { type: 'string' },
  },
  required: ['keyword', 'hits', 'empty', 'emptyReason', 'code', 'content'],
});

const COGNITION_READ_OUTPUT = Object.freeze({
  type: 'object',
  properties: {
    part: { type: 'string' },
    view: { type: 'object' },
    empty: { type: 'boolean' },
    emptyReason: NULLABLE_STRING,
    content: { type: 'string' },
  },
  required: ['part', 'view', 'empty', 'emptyReason', 'content'],
});

const DIARY_READ_OUTPUT = Object.freeze({
  type: 'object',
  properties: {
    entries: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          date: { type: 'string' },
          text: { type: 'string' },
        },
        required: ['date', 'text'],
      },
    },
    hits: { type: 'array', items: { type: 'object' } },
    empty: { type: 'boolean' },
    emptyReason: NULLABLE_STRING,
    code: NULLABLE_STRING,
    truncated: { type: 'boolean' },
    content: { type: 'string' },
  },
  required: ['entries', 'hits', 'empty', 'emptyReason', 'code', 'truncated', 'content'],
});

const LEXICON_HIT_SCHEMA = Object.freeze({
  type: 'object',
  properties: {
    id: { type: 'string' },
    kind: { type: 'string' },
    read: { type: 'string' },
    strength: { type: 'string' },
    form: { type: 'string' },
    hitBy: { type: 'string' },
    validUntil: { oneOf: [{ type: 'number' }, { type: 'null' }] },
    validity: { type: 'string' },
    privateWith: { type: 'string' },
  },
  required: ['id', 'kind', 'read', 'strength', 'form', 'hitBy', 'validUntil', 'validity'],
});

const LEXICON_QUERY_OUTPUT = Object.freeze({
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    说法: { type: 'string' },
    hits: { type: 'array', items: LEXICON_HIT_SCHEMA },
    empty: { type: 'boolean' },
    emptyReason: NULLABLE_STRING,
    content: { type: 'string' },
  },
  required: ['ok', '说法', 'hits', 'empty', 'emptyReason', 'content'],
});

const LEXICON_REMEMBER_OUTPUT = Object.freeze({
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    说法: { type: 'string' },
    id: NULLABLE_STRING,
    overwritten: { type: 'boolean' },
    reason: NULLABLE_STRING,
    content: { type: 'string' },
  },
  required: ['ok', '说法', 'id', 'overwritten', 'reason', 'content'],
});

const REQUEST_SLEEP_OUTPUT = Object.freeze({
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    tool: { type: 'string' },
    status: { type: 'string' },
    reason: NULLABLE_STRING,
    code: NULLABLE_STRING,
    requestReason: NULLABLE_STRING,
    phase: NULLABLE_STRING,
    sleeping: { type: 'boolean' },
    duplicate: { type: 'boolean' },
    duplicateReason: NULLABLE_STRING,
    changed: { type: 'boolean' },
    written: { type: 'boolean' },
    requestedBy: { type: 'string' },
    content: { type: 'string' },
  },
  required: ['ok', 'tool', 'status', 'reason', 'code', 'requestReason', 'phase', 'sleeping', 'duplicate', 'duplicateReason', 'changed', 'written', 'requestedBy', 'content'],
});

const strengthLabel = (value) => (value === 'strong' ? '强' : '弱');
const optionalAudience = (value) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined);

function sanitizeLexiconMiss(reason) {
  return String(reason ?? '')
    .replace(/（[^）]*lex\|[^）]*）/gu, '')
    .replace(/另有 \d+ 条私人约定/gu, '另有私人约定')
    .replace(/\s+/gu, ' ')
    .trim();
}

function humanLexiconReject(result, args) {
  const 说法 = typeof args.说法 === 'string' ? args.说法.trim() : '';
  switch (result?.reason) {
    case 'target-empty':
      return 说法 === ''
        ? '说法是空的，没东西可记'
        : `说法「${说法}」只有标点或空白，记了也永远查不到`;
    case 'read-empty':
      return '读法是空的：得说清这个说法是什么意思、该怎么接';
    case 'strength-invalid': {
      const raw = typeof args.强弱 === 'string' ? args.强弱.trim() : String(args.强弱 ?? '');
      return `强弱「${raw}」认不出，只收 strong（直接认定）或 weak（只留意）`;
    }
    case 'kind-unknown': {
      const raw = typeof args.类别 === 'string' ? args.类别.trim() : String(args.类别 ?? '');
      return `类别「${raw}」不在八类里（${COGNITION_KINDS.join('／')}）`;
    }
    case 'kind-required':
      return `表里还没有「${说法}」这条，得说清它属于哪一类（${COGNITION_KINDS.join('／')}）`;
    case 'audience-required':
      return '类别是私人约定，得说清 audience（只对谁／哪段关系成立）';
    case 'audience-not-allowed':
      return '不是私人约定，就不该给 audience（普通说法不能冒充私人约定）';
    default:
      return typeof result?.detail === 'string' && result.detail !== ''
        ? result.detail
        : '这个说法没通过校验';
  }
}

function textContent(value) {
  return Object.freeze([{ type: 'text', text: typeof value?.content === 'string' ? value.content : '' }]);
}

function safeReadJson(file, io, label) {
  try {
    return { value: readJsonFile(file, io), error: null, label };
  } catch (error) {
    return {
      value: null,
      error: `${label}：${error instanceof Error ? error.message : String(error)}`,
      label,
    };
  }
}

function jsonSafe(value) {
  return JSON.parse(JSON.stringify(value));
}

/** 简单版 3000 字回执（原文照录，不摘要；超了明说还有几条没展开）。 */
function receiptOfBounded(label, query, hits, empty, emptyReason, budget = ROLE_RECEIPT_BUDGET_CHARS) {
  const checked = query === '' ? '（无检索词）' : query;
  if (empty) {
    return { content: `没有相关内容（查过：${checked}；原因：${emptyReason ?? '检索执行了但没有命中'}）`, truncated: false };
  }
  const head = `[${label}] 关键词「${checked}」命中 ${String(hits.length)} 条：`;
  const lines = [head];
  const bodies = [];
  let used = charCount(head);
  for (const hit of hits) {
    const line = `${String(bodies.length + 1)}. [${hit.id}] ${hit.text}`;
    if (used + charCount(line) + 1 > budget) break;
    bodies.push(line);
    used += charCount(line) + 1;
  }
  let truncated = false;
  if (bodies.length < hits.length) {
    truncated = true;
    const hiddenOf = () => hits.length - bodies.length;
    let note = `（回执到 ${String(budget)} 字上限：还有 ${String(hiddenOf())} 条这次没展开；换关键词再查一次）`;
    while (bodies.length > 0 && used + charCount(note) + 1 > budget) {
      const last = bodies.pop();
      used -= charCount(last) + 1;
      note = `（回执到 ${String(budget)} 字上限：还有 ${String(hiddenOf())} 条这次没展开；换关键词再查一次）`;
    }
    if (used + charCount(note) + 1 > budget) {
      return { content: '（回执字数不够展开这一段）', truncated: true };
    }
    lines.push(...bodies, note);
  } else {
    lines.push(...bodies);
  }
  return { content: lines.join('\n'), truncated };
}

const RECALL_KIND_LABELS = Object.freeze({
  conversation: '对话', action: '动作', memory: '记忆',
});
const RECALL_ACTION_LABELS = Object.freeze({
  diary: '写日记', sleep: '睡觉', wake: '醒来', note: '写便签', cognition: '改认知', lexicon: '记说法', migration: '迁移档案',
});

/** 记忆检索回执：带上时间、类型/行为，而不只是正文。 */
function memoryRecallReceiptOf(condition, hits, empty, emptyReason, budget = ROLE_RECEIPT_BUDGET_CHARS) {
  if (empty) {
    return {
      content: `没有相关内容（查过：${condition === '' ? '（未给条件）' : condition}；原因：${emptyReason ?? '检索执行了但没有命中'}）`,
      truncated: false,
    };
  }
  const head = `[心云] ${condition === '' ? '按条件' : condition} 命中 ${String(hits.length)} 条：`;
  const lines = [head];
  const bodies = [];
  let used = charCount(head);
  for (const hit of hits) {
    const meta = isRecord(hit?.meta) ? hit.meta : {};
    const time = typeof meta['atText'] === 'string' && meta['atText'] !== '' ? meta['atText'] : '时间不详';
    const kind = typeof meta['kind'] === 'string' ? (RECALL_KIND_LABELS[meta['kind']] ?? meta['kind']) : '';
    const action = typeof meta['action'] === 'string' && meta['action'] !== ''
      ? (RECALL_ACTION_LABELS[meta['action']] ?? meta['action']) : '';
    const tag = action !== '' ? action : kind;
    const line = `${String(bodies.length + 1)}. [${hit.id}] ${time}${tag === '' ? '' : ` ｜ ${tag}`} ｜ ${hit.text}`;
    if (used + charCount(line) + 1 > budget) break;
    bodies.push(line);
    used += charCount(line) + 1;
  }
  let truncated = false;
  if (bodies.length < hits.length) {
    truncated = true;
    const hiddenOf = () => hits.length - bodies.length;
    let note = `（回执到 ${String(budget)} 字上限：还有 ${String(hiddenOf())} 条这次没展开；换条件或加 limit 再查）`;
    while (bodies.length > 0 && used + charCount(note) + 1 > budget) {
      const last = bodies.pop();
      used -= charCount(last) + 1;
      note = `（回执到 ${String(budget)} 字上限：还有 ${String(hiddenOf())} 条这次没展开；换条件或加 limit 再查）`;
    }
    if (used + charCount(note) + 1 > budget) {
      return { content: '（回执字数不够展开这一段）', truncated: true };
    }
    lines.push(...bodies, note);
  } else {
    lines.push(...bodies);
  }
  return { content: lines.join('\n'), truncated };
}

function cognitionPartList(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  const list = Array.isArray(raw) ? raw : [raw];
  const parts = [];
  for (const item of list) {
    if (typeof item !== 'string' || !PART_VALUES.includes(item)) {
      return { error: `[cognition] part 只认 ${PART_VALUES.join('／')}（读到 ${JSON.stringify(item)}）；不给＝整份` };
    }
    if (!parts.includes(item)) parts.push(item);
  }
  return parts.length === 0 ? null : parts;
}

function normalizeNotes(sideRaw) {
  if (!isRecord(sideRaw) || !Array.isArray(sideRaw.notes)) return [];
  const rows = sideRaw.notes.filter(isRecord).map((note) => ({
    id: typeof note.id === 'string' ? note.id : '',
    at: typeof note.at === 'number' && Number.isFinite(note.at) ? note.at : 0,
    text: typeof note.text === 'string' ? note.text : '',
    pinned: note.pinned === true,
  }));
  const pinned = rows.filter((note) => note.pinned);
  const rest = rows.filter((note) => !note.pinned);
  return [...pinned, ...rest];
}

function worldNudgeOf(notesCount) {
  return notesCount >= NOTE_MAX
    ? `便签有点多了（${String(notesCount)} 张／上限 ${String(NOTE_MAX)}）：清不清我自己选择，世界只提醒一句`
    : null;
}

function slotJoinedText(cognitionRaw, slot) {
  const slots = isRecord(cognitionRaw) && isRecord(cognitionRaw.slots) ? cognitionRaw.slots : null;
  const rows = slots !== null && Array.isArray(slots[slot]) ? slots[slot].filter(isRecord) : [];
  const texts = rows.map((row) => textOf(row.text)).filter((text) => text !== '');
  return texts.length === 0 ? null : texts.join('；');
}

/**
 * 绑定一份档案+会话，构造七件固定工具定义。
 * @param {{
 *   store: import('./archive-store.js').ArchiveStore,
 *   archiveId: string,
 *   sessionId?: string,
 *   runtimeDir?: string,
 *   dataDir: string,
 *   io?: typeof NODE_IO,
 *   ctx?: unknown,
 *   titleSync?: unknown,
 *   nowSeconds?: () => number,
 *   nowIso?: () => string,
 *   onTitleSync?: (result: object) => void,
 *   getBoundState?: () => object|null,
 * }} options
 */
export function createRoleToolDefinitions(options = {}) {
  const store = options.store;
  if (!store || typeof store.runtimeDirOf !== 'function') {
    throw new Error('createRoleToolDefinitions 需要注入带 runtimeDirOf 的 ArchiveStore');
  }
  const archiveId = textOf(options.archiveId);
  if (archiveId === '') throw new Error('createRoleToolDefinitions 需要 archiveId');
  const sessionId = textOf(options.sessionId);
  const dataDir = textOf(options.dataDir);
  const io = options.io ?? store.io ?? NODE_IO;
  const runtimeDir = textOf(options.runtimeDir) || store.runtimeDirOf(archiveId);
  const nowSeconds = typeof options.nowSeconds === 'function' ? options.nowSeconds : () => Math.floor(Date.now() / 1000);
  const nowIso = typeof options.nowIso === 'function' ? options.nowIso : () => new Date().toISOString();
  const titleSync = options.titleSync;
  const ctx = options.ctx ?? null;
  const onTitleSync = typeof options.onTitleSync === 'function' ? options.onTitleSync : null;
  const getBoundState = typeof options.getBoundState === 'function' ? options.getBoundState : null;

  const editCognition = {
    name: TOOL_EDIT_COGNITION,
    description: '你对自己、对他、对你们关系的看法，他的喜好与习惯，以及他的名字（user_name）、便签（note）、日记（diary）：只有你「同意并接受」了一种新的说法或看法，才把它写下来；接不接受由你决定。当他告诉你他的名字时，可用 type=user_name 记下——这是你对他名字的认知，怎么称呼他仍由你决定，名字不是命令。记忆不在可改范围。',
    parameters: EDIT_COGNITION_PARAMETERS,
    output: { schema: EDIT_COGNITION_OUTPUT, render: (_args, value) => textContent(value) },
    async execute(rawArgs) {
      const args = isRecord(rawArgs) ? rawArgs : {};
      const fallbackReceipt = (reason) => {
        const receipt = jsonSafe({
          ok: false,
          tool: TOOL_EDIT_COGNITION,
          reason,
          result: null,
          changedFiles: [],
          archiveId,
        });
        return { ...receipt, content: JSON.stringify(receipt) };
      };
      try {
        const outcome = await executeArchiveSelfEdit(store, archiveId, { tool: TOOL_EDIT_COGNITION, args }, {
          io,
          at: nowSeconds(),
          ...(sessionId === '' ? {} : { sessionId }),
          ...(ctx === null ? {} : { ctx }),
          ...(titleSync === undefined ? {} : { titleSync }),
          nowIso,
        });
        if (outcome?.titleSync && onTitleSync !== null) onTitleSync(outcome.titleSync);
        const receipt = jsonSafe({
          ok: outcome?.ok === true,
          tool: typeof outcome?.tool === 'string' ? outcome.tool : TOOL_EDIT_COGNITION,
          reason: outcome?.ok === true ? null : (outcome?.reason ?? null),
          result: outcome?.result ?? null,
          changed: outcome?.changed ?? null,
          changedFiles: Array.isArray(outcome?.changedFiles) ? outcome.changedFiles : [],
          archiveId: outcome?.archiveId ?? archiveId,
          ...(outcome?.titleSync === undefined ? {} : { titleSync: outcome.titleSync }),
        });
        return { ...receipt, content: JSON.stringify(receipt) };
      } catch (error) {
        return fallbackReceipt(error instanceof Error ? error.message : String(error));
      }
    },
  };

  const memoryRecall = {
    name: TOOL_MEMORY_RECALL,
    description: '查心云（只读；查不到就是没有，不补位、不编）。可按任意组合找：① 关键词 {keyword:"看海"}；② 时间 {from:"2026-12-20",to:"2026-12-20"}；③ 行为 {action:"diary|sleep|wake|note|cognition|lexicon|migration"}；④ 类型 {kind:"conversation|action|memory"}；⑤ 前后关系：把已有结果里的 id 或时间填进 before/after，limit:1 就是紧邻的前/后一件事，如 {before:"act-cognition-1790000102",limit:1}、{after:"m-1",action:"note",limit:1}；⑥ 只给 limit/order 也能列最近的。结果每条带 id、text、atText（上海时间）、kind、action；这些 id 可直接作为下一次 before/after 的锚点。',
    parameters: MEMORY_RECALL_PARAMETERS,
    output: { schema: MEMORY_RECALL_OUTPUT, render: (_args, value) => textContent(value) },
    async execute(rawArgs) {
      const args = isRecord(rawArgs) ? rawArgs : {};
      const keyword = textOf(args.keyword);
      const from = args.from;
      const to = args.to;
      const before = args.before;
      const after = args.after;
      const action = textOf(args.action).toLowerCase();
      const kind = textOf(args.kind).toLowerCase();
      const order = textOf(args.order).toLowerCase();
      const hasText = (value) => (typeof value === 'string' && value.trim() !== '') || (typeof value === 'number' && Number.isFinite(value));
      const conditionParts = [];
      if (keyword !== '') conditionParts.push(`关键词「${keyword}」`);
      if (hasText(from)) conditionParts.push(`从 ${String(from)}`);
      if (hasText(to)) conditionParts.push(`到 ${String(to)}`);
      if (hasText(before)) conditionParts.push(`在 ${String(before)} 之前`);
      if (hasText(after)) conditionParts.push(`在 ${String(after)} 之后`);
      if (action !== '') conditionParts.push(`行为 ${action}`);
      if (kind !== '') conditionParts.push(`类型 ${kind}`);
      const conditionText = conditionParts.join('；');
      const hasCriteria = hasText(from) || hasText(to) || hasText(before) || hasText(after)
        || action !== '' || kind !== '' || order !== ''
        || Number.isInteger(args.limit) || Number.isInteger(args.offset);
      const emptyValue = (reason, code) => {
        const receipt = memoryRecallReceiptOf(conditionText, [], true, reason);
        return {
          keyword,
          hits: [],
          empty: true,
          emptyReason: reason,
          code,
          truncated: false,
          content: receipt.content,
        };
      };
      let recalled;
      try {
        recalled = recallMemories({
          runtimeDir,
          query: keyword,
          dataDir,
          now: nowSeconds(),
          io,
          ...(hasText(from) ? { from } : {}),
          ...(hasText(to) ? { to } : {}),
          ...(hasText(before) ? { before } : {}),
          ...(hasText(after) ? { after } : {}),
          ...(action === '' ? {} : { action }),
          ...(kind === '' ? {} : { kind }),
          ...(order === '' ? {} : { order }),
          ...(Number.isInteger(args.limit) ? { limit: args.limit } : {}),
          ...(Number.isInteger(args.offset) ? { offset: args.offset } : {}),
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return emptyValue(`记忆检索失败：${message}`, 'retrieval-error');
      }
      const rawHits = Array.isArray(recalled?.hits) ? recalled.hits : [];
      const hits = rawHits.map((hit, index) => {
        const id = typeof hit?.memoryId === 'string' && hit.memoryId !== ''
          ? hit.memoryId
          : (typeof hit?.id === 'string' && hit.id !== '' ? hit.id : `hit-${String(index + 1)}`);
        const text = typeof hit?.text === 'string' ? hit.text : (typeof hit?.event === 'string' ? hit.event : '');
        return {
          id,
          text,
          meta: {
            rank: Number.isInteger(hit?.rank) ? hit.rank : index + 1,
            score: typeof hit?.score === 'number' && Number.isFinite(hit.score) ? hit.score : 0,
            level: typeof hit?.level === 'string' ? hit.level : '',
            matched: Array.isArray(hit?.matched) ? hit.matched.filter((item) => typeof item === 'string') : [],
            at: typeof hit?.at === 'number' && Number.isFinite(hit.at) ? hit.at : null,
            atText: typeof hit?.atText === 'string' ? hit.atText : null,
            atIso: typeof hit?.atIso === 'string' ? hit.atIso : null,
            agoSeconds: typeof hit?.agoSeconds === 'number' && Number.isFinite(hit.agoSeconds) ? hit.agoSeconds : null,
            kind: typeof hit?.kind === 'string' ? hit.kind : null,
            action: typeof hit?.action === 'string' ? hit.action : null,
            source: typeof hit?.source === 'string' ? hit.source : null,
            about: typeof hit?.about === 'string' ? hit.about : null,
          },
        };
      });
      const empty = hits.length === 0;
      const trailReason = recalled?.trail?.emptyReason;
      const emptyReason = empty
        ? (typeof trailReason === 'string' && trailReason !== '' ? trailReason : '没有相关内容（检索没有命中）')
        : null;
      let code = null;
      if (empty) {
        if (keyword === '' && !hasCriteria) code = 'query-empty';
        else if ((recalled?.trail?.candidates ?? 0) === 0) code = 'library-empty';
        else code = 'no-hits';
      }
      const receipt = memoryRecallReceiptOf(conditionText, hits, empty, emptyReason);
      return {
        keyword,
        hits,
        empty,
        emptyReason,
        code,
        truncated: receipt.truncated,
        content: receipt.content,
      };
    },
  };

  const cognitionRead = {
    name: TOOL_COGNITION_READ,
    description: '查认知层：你怎么看自己（self）、你怎么看他（about-him）、你贴的便签（notes）。只读；省略 part 就是全部。',
    parameters: COGNITION_READ_PARAMETERS,
    output: { schema: COGNITION_READ_OUTPUT, render: (_args, value) => textContent(value) },
    async execute(rawArgs) {
      const args = isRecord(rawArgs) ? rawArgs : {};
      const parts = cognitionPartList(args.part);
      if (parts !== null && isRecord(parts) && typeof parts.error === 'string') {
        const reason = parts.error;
        const value = {
          part: '非法',
          view: {},
          empty: true,
          emptyReason: reason,
          content: JSON.stringify({ part: '非法', error: reason }, null, 2),
        };
        return value;
      }
      const partList = parts;
      const label = partList === null ? '全部' : partList.join('／');
      try {
        const paths = xinyunPaths(runtimeDir);
        const cognitionFile = safeReadJson(paths.cognitionPath, io, '认知层');
        const sideRead = safeReadJson(paths.cognitionSidePath, io, '便签');
        const self = slotJoinedText(cognitionFile.value, 'self');
        const aboutHim = slotJoinedText(cognitionFile.value, 'user');
        const world = slotJoinedText(cognitionFile.value, 'world');
        const relation = slotJoinedText(cognitionFile.value, 'relation');
        const selfPreference = slotJoinedText(cognitionFile.value, 'self_preference');
        const selfHabit = slotJoinedText(cognitionFile.value, 'self_habit');
        const userPreference = slotJoinedText(cognitionFile.value, 'user_preference');
        const userHabit = slotJoinedText(cognitionFile.value, 'user_habit');
        const appearance = slotJoinedText(cognitionFile.value, 'appearance');
        let notes = normalizeNotes(sideRead.value);
        let sideError = sideRead.error;
        if (sideRead.value !== null && !isRecord(sideRead.value)) {
          sideError = '便签文件形状不对（应为 {version, notes:[…]}）';
          notes = [];
        }
        const worldNudge = worldNudgeOf(notes.length);
        const full = {
          self,
          aboutHim,
          world,
          relation,
          selfPreference,
          selfHabit,
          userPreference,
          userHabit,
          appearance,
          notes,
          ...(worldNudge === null ? {} : { worldNudge }),
        };
        const partField = {
          self: 'self',
          'about-him': 'aboutHim',
          world: 'world',
          relation: 'relation',
          'self-preference': 'selfPreference',
          'self-habit': 'selfHabit',
          'user-preference': 'userPreference',
          'user-habit': 'userHabit',
          appearance: 'appearance',
        };
        let view;
        if (partList === null) {
          view = full;
        } else {
          view = {};
          for (const part of partList) {
            if (part === 'notes') {
              view.notes = full.notes;
              if (worldNudge !== null) view.worldNudge = worldNudge;
            } else if (Object.prototype.hasOwnProperty.call(partField, part)) {
              view[partField[part]] = full[partField[part]];
            }
          }
        }
        const viewNotes = Array.isArray(view.notes) ? view.notes : [];
        const hasAnyText = Object.entries(view).some(([key, value]) => (
          key !== 'notes' && key !== 'worldNudge' && typeof value === 'string' && value !== ''
        ));
        const empty = !hasAnyText && viewNotes.length === 0;
        let emptyReason = null;
        if (empty) {
          const readErrors = [cognitionFile.error, sideError].filter((item) => typeof item === 'string' && item !== '');
          emptyReason = readErrors.length > 0
            ? `${readErrors.join('；')}（part=${label}）⇒ 如实空，不编一句`
            : `认知层没有可读内容（part=${label}）⇒ 如实空，不编一句`;
        }
        const content = JSON.stringify({ part: label, ...view }, null, 2);
        return { part: label, view, empty, emptyReason, content };
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        const emptyReason = `读取认知层失败：${reason} ⇒ 如实空，不编一句`;
        return {
          part: label,
          view: {},
          empty: true,
          emptyReason,
          content: JSON.stringify({ part: label, error: emptyReason }, null, 2),
        };
      }
    },
  };

  const diaryRead = {
    name: TOOL_DIARY_READ,
    description: '查日记：你自己写下的过去（一条条带日期）。可按日期区间（from／to）和关键词（keyword）查。只读；没找到就说没找到。',
    parameters: DIARY_READ_PARAMETERS,
    output: { schema: DIARY_READ_OUTPUT, render: (_args, value) => textContent(value) },
    async execute(rawArgs) {
      const args = isRecord(rawArgs) ? rawArgs : {};
      const from = textOf(args.from);
      const to = textOf(args.to);
      const keyword = textOf(args.keyword);
      const queryLabel = [
        from === '' ? '' : `from=${from}`,
        to === '' ? '' : `to=${to}`,
        keyword === '' ? '' : `keyword=${keyword}`,
      ].filter((item) => item !== '').join(' ');
      let outcome;
      try {
        outcome = queryDiary(runtimeDir, { from, to, keyword });
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        const reason = `读取日记失败：${detail} ⇒ 如实空，不编内容`;
        return {
          entries: [],
          hits: [],
          empty: true,
          emptyReason: reason,
          code: 'retrieval-error',
          truncated: false,
          content: `没找到。没有相关内容（查过：${queryLabel === '' ? '（未给条件）' : queryLabel}；原因：${reason}）`,
        };
      }
      const entries = Array.isArray(outcome?.entries) ? outcome.entries : [];
      const hits = Array.isArray(outcome?.hits) ? outcome.hits : [];
      const empty = outcome?.empty === true;
      const emptyReason = empty ? (outcome?.emptyReason ?? '没有命中') : null;
      const code = outcome?.code ?? null;
      const receipt = receiptOfBounded('日记', queryLabel === '' ? keyword : queryLabel, hits, empty, emptyReason);
      const content = empty ? `没找到。${receipt.content}` : receipt.content;
      return {
        entries,
        hits,
        empty,
        emptyReason,
        code,
        truncated: receipt.truncated,
        content,
      };
    },
  };

  const lexiconQuery = {
    name: TOOL_LEXICON_QUERY,
    description: '查说法：一个说法在你这里是什么意思、分量多重（只有你们俩懂的私人约定也能按关系查）。查不到就是没有，不替你编。',
    parameters: LEXICON_QUERY_PARAMETERS,
    output: { schema: LEXICON_QUERY_OUTPUT, render: (_args, value) => textContent(value) },
    async execute(rawArgs) {
      const args = isRecord(rawArgs) ? rawArgs : {};
      const 说法 = typeof args.说法 === 'string' ? args.说法 : '';
      const audience = optionalAudience(args.audience);
      let result;
      try {
        result = queryArchiveLexicon({
          runtimeDir,
          dataDir,
          说法,
          ...(audience === undefined ? {} : { audience }),
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          ok: false,
          说法,
          hits: [],
          empty: true,
          emptyReason: `查不了说法：${message}`,
          content: `查不了说法：${message}`,
        };
      }
      if (result?.empty === true) {
        const cleaned = sanitizeLexiconMiss(result.emptyReason);
        const reason = cleaned === '' ? '没有记录' : cleaned;
        return {
          ok: true,
          说法: typeof result.说法 === 'string' ? result.说法 : 说法,
          hits: [],
          empty: true,
          emptyReason: reason,
          content: `查不到「${说法 === '' ? '空说法' : 说法}」：${reason}。`,
        };
      }
      const hits = (Array.isArray(result?.hits) ? result.hits : []).map((hit) => ({
        id: typeof hit?.id === 'string' ? hit.id : '',
        kind: typeof hit?.kind === 'string' ? hit.kind : '',
        read: typeof hit?.read === 'string' ? hit.read : '',
        strength: typeof hit?.strength === 'string' ? hit.strength : '',
        form: typeof hit?.form === 'string' ? hit.form : '',
        hitBy: typeof hit?.hitBy === 'string' ? hit.hitBy : '',
        validUntil: typeof hit?.validUntil === 'number' && Number.isFinite(hit.validUntil) ? hit.validUntil : null,
        validity: typeof hit?.validity === 'string' ? hit.validity : 'none',
        ...(typeof hit?.privateWith === 'string' && hit.privateWith !== '' ? { privateWith: hit.privateWith } : {}),
      }));
      const first = hits[0];
      if (first === undefined) {
        return {
          ok: false,
          说法: typeof result?.说法 === 'string' ? result.说法 : 说法,
          hits: [],
          empty: true,
          emptyReason: '查说法没有返回条目',
          content: `查不了说法：没有返回条目`,
        };
      }
      const privateNote = typeof first.privateWith === 'string'
        ? `（私人约定，只对「${first.privateWith}」成立）`
        : '';
      return {
        ok: true,
        说法: typeof result?.说法 === 'string' ? result.说法 : 说法,
        hits,
        empty: false,
        emptyReason: null,
        content: `「${first.form || 说法}」你认得：${first.kind}，${strengthLabel(first.strength)}，读法是「${first.read}」${privateNote}。`,
      };
    },
  };

  const lexiconRemember = {
    name: TOOL_LEXICON_REMEMBER,
    description: '记说法：把一种说法的意思（读法）和分量记下来；同一个说法再记一次会换成新的，不并存。类别只认八类；私人约定要说清只对谁成立。',
    parameters: LEXICON_REMEMBER_PARAMETERS,
    output: { schema: LEXICON_REMEMBER_OUTPUT, render: (_args, value) => textContent(value) },
    async execute(rawArgs) {
      const args = isRecord(rawArgs) ? rawArgs : {};
      const 说法 = typeof args.说法 === 'string' ? args.说法.trim() : '';
      const label = 说法 === '' ? '（空说法）' : 说法;
      const input = {};
      for (const key of ['说法', '读法', '强弱', '类别', 'audience']) {
        if (typeof args[key] === 'string') input[key] = args[key];
      }
      let result;
      try {
        result = rememberArchiveLexicon({ runtimeDir, dataDir, now: nowSeconds(), ...input });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          ok: false,
          说法,
          id: null,
          overwritten: false,
          reason: 'store-error',
          content: `没记下「${label}」：${message}`,
        };
      }
      if (result?.ok !== true) {
        const reason = typeof result?.reason === 'string' && result.reason !== '' ? result.reason : 'rejected';
        const human = humanLexiconReject(result, args);
        return {
          ok: false,
          说法,
          id: null,
          overwritten: false,
          reason,
          content: `没记下「${label}」：${human}。`,
        };
      }
      const after = isRecord(result.after) ? result.after : {};
      const trigger = Array.isArray(after.triggers) && isRecord(after.triggers[0]) ? after.triggers[0] : {};
      const form = typeof trigger.form === 'string' && trigger.form !== '' ? trigger.form : label;
      const strength = typeof trigger.strength === 'string' ? trigger.strength : args.强弱;
      const privateNote = after.kind === '私人约定' && typeof after.privateWith === 'string' && after.privateWith !== ''
        ? `（私人约定，只对「${after.privateWith}」成立）`
        : '';
      const verb = result.overwritten === true ? '改好了' : '记下了';
      let actionTrace = null;
      let actionTraceGap = null;
      try {
        actionTrace = recordActionMemory({ runtimeDir, archiveId, action: 'lexicon', at: nowSeconds() });
      } catch (error) {
        actionTraceGap = `动作留痕失败（说法已写）：${error instanceof Error ? error.message : String(error)}`;
      }
      return {
        ok: true,
        说法: form,
        id: typeof result.id === 'string' ? result.id : null,
        overwritten: result.overwritten === true,
        reason: null,
        content: `${verb}「${form}」：${typeof after.kind === 'string' ? after.kind : ''}，${strengthLabel(strength)}，读法是「${typeof after.read === 'string' ? after.read : ''}」${privateNote}。`,
        ...(actionTrace === null ? {} : { actionTrace }),
        ...(actionTraceGap === null ? {} : { actionTraceGap }),
      };
    },
  };

  const requestSleepTool = {
    name: TOOL_REQUEST_SLEEP,
    description: '请求入睡：真的很困、想睡下时用，把自己切到睡着状态。可带一句很短的 reason（不给也行）；已经睡着了再请求不会重复记录。',
    parameters: REQUEST_SLEEP_PARAMETERS,
    output: { schema: REQUEST_SLEEP_OUTPUT, render: (_args, value) => textContent(value) },
    async execute(rawArgs) {
      const args = isRecord(rawArgs) ? rawArgs : {};
      const failure = (code, reason, requestReason = null) => {
        const message = sanitizeIdleText(String(reason ?? '请求入睡失败'), 240) || '请求入睡失败';
        return {
          ok: false,
          tool: TOOL_REQUEST_SLEEP,
          status: 'error',
          reason: message,
          code: typeof code === 'string' && code !== '' ? code : 'REQUEST_SLEEP_FAILED',
          requestReason,
          phase: null,
          sleeping: false,
          duplicate: false,
          duplicateReason: null,
          changed: false,
          written: false,
          requestedBy: 'character',
          content: `没能入睡：${message}`,
        };
      };

      let requestReason = null;
      if (args.reason !== undefined && args.reason !== null) {
        if (typeof args.reason !== 'string') {
          return failure('INVALID_REASON', 'reason 必须是短文本（字符串）');
        }
        if (args.reason.trim() === '') {
          return failure('INVALID_REASON', 'reason 给出时不能是空的');
        }
        const cleaned = sanitizeIdleText(args.reason, REQUEST_SLEEP_REASON_MAX_CHARS);
        if (cleaned === '') {
          return failure('INVALID_REASON', 'reason 给出时不能是空的');
        }
        requestReason = cleaned;
      }

      if (getBoundState === null) {
        return failure('STATE_UNBOUND', '当前没有绑定的角色状态');
      }
      let state;
      try {
        state = getBoundState();
      } catch {
        state = null;
      }
      if (!isRecord(state)) {
        return failure('STATE_UNBOUND', '当前没有绑定的角色状态');
      }
      if (state.released === true || state.aborted === true) {
        return failure('STATE_UNBOUND', '当前会话绑定已释放');
      }
      if (state.archiveId !== archiveId) {
        return failure('STATE_UNBOUND', '当前绑定状态不属于这份档案');
      }
      if (!isRecord(state.binding)) {
        return failure('STATE_UNBOUND', '当前状态没有档案绑定');
      }
      const boundRuntimeDir = typeof state.runtimeDir === 'string' ? state.runtimeDir.trim() : '';
      if (boundRuntimeDir === '') {
        return failure('RUNTIME_DIR_MISSING', '当前绑定状态缺少 runtimeDir');
      }
      let activeBinding;
      try {
        activeBinding = readBinding(store, archiveId, io);
      } catch {
        activeBinding = null;
      }
      if (activeBinding === null || sessionId === '' || activeBinding.activeSessionId !== sessionId) {
        return failure('STATE_UNBOUND', '档案当前没有匹配的活跃绑定');
      }

      let slept;
      try {
        slept = requestSleep({
          runtimeDir: boundRuntimeDir,
          at: nowSeconds(),
          ...(requestReason === null ? {} : { reason: requestReason }),
          io,
        });
      } catch (error) {
        const code = typeof error?.code === 'string' && error.code !== '' ? error.code : 'REQUEST_SLEEP_FAILED';
        const raw = error instanceof Error ? error.message : String(error);
        const message = sanitizeIdleText(String(raw).replaceAll(boundRuntimeDir, '（内部路径）'), 240) || '请求入睡失败';
        return failure(code, message, requestReason);
      }
      const duplicate = slept?.duplicate === true;
      const status = duplicate ? 'already-asleep' : 'asleep';
      const content = duplicate
        ? `已经睡着了${requestReason === null ? '' : `（${requestReason}）`}，这次请求不再重复记录。`
        : `睡着了${requestReason === null ? '' : `（${requestReason}）`}。`;
      return {
        ok: true,
        tool: TOOL_REQUEST_SLEEP,
        status,
        reason: null,
        code: null,
        requestReason,
        phase: typeof slept?.phase === 'string' ? slept.phase : null,
        sleeping: slept?.sleeping === true,
        duplicate,
        duplicateReason: typeof slept?.duplicateReason === 'string' ? slept.duplicateReason : null,
        changed: slept?.changed === true,
        written: slept?.written === true,
        requestedBy: 'character',
        content,
      };
    },
  };

  return [editCognition, memoryRecall, cognitionRead, diaryRead, lexiconQuery, lexiconRemember, requestSleepTool];
}

export default {
  TOOL_EDIT_COGNITION,
  TOOL_MEMORY_RECALL,
  TOOL_COGNITION_READ,
  TOOL_DIARY_READ,
  TOOL_LEXICON_QUERY,
  TOOL_LEXICON_REMEMBER,
  TOOL_REQUEST_SLEEP,
  REQUEST_SLEEP_REASON_MAX_CHARS,
  ROLE_TOOL_NAMES,
  ROLE_RECEIPT_BUDGET_CHARS,
  ROLE_TOOL_GAPS,
  createRoleToolDefinitions,
};
