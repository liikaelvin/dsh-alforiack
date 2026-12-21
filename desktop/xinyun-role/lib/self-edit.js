/**
 * lib/self-edit.js —— 权限封存层：角色自改（edit_cognition）纯权限执行器
 *
 * ## 口径（所有者 2026-12-04 / 2026-12-05 / 2026-12-09；本轮用户澄清 2026-12-15）
 * - 「模型能改变的是自己的主观认知，自己的日记，便签。改不了记忆。」
 * - 「工具要做成直通车……模型先读后写（必须先读！）」
 * - 封存不是冻结，是**权限封存**：档案建立时封存的是权限表，不是把值冻死。
 * - 权限表逐字对齐原软件 `app/src/core/tools/model-tools.ts`
 *   （EDIT_COGNITION_TYPES / ALLOWED_ACTIONS / writeName）：
 *     note       : list / write / edit / delete / pin
 *     diary      : write
 *     self / user / relation / self_preference / self_habit / user_preference / user_habit / appearance :
 *                  list / write / edit / delete
 *     name       : write / delete（写 self 槽 `name:<新名>`，一格只留一个名字；delete 清空回落建档名）
 *     user_name  : write / delete（用户名字认知：写 user 槽 `cog-user-name`，text `他的名字：<名字>`，
 *                  一格只留一个；delete 删除该条；不改档案字段）
 * - **不在表里的一律拒**：`memory` 没有路径；`objective` 客观档不可写（COG-REFUSE-OBJECTIVE-WRITE）；
 *   `identity` 稳定身份字段（生理性别/种族/创生日期/年龄/生理外貌）不可改；
 *   `belief` 慢改须 `basisVersion` 严格递增（COG-REFUSE-BELIEF-SLOW-CHANGE）。
 * - **先读后写**：edit / delete / pin 必须先在目标槽位/便签里读到该 id；读不到 ⇒ 拒，不猜 id。
 * - **纯函数**：不读盘、不写盘、不取时钟；`at`、`cognition`（cognition-store/v1 文档）、
 *   `side`（cognition-side/v3 便签文档）由调用方注入；入参一个字节不改，返回新文档。
 *
 * ## 存储与缺口（如实登记，不伪造第二份源）
 * - 便签：当前插件提示词侧已读 `app/runtime/cognition-side.json`（cognition-side/v3 notes[]），
 *   本层按原软件同一文件形状/上限（20 张、单条 ≤200 字、不过期、不进记忆）实现。
 * - 日记：权限表只允许 `write`（无 edit/delete/pin ⇒ 过去的日记不可改删）；本层校验非空与注入的 `at`，
 *   返回 `changed.diary = true` 由 `lib/self-edit-store.js` 调用 `lib/diary-store.js` 追加写入
 *   档案内 `<runtimeDir>/diary/<YYYY-MM-DD>.md`（复用原软件 compiled `diary-port`，只追加）。
 * - DSH 工具接线：`lib/role-tools.js` 的四件固定工具之一 `edit_cognition` 调用本层 +
 *   `lib/self-edit-store.js` 落盘（`lib/loop-bridge.js` 按 agent 作用域注册）；本件仍是纯权限层。
 */

export const SELF_EDIT_TOOL = 'edit_cognition';

/** 可改类型（与 model-tools.ts:EDIT_COGNITION_TYPES 同序同名）。memory/objective/identity 不在其中。 */
export const EDIT_COGNITION_TYPES = Object.freeze([
  'note', 'diary', 'self', 'user', 'relation',
  'self_preference', 'self_habit', 'user_preference', 'user_habit',
  'appearance', 'name', 'user_name', 'user_gender', 'user_birth_month',
]);

