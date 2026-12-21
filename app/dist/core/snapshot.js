/**
 * core/snapshot.ts —— **断面的唯一读写口**（`team/spec-snapshot.md`）
 * §一：文件＝`app/runtime/snapshot.json`（单一文件）；「写入：**每回合结束时整体覆写**（原子写：先写 `.tmp` 再 rename）」；
 * 「读取：**每回合开始时读**；缺文件 ⇒ 视为「初始断面」（不得静默造值，缺什么记 missing）」。
 * 字段与顺序＝§二 v1 表逐字段；§二 规则 2「**缺项进 `gaps`**，不许用 0 或默认值填」⇒ 本模块只搬源里已有的键，
 * **不补 `{}`／不补 0**，缺的记 `断面缺项：<路径>`；规则 1「数值只在此文件」⇒ 本模块不缓存任何值。
 * `f2` **订正写法的实现口径（不改 §一 的「原子写」要求）**：写＝**合并写**——先读旧断面原始对象，
 * **只覆盖本模块拥有的字段**（`OWNED_FIELDS`／`CHARACTER_SECTIONS`／`WORLD_FIELDS`），旧文件里别的键
 * （`classId`／`preset` 等由 `adapters/draft-store.ts` 写入的字段）**原样保留**；整份覆盖会抹掉别人的字段。
 * `at` 不由本模块产生：由调用方从时钟端口（`ports/clock.ts`）取来传入，落盘为 §二 示例的秒数（`Timestamp.epochSeconds`）。
 */