/** 每种类型允许的动作（与 model-tools.ts:ALLOWED_ACTIONS 逐项一致）。 */
export const ALLOWED_ACTIONS = Object.freeze({
  note: Object.freeze(['list', 'write', 'edit', 'delete', 'pin']),
  diary: Object.freeze(['write']),
  self: Object.freeze(['list', 'write', 'edit', 'delete']),
  user: Object.freeze(['list', 'write', 'edit', 'delete']),
  relation: Object.freeze(['list', 'write', 'edit', 'delete']),
  self_preference: Object.freeze(['list', 'write', 'edit', 'delete']),
  self_habit: Object.freeze(['list', 'write', 'edit', 'delete']),
  user_preference: Object.freeze(['list', 'write', 'edit', 'delete']),
  user_habit: Object.freeze(['list', 'write', 'edit', 'delete']),
  appearance: Object.freeze(['list', 'write', 'edit', 'delete']),
  name: Object.freeze(['write', 'delete']),
  user_name: Object.freeze(['write', 'delete']),
  user_gender: Object.freeze(['write', 'delete']),
  user_birth_month: Object.freeze(['write', 'delete']),
});

/** 可改的认知槽位（不含 world；world 不在表里）。 */
export const COGNITION_EDIT_SLOTS = Object.freeze([
  'self', 'user', 'relation',
  'self_preference', 'self_habit', 'user_preference', 'user_habit',
  'appearance',
]);

/** 角色自改的名字在 `self` 槽里的 id 前缀（提示词取名逻辑认这个前缀）。 */
export const NAME_COGNITION_PREFIX = 'name:';

/** 用户名字认知的确定性 id（角色通过 type=user_name 维护，查看页/提示词读当前有效值）。 */
export const USER_NAME_SELF_COGNITION_ID = 'cog-user-name';
export const USER_GENDER_SELF_COGNITION_ID = 'cog-user-gender';
export const USER_BIRTH_MONTH_SELF_COGNITION_ID = 'cog-user-birth-month';

/** 从模型给的 text 里规整出单个名字（去掉「他的名字：/名字：/他叫」等前缀；不把整句当名字）。 */
function normalizeUserNameText(raw) {
  const text = textOf(raw);
  if (text === '') return '';
  if (/[，,。；;\n\r]/u.test(text) && !/^(?:(?:他的名字|名字|用户名)\s*[：:]|他叫)/u.test(text)) return '';
  let name = text;
  const prefix = /^(?:他的名字|名字|用户名)\s*[：:]\s*/u.exec(name);
  if (prefix !== null) name = name.slice(prefix[0].length);
  else if (/^他叫\s*/u.test(name)) name = name.replace(/^他叫\s*/u, '');
  else if (/^(?:他的名字|名字|用户名|他叫)\s*[：:]?$/u.test(name)) return '';
  name = name.split(/[，,。；;\n\r]/u)[0] ?? '';
  name = name.split(/[（(]/u)[0] ?? '';
  name = name.trim().replace(/^[「『"“'']+|[」』"”'']+$/gu, '').trim();
  if (name === '' || [...name].length > 40) return '';
  return name;
}

export const NOTE_MAX = 20;
export const NOTE_MAX_CHARS = 200;
export const COGNITION_SIDE_SCHEMA = 'cognition-side/v3';

/** 明确拒绝的类型（点名原因，不归入普通“未知类型”）。 */
export const REFUSED_SELF_EDIT_TYPES = Object.freeze({
  memory: '记忆不在可改范围：角色没有写记忆的类型/工具（记忆由记忆层与回合提交管）',
  objective: 'objective 客观档不可写：初始值由档案给出、只读（COG-REFUSE-OBJECTIVE-WRITE）',
  identity: 'identity 稳定身份字段不可改：生理性别/种族/创生日期/年龄/生理外貌不在可改范围',
});

/** 已登记缺口（日记链已接入，当前无剩余缺口；保留导出供对账）。 */
export const SELF_EDIT_GAPS = Object.freeze([]);

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const textOf = (value) => (typeof value === 'string' ? value.trim() : '');
const rowIdOf = (row) => (isRecord(row) && typeof row.id === 'string' ? row.id : '');
const rowTextOf = (row) => (isRecord(row) && typeof row.text === 'string' ? row.text.trim() : '');

/** 权限表查询（供测试/接线/文档对账）。 */
export function allowedActionsOf(type) {
  return Object.prototype.hasOwnProperty.call(ALLOWED_ACTIONS, type) ? ALLOWED_ACTIONS[type] : [];
}

export function isSelfEditAllowed(type, action) {
  return allowedActionsOf(type).includes(action);
}

function cloneCognitionDoc(raw) {
  if (raw === null || raw === undefined) return { schema: 'cognition-store/v1', slots: {} };
  if (!isRecord(raw)) return null;
  if (raw.slots !== undefined && !isRecord(raw.slots)) return null;
  const next = structuredClone(raw);
  if (typeof next.schema !== 'string' || next.schema === '') next.schema = 'cognition-store/v1';
  if (!isRecord(next.slots)) next.slots = {};
  return next;
}

function cloneSideDoc(raw) {
  if (raw === null || raw === undefined) return { version: COGNITION_SIDE_SCHEMA, notes: [] };
  if (!isRecord(raw) || !Array.isArray(raw.notes)) return null;
  const next = structuredClone(raw);
  if (typeof next.version !== 'string' || next.version === '') next.version = COGNITION_SIDE_SCHEMA;
  return next;
}

function slotRowsOf(doc, slot) {
  return Array.isArray(doc.slots[slot]) ? doc.slots[slot] : [];
}

function noteViewOf(note) {
  return {
    id: rowIdOf(note),
    text: rowTextOf(note),
    about: isRecord(note) && typeof note.about === 'string' ? note.about : '',
    pinned: isRecord(note) && note.pinned === true,
  };
}

/** 信念档慢改证据：basisVersion 存在且严格大于既有值（spec-cognition §4）。 */
function beliefGateOf(row, args) {
  const next = args.basisVersion;
  if (typeof next !== 'number' || !Number.isFinite(next)) {
    return '信念档必须带 basisVersion（慢改证据）；缺证据的写入不受理（COG-REFUSE-BELIEF-SLOW-CHANGE）';
  }
  if (typeof row.basisVersion === 'number' && Number.isFinite(row.basisVersion) && !(next > row.basisVersion)) {
    return `信念档 basisVersion 必须严格递增：已有 ${String(row.basisVersion)}，本次 ${String(next)}（COG-REFUSE-BELIEF-SLOW-CHANGE）`;
  }
  return null;
}

/**
 * 执行一次角色自改（纯函数）。入参：
 *   call  : { tool: 'edit_cognition', args: { type, action, id?, text?, about?, pinned?, basisVersion? } }
 *   state : { at, cognition?, side? }（盘上文档的只读快照；不会被改动）
 * 返回：
 *   { ok, tool, reason, result, changed: { cognition, side }, cognition, side }
 * 任一步不过 ⇒ ok:false + reason，文档原样（不改）。
 */
export function applySelfEdit(call, state = {}) {
  const tool = typeof call?.tool === 'string' && call.tool !== '' ? call.tool : SELF_EDIT_TOOL;
  const args = isRecord(call?.args) ? call.args : {};
  const base = {
    ok: false,
    tool,
    reason: null,
    result: null,
    changed: { cognition: false, side: false, diary: false },
    cognition: isRecord(state.cognition) ? structuredClone(state.cognition) : (state.cognition ?? null),
    side: isRecord(state.side) ? structuredClone(state.side) : (state.side ?? null),
  };
  const refuse = (reason) => ({ ...base, reason });
  const succeed = (result, next = {}) => ({
    ...base,
    ...next,
    ok: true,
    reason: null,
    result,
  });

  if (tool !== SELF_EDIT_TOOL) {
    return refuse(`不认识这个工具「${tool}」（角色自改只有一个 edit_cognition；记忆不在其中）`);
  }

  const type = textOf(args.type);
  const action = textOf(args.action);

  if (Object.prototype.hasOwnProperty.call(REFUSED_SELF_EDIT_TYPES, type)) {
    return refuse(`type「${type}」不在可改范围：${REFUSED_SELF_EDIT_TYPES[type]}（只收 ${EDIT_COGNITION_TYPES.join('／')}）`);
  }
  if (!EDIT_COGNITION_TYPES.includes(type)) {
    return refuse(`type「${type}」不在可改范围（只收 ${EDIT_COGNITION_TYPES.join('／')}；记忆/客观/身份稳定字段不在其中）`);
  }
  const allowed = ALLOWED_ACTIONS[type];
  if (!allowed.includes(action)) {
    return refuse(`type=${type} 不允许 action=${action}（允许 ${allowed.join('／')}）`);
  }

  // ── name：结构化的一格（self 槽 id=name:<新名>，一格只留一个名字） ─────────────
  if (type === 'name') {
    const doc = cloneCognitionDoc(state.cognition);
    if (doc === null) return refuse('认知层文件损坏：cognition.json 不是合法文档，拒绝操作');
    const rows = slotRowsOf(doc, 'self');
    const kept = rows.filter((row) => !rowIdOf(row).startsWith(NAME_COGNITION_PREFIX));
    if (action === 'delete') {
      const changed = kept.length !== rows.length;
      if (changed) doc.slots.self = kept;
      return succeed(
        { type: 'name', action: 'delete', cleared: changed },
        { changed: { cognition: changed, side: false }, cognition: doc },
      );
    }
    const name = textOf(args.text).replace(/^我叫/u, '').trim();
    if (name === '') return refuse('type=name action=write 缺 text（新名字）');
    doc.slots.self = [...kept, {
      id: `${NAME_COGNITION_PREFIX}${name}`,
      text: `我叫${name}`,
      mutability: 'stance',
      basis: [],
    }];
    return succeed(
      { type: 'name', action: 'write', name },
      { changed: { cognition: true, side: false }, cognition: doc },
    );
  }

  // ── user_name：用户名字认知（user 槽确定性 id=cog-user-name，一格只留一个） ──────
  if (type === 'user_name') {
    const doc = cloneCognitionDoc(state.cognition);
    if (doc === null) return refuse('认知层文件损坏：cognition.json 不是合法文档，拒绝操作');
    const rows = slotRowsOf(doc, 'user');
    const kept = rows.filter((row) => rowIdOf(row) !== USER_NAME_SELF_COGNITION_ID);
    if (action === 'delete') {
      const changed = kept.length !== rows.length;
      if (!changed) return refuse('先读再写：user 里没有 id 为「cog-user-name」的条目（未读到的条目不能删）');
      doc.slots.user = kept;
      return succeed(
        { type: 'user_name', action: 'delete', cleared: true },
        { changed: { cognition: true, side: false }, cognition: doc },
      );
    }
    const name = normalizeUserNameText(args.text);
    if (name === '') return refuse('type=user_name action=write 缺 text（他的名字；只写一个名字，不把整句当名字）');
    doc.slots.user = [...kept, {
      id: USER_NAME_SELF_COGNITION_ID,
      text: `他的名字：${name}`,
      mutability: 'stance',
      basis: [],
    }];
    return succeed(
      { type: 'user_name', action: 'write', name },
      { changed: { cognition: true, side: false }, cognition: doc },
    );
  }

  // ── user_gender / user_birth_month：用户档案的可变事实（user 槽确定性 id；与 user_name 同口径） ──
  if (type === 'user_gender' || type === 'user_birth_month') {
    const doc = cloneCognitionDoc(state.cognition);
    if (doc === null) return refuse('认知层文件损坏：cognition.json 不是合法文档，拒绝操作');
    const rows = slotRowsOf(doc, 'user');
    const id = type === 'user_gender' ? USER_GENDER_SELF_COGNITION_ID : USER_BIRTH_MONTH_SELF_COGNITION_ID;
    const label = type === 'user_gender' ? '他的生理性别' : '他的生日月份';
    const kept = rows.filter((row) => rowIdOf(row) !== id);
    if (action === 'delete') {
      const changed = kept.length !== rows.length;
      if (!changed) return refuse(`先读再写：user 里没有 id 为「${id}」的条目（未读到的条目不能删）`);
      doc.slots.user = kept;
      return succeed(
        { type, action: 'delete', cleared: true },
        { changed: { cognition: true, side: false }, cognition: doc },
      );
    }
    const raw = textOf(args.text).replace(/^(?:他的|她的|ta的|TA的)?(?:生理性别|性别|生日月份|生日|出生年月)[：:]\s*/u, '').trim();
    if (raw === '') return refuse(`type=${type} action=write 缺 text（只写值本身，例如「男」「1998-05」）`);
    if ([...raw].length > 40) return refuse(`type=${type} action=write 的值太长（最多 40 字）`);
    doc.slots.user = [...kept, {
      id,
      text: `${label}：${raw}`,
      mutability: 'stance',
      basis: [],
    }];
    return succeed(
      { type, action: 'write', value: raw },
      { changed: { cognition: true, side: false }, cognition: doc },
    );
  }

  // ── diary：权限表只允许 write（只追加，过去的日记不可改删） ───────────────────
  if (type === 'diary') {
    const text = textOf(args.text);
    if (text === '') return refuse('type=diary action=write 缺 text（日记内容不能是空串）');
    const at = state.at;
    if (typeof at !== 'number' || !Number.isFinite(at)) return refuse('type=diary action=write 缺 at（写入时刻由调用方注入）');
    return succeed(
      { type: 'diary', action: 'write', at },
      { changed: { cognition: false, side: false, diary: true } },
    );
  }

  // ── note：便签（app/runtime/cognition-side.json，cognition-side/v3） ─────────
  if (type === 'note') {
    const side = cloneSideDoc(state.side);
    if (side === null) return refuse('便签文件损坏：cognition-side.json 缺 notes 数组，拒绝操作（不清空）');
    const notes = side.notes;

    if (action === 'list') {
      const rows = notes
        .filter(isRecord)
        .slice()
        .sort((a, b) => Number(b.pinned === true) - Number(a.pinned === true))
        .map(noteViewOf);
      return succeed({ type: 'note', action: 'list', notes: rows }, { side });
    }

    const at = state.at;
    if (action === 'write') {
      if (typeof at !== 'number' || !Number.isFinite(at)) return refuse('type=note action=write 缺 at（写入时刻由调用方注入）');
      const text = textOf(args.text);
      if (text === '') return refuse('type=note action=write 缺 text');
      if ([...text].length > NOTE_MAX_CHARS) {
        return refuse(`便签正文 ${String([...text].length)} 字，超过上限 ${String(NOTE_MAX_CHARS)} 字`);
      }
      if (notes.length >= NOTE_MAX) {
        return refuse(`便签满了（已有 ${String(notes.length)} 张，上限 ${String(NOTE_MAX)}）：这张贴不进`);
      }
      let id = `note-${String(notes.length + 1)}-${String(at)}`;
      for (let bump = 1; notes.some((note) => rowIdOf(note) === id) && bump <= NOTE_MAX; bump += 1) {
        id = `note-${String(notes.length + 1 + bump)}-${String(at)}`;
      }
      const about = textOf(args.about);
      const pinned = args.pinned === true;
      notes.push({ id, at, text, about, pinned });
      return succeed(
        { type: 'note', action: 'write', id },
        { changed: { cognition: false, side: true }, side },
      );
    }

    const id = textOf(args.id);
    if (id === '') return refuse(`type=note action=${action} 缺 id`);
    const index = notes.findIndex((note) => rowIdOf(note) === id);
    if (index < 0) return refuse(`先读再写：没有 id 为「${id}」的便签（改／删／置顶前必须先读到它）`);
    const note = notes[index];

    if (action === 'edit') {
      const patch = {};
      if (args.text !== undefined) {
        const text = textOf(args.text);
        if (text === '') return refuse('action=edit 正文不能为空（要清就删）');
        if ([...text].length > NOTE_MAX_CHARS) {
          return refuse(`便签正文 ${String([...text].length)} 字，超过上限 ${String(NOTE_MAX_CHARS)} 字`);
        }
        patch.text = text;
      }
      if (args.about !== undefined) patch.about = textOf(args.about);
      if (args.pinned !== undefined) patch.pinned = args.pinned === true;
      if (Object.keys(patch).length === 0) return refuse('action=edit 没有要改的字段');
      notes[index] = {
        id,
        at: isRecord(note) && Number.isFinite(note.at) ? note.at : (typeof at === 'number' && Number.isFinite(at) ? at : 0),
        text: patch.text ?? rowTextOf(note),
        about: patch.about ?? (isRecord(note) && typeof note.about === 'string' ? note.about : ''),
        pinned: patch.pinned ?? (isRecord(note) && note.pinned === true),
      };
      return succeed(
        { type: 'note', action: 'edit', id },
        { changed: { cognition: false, side: true }, side },
      );
    }
    if (action === 'delete') {
      notes.splice(index, 1);
      return succeed(
        { type: 'note', action: 'delete', id },
        { changed: { cognition: false, side: true }, side },
      );
    }
    notes[index] = { ...note, id, pinned: args.pinned === true };
    return succeed(
      { type: 'note', action: 'pin', id, pinned: args.pinned === true },
      { changed: { cognition: false, side: true }, side },
    );
  }

  // ── 认知槽位（self/user/relation/四类喜好习惯/appearance）：同一套先读后写 ──
  if (COGNITION_EDIT_SLOTS.includes(type)) {
    const doc = cloneCognitionDoc(state.cognition);
    if (doc === null) return refuse('认知层文件损坏：cognition.json 不是合法文档，拒绝操作');
    const rows = slotRowsOf(doc, type);

    if (action === 'list') {
      const out = rows.filter(isRecord).map((row) => ({ id: rowIdOf(row), text: rowTextOf(row) }));
      return succeed({ type, action: 'list', rows: out }, { cognition: doc });
    }

    if (action === 'write') {
      const at = state.at;
      if (typeof at !== 'number' || !Number.isFinite(at)) return refuse(`type=${type} action=write 缺 at（写入时刻由调用方注入）`);
      const text = textOf(args.text);
      if (text === '') return refuse(`type=${type} action=write 缺 text`);
      let id = `cog-${String(at)}-${String(rows.length)}`;
      for (let bump = 1; rows.some((row) => rowIdOf(row) === id) && bump <= NOTE_MAX * 10; bump += 1) {
        id = `cog-${String(at)}-${String(rows.length)}-${String(bump)}`;
      }
      const entry = { id, text, mutability: 'stance', basis: [] };
      doc.slots[type] = [...rows, entry];
      return succeed(
        { type, action: 'write', id },
        { changed: { cognition: true, side: false }, cognition: doc },
      );
    }

    const id = textOf(args.id);
    if (id === '') return refuse(`type=${type} action=${action} 缺 id`);
    const index = rows.findIndex((row) => rowIdOf(row) === id);
    if (index < 0) return refuse(`先读再写：${type} 里没有 id 为「${id}」的条目`);
    const row = rows[index];
    if (isRecord(row) && row.mutability === 'objective') {
      return refuse(`objective 客观档不可写（COG-REFUSE-OBJECTIVE-WRITE）：${type}/${id}`);
    }

    if (action === 'edit') {
      const text = textOf(args.text);
      if (text === '') return refuse(`type=${type} action=edit 缺 text`);
      const nextRow = { ...row, id, text };
      if (isRecord(row) && row.mutability === 'belief') {
        const blocked = beliefGateOf(row, args);
        if (blocked !== null) return refuse(blocked);
        nextRow.basisVersion = args.basisVersion;
      }
      const nextRows = [...rows];
      nextRows[index] = nextRow;
      doc.slots[type] = nextRows;
      return succeed(
        { type, action: 'edit', id },
        { changed: { cognition: true, side: false }, cognition: doc },
      );
    }

    doc.slots[type] = rows.filter((_, i) => i !== index);
    return succeed(
      { type, action: 'delete', id },
      { changed: { cognition: true, side: false }, cognition: doc },
    );
  }

  // 表内类型都已分流（理论上到不了这里）：保守拒绝，不猜。
  return refuse(`type=${type} 暂无可执行分支`);
}

export default {
  SELF_EDIT_TOOL,
  EDIT_COGNITION_TYPES,
  ALLOWED_ACTIONS,
  COGNITION_EDIT_SLOTS,
  NAME_COGNITION_PREFIX,
  USER_NAME_SELF_COGNITION_ID,
  USER_GENDER_SELF_COGNITION_ID,
  USER_BIRTH_MONTH_SELF_COGNITION_ID,
  NOTE_MAX,
  NOTE_MAX_CHARS,
  REFUSED_SELF_EDIT_TYPES,
  SELF_EDIT_GAPS,
  allowedActionsOf,
  isSelfEditAllowed,
  applySelfEdit,
};