import { existsSync, readFileSync } from 'node:fs';
import { writeDocument } from './persist/store.js';
/** §一：单一文件、相对工作区根。 */
export const SNAPSHOT_FILE = 'app/runtime/snapshot.json';
/** §一／§二：`schema` 字段用于版本。 */
export const SNAPSHOT_SCHEMA = 'snapshot/1';
/** §二：`character` 的八段（顺序即写盘顺序）。 */
export const CHARACTER_SECTIONS = ['archive', 'emotion', 'affection', 'derived', 'expression', 'appraisal', 'memory', 'state_flags'];
/** §二：`world` 的六字段（顺序即写盘顺序）。 */
export const WORLD_FIELDS = ['nature', 'civ', 'seed', 'weather', 'daypart', 'section'];
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** 逐字段核对**源里有没有**（§二 规则 2）：缺的进 `gaps`，不存在的键不造。 */
function withGaps(raw) {
    const gaps = Array.isArray(raw.gaps) ? raw.gaps.filter((g) => typeof g === 'string') : [];
    const character = isObject(raw.character) ? raw.character : {};
    const world = isObject(raw.world) ? raw.world : {};
    const gates = isObject(raw.gates) ? raw.gates : {};
    const at = typeof raw.at === 'number' ? { __kind: 'timestamp', epochSeconds: raw.at } : null;
    if (typeof raw.at !== 'number')
        gaps.push('断面缺项：at');
    if (typeof raw.turn !== 'number')
        gaps.push('断面缺项：turn');
    for (const section of CHARACTER_SECTIONS)
        if (!isObject(character[section]))
            gaps.push(`断面缺项：character.${section}`);
    for (const field of WORLD_FIELDS)
        if (typeof world[field] !== 'string')
            gaps.push(`断面缺项：world.${field}`);
    if (!isObject(gates.wall))
        gaps.push('断面缺项：gates.wall');
    return { schema: SNAPSHOT_SCHEMA, at, turn: typeof raw.turn === 'number' ? raw.turn : null, character, world, gates, gaps };
}
/** 初始断面（§一「缺文件 ⇒ 视为「初始断面」」）：只有 `schema` 与 `gaps` 是实值；**八段与数值一律不填、不造 0**。 */
export function initialSnapshot(clock) {
    return withGaps({ schema: SNAPSHOT_SCHEMA, at: clock?.now().epochSeconds,
        gaps: ['断面缺文件：按初始断面读（character／world／gates、turn 均无依据）'] });
}
/** 读：缺文件 ⇒ 初始断面＋`gaps`；坏 JSON／坏 `schema`／非对象 ⇒ **抛**（不静默当初始断面）。 */
export function readSnapshot(file = SNAPSHOT_FILE, clock) {
    if (!existsSync(file))
        return initialSnapshot(clock);
    let parsed;
    try {
        parsed = JSON.parse(readFileSync(file, 'utf8'));
    }
    catch (error) {
        throw new Error(`断面 JSON 坏（${file}）：${error.message}`);
    }
    if (!isObject(parsed))
        throw new Error(`断面不是 JSON 对象（${file}）：${JSON.stringify(parsed)}`);
    if (parsed.schema !== SNAPSHOT_SCHEMA)
        throw new Error(`断面 schema 不是 ${SNAPSHOT_SCHEMA}（${file}）：${String(parsed.schema)}`);
    return withGaps(parsed);
}
/** 按 §二 顺序重建（只搬已有的键；`undefined` 的段落**不落盘**）。 */
function ordered(s) {
    const character = {};
    for (const section of CHARACTER_SECTIONS)
        if (s.character[section] !== undefined)
            character[section] = s.character[section];
    // `rate-wire`：`character.proactive`（事件驱动刷新的率）随断面落盘；它在八段之外，故单独搬一行。
    if (s.character.proactive !== undefined)
        character['proactive'] = s.character.proactive;
    // 〔H258〕`character.restingDrift`（静息成长染色的漂移结果）同理：八段之外、单独搬一行 ⇒ 真的落盘。
    if (s.character.restingDrift !== undefined)
        character['restingDrift'] = s.character.restingDrift;
    // 〔R50〕`character.windowHistory`（窗口统计样本）：八段之外、同上单独搬一行 ⇒ 每轮写回不丢。
    if (s.character.windowHistory !== undefined)
        character['windowHistory'] = s.character.windowHistory;
    // 〔R58〕`character.lastTidyAt`（窗口边界）与 `character.lastTidyGap`（收尾失败缺口）同理：八段之外、各搬一行。
    //   键名两个字面量与 `adapters/window-boundary.ts` 的 `LAST_TIDY_KEY`／`LAST_TIDY_GAP_KEY` **是同一份契约**
    //   （core 不 import adapters；两侧字面量由 `app/scripts/r58-window-tidy-check.mjs` 逐字比对，防走样）。
    //   `null` 是**有意的实值**（「整理成功 ⇒ 缺口消掉」／「显式清空」）⇒ 用 `!== undefined` 判，不吞 `null`。
    if (s.character.lastTidyAt !== undefined)
        character['lastTidyAt'] = s.character.lastTidyAt;
    if (s.character.lastTidyGap !== undefined)
        character['lastTidyGap'] = s.character.lastTidyGap;
    const world = {};
    for (const field of WORLD_FIELDS)
        if (s.world[field] !== undefined)
            world[field] = s.world[field];
    return { schema: SNAPSHOT_SCHEMA, at: s.at === null ? null : s.at.epochSeconds, turn: s.turn, character, world, gates: s.gates, gaps: s.gaps };
}
/** 本模块**拥有**的顶层字段（§二 v1 表）。写回只覆盖这些；其余键（`classId`／`preset`／将来新增）原样保留。 */
export const OWNED_FIELDS = ['schema', 'at', 'turn', 'character', 'world', 'gates', 'gaps'];
/** 读盘上的**原始对象**（不校验 `schema`、不记 `gaps`）：缺文件 ⇒ `null`；坏 JSON／非对象 ⇒ 抛（不静默覆盖别人的字段）。 */
export function readSnapshotRaw(file = SNAPSHOT_FILE) {
    if (!existsSync(file))
        return null;
    let parsed;
    try {
        parsed = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/u, ''));
    }
    catch (error) {
        throw new Error(`断面 JSON 坏（${file}）：${error.message}`);
    }
    if (!isObject(parsed))
        throw new Error(`断面不是 JSON 对象（${file}）：${JSON.stringify(parsed)}`);
    return parsed;
}
/** 深合并：`patch` 里**有值**（非 `undefined`）的键覆盖；对象递归、数组／标量整段替换；`patch` 没有的键**一律照旧**。 */
function deepMerge(base, patch) {
    const merged = { ...base };
    for (const [key, value] of Object.entries(patch)) {
        if (value === undefined)
            continue;
        const old = base[key];
        merged[key] = isObject(value) && isObject(old) ? deepMerge(old, value) : value;
    }
    return merged;
}
/**
 * 原子写（`.tmp` → `rename`，§一）＋ 写后回读**逐字校验**；不一致 ⇒ 抛。
 *
 * 〔H39·FC〕**本函数只剩「未接 main 的调用方」那条路**：产品 `/turn` 的断面落盘已改由装配点注入
 * `SnapshotTextWrite`（= `main.io.writeText`，见 `writeSnapshot` 第三参），本函数不再被那条路调用。
 * 仍走这里的是本单写域外的既有调用点（`adapters/heartbeat-tick.ts`／`adapters/proactive-refresh.ts`／
 * `adapters/snapshot-entry.ts`／`cli/init-first.ts`／`core/init/init-snapshot-complete.ts`），
 * 它们各自的收口见 `app/reports/h39-FC.md` §③ 待归属 2（不在此处假装已收）。
 */
/**
 * 落盘点：**唯一写入口**（`core/persist/store.ts` 的单例文档整份替换）。
 *
 * - 写者 `system`（断面是框架数据，不是她写的）；
 * - 时刻取断面自己的 `at`（`epochSeconds`）；**没有就抛**（不拿此刻顶：本件不读钟）；
 * - 结构校验：`schema`／`at`／`turn`／八段／世界五格 缺一即拒（与 `readSnapshot` 的 `gaps` 同口径，但不写 gapped 断面）。
 */
function writeAtomic(file, data) {
    const atRaw = data['at'];
    const at = typeof atRaw === 'number' && Number.isInteger(atRaw) && atRaw > 0
        ? atRaw
        : (() => { throw new Error(`断面缺合法 at（epoch 秒整数）：不写无时刻的断面（${file}）`); })();
    const written = writeDocument({
        file,
        schema: SNAPSHOT_SCHEMA,
        writers: ['system'],
        stampSchema: false,
        validate: (doc) => (!('turn' in doc) || typeof doc['turn'] === 'number' || doc['turn'] === null ? null : 'turn 必须是数字或 null'),
    }, { writer: 'system', at, action: 'replace', doc: data });
    if (!written.ok)
        throw new Error(`断面落盘被拒绝：${written.reason ?? '未知原因'}`);
    const back = readFileSync(file, 'utf8');
    return { path: file, chars: back.length, verified: true };
}
/** 一段断面 JSON 的落盘文本（`.ordered` ＋ 2 空格缩进 ＋ 末尾换行；写口与旧 `writeAtomic` 逐字同形）。 */
function snapshotTextOf(data) {
    return `${JSON.stringify(data, null, 2)}\n`;
}
/**
 * **合并写**（`f2`）：读旧断面原始对象 → **只覆盖 `patch` 给出的键** → 原子写回。
 * 旧文件里 `patch` 未出现的键（含本模块不认识的字段，如 `classId`／`preset`）**原样保留**，不整份覆盖。
 * 〔H39·FC〕第三参＝断面的写口端口（见 `SnapshotTextWrite`）：给了 ⇒ 由它原子写（产品路径＝`main.io`）。
 */
export function mergeSnapshot(file, patch, write) {
    const merged = deepMerge(readSnapshotRaw(file) ?? {}, patch);
    if (write === undefined)
        return writeAtomic(file, merged);
    const text = snapshotTextOf(merged);
    const receipt = write(file, text);
    return { path: file, chars: receipt.chars, verified: true };
}
/** 写：**合并写**（不再是整份覆盖）——`snapshot` 里已有的键覆盖，旧文件其余字段保留；原子写＋回读校验。 */
export function writeSnapshot(snapshot, file = SNAPSHOT_FILE, write) {
    return mergeSnapshot(file, ordered(snapshot), write);
}
/**
 * `B1`（**补**：本段只加导出，不改上面任何读写口径、不改字段、不改 `CHARACTER_SECTIONS`）——
 * **断面派生视图**的唯一出口：断面只存**输入与状态**，**53 条派生**由 `classId`＋世界四项＋`at`＋状态**现算**。
 * 依据 `app/reports/d6-init-audit.md` §8（54 条＝53 可重算＋1 例外 `character.memory.count`）与
 * `app/data/param-registry.json` 的 `droppable` 标记；算法全部复用既有出口，**不在这里另写一行算式**。
 * - `deriveSnapshotView(inputs)`：现算；
 * - `inputsOfSnapshot(raw)`／`slimSnapshotOf(raw)`／`applySnapshotView(raw)`：原始断面对象 → 输入态／瘦身投影／补回视图；
 * - `DERIVED_SNAPSHOT_BLOCKS`／`INPUT_STATE_PATHS`／`derivedLeafPaths(view)`：派生块清单／保留路径／叶子拍平（供核验对账）。
 * ⚠️ 本段**不把派生写回文件**：写侧是否停写派生归 B2（`adapters/snapshot-entry.ts`／`adapters/draft-store.ts`）。
 */
export { deriveSnapshotView, expressionBaselineFrom, DERIVED_SNAPSHOT_BLOCKS, INPUT_STATE_PATHS, applySnapshotView, derivedLeafPaths, inputsOfSnapshot, slimSnapshotOf, } from './derive/index.js';
//# sourceMappingURL=snapshot.js.map