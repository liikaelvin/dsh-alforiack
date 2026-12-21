/**
 * adapters/memory-store.ts —— 记忆库**落盘**：读 ＋ **合并写**（不抹外来字段）
 * 硬口径：① 缺文件 ⇒ `readMemoryLibrary` 返 `null`（初始化那一刻可以还没有库），不是错误；坏 JSON／非对象／schema 不符／
 * `entries` 非数组 ⇒ **真抛**（不静默当空库）。② 写＝**合并**：按 `id` 对齐，同 `id` 逐字段合并 —— 新值覆盖同名键，
 * **未知外来键原样保留**；顶层未知键同样保留（只碰 `schema`／`entries`）。③ 传入值的 `undefined` **不覆盖**旧值。
 * ④ 合并后 `pending` 只留**仍然缺**的字段（旧数据补上了就移出，不虚报）。⑤ 本件不派生数值、不校验语义（形状归 `core/init/memory-seed.ts`）。
 * ⑥ 原子 `id` 由本件按**轮号**指派（见 `appendAtoms`）：`<轮号>#<轮内序号>`，轮号＝`turns/` 最大序号（硬口径 3）。
 */
import { type WriterId } from '../core/persist/store.js';
import type { MemorySeedEntry } from '../core/init/memory-seed.js';
import type { MemoryEntry } from '../types/memory.js';
import type { MemoryEntry as RetrievalMemoryEntry } from '../core/retrieval-tools.js';
import { type EvolutionParams, type RecallEntry } from '../core/memory/evolution.js';
import { type MemorySchema } from '../core/memory/schema.js';
import { type SynonymTable } from '../core/memory/token-index.js';
/** 〔deps-fix〕`schema` 是纯常量，搬到 `core/persist/paths.ts`（唯一事实源），本件转发既有导出名。 */
import { MEMORY_LIBRARY_SCHEMA } from '../core/persist/paths.js';
export { MEMORY_LIBRARY_SCHEMA };
export declare const MEMORY_ATOMS_KEY = "atoms";
/** 原子（小抄）记录：形状归写入方（`core/memory/atom.ts`），本件只认 `id` 与两个可改格。 */
export interface AtomRecord extends Record<string, unknown> {
    readonly id: string | number;
    consumed?: boolean;
    consumedInto?: string;
}
/** 库文件形状：两个自有键 ＋ 原样保留的外来键。 */
export interface MemoryLibraryFile extends Record<string, unknown> {
    readonly schema: string;
    readonly entries: readonly MemorySeedEntry[];
}
export interface MergeWrite {
    readonly path: string;
    readonly added: number;
    readonly merged: number;
    readonly chars: number;
}
/** 读记忆库：缺文件 ⇒ `null`；坏 JSON／非对象／schema 不符／`entries` 非数组 ⇒ 抛。 */
export declare function readMemoryLibrary(path: string): MemoryLibraryFile | null;
/** 合并写：读旧库 → 按 id 合并 → **一次批量 upsert 走写入口**（外来字段一律不抹）。
 *  `at` 由调用方给（这一拍的时刻）；本件不读钟。 */
export declare function writeMemoryEntries(path: string, entries: readonly MemorySeedEntry[], at: number, writer?: WriterId): MergeWrite;
/** 读原子（小抄）表：缺文件／缺 `atoms` ⇒ `[]`；`atoms` 非数组 ⇒ 抛。 */
export declare function readAtoms(path: string): readonly AtomRecord[];
/** 追加原子（**写后不可改**）：只塞尾巴，旧的一条一字段都不动；`id` 重复 ⇒ 抛（不许改名改格）。
 *  **硬口径 3（轮号与 id 同源）**：有轮文件时 `id` 一律由本件**指派**成 `<轮号>#<轮内序号>`（轮号＝`turnsDir` 里最大序号，
 *  序号从 0 起、同一轮内递增、跨轮必不重）；`turnsDir` 缺省＝记忆库同目录的 `turns/`（产品默认 `app/runtime/{memory.json,turns/}`）。
 *  目录里**没有轮文件**（无权威轮号）⇒ 保留传入 `id`，只做查重与数字递增检查（不猜轮号）。
 *  `turnsDir` 必须指向**刚写完本轮的**目录（产品顺序：`writeTurnContext` → `appendAtoms`）。 */
export declare function appendAtoms(path: string, atoms: readonly AtomRecord[], options?: {
    readonly turnsDir?: string;
    readonly at?: number;
}): {
    readonly path: string;
    readonly appended: number;
    readonly total: number;
};
/** **唯一**允许的改：`consumed`／`consumedInto`（一次）；其它格一律不动，重复核销 ⇒ 抛。 */
export declare function markAtomConsumed(path: string, id: string | number, consumedInto: string): {
    readonly path: string;
    readonly id: string | number;
};
/** 一条记录是否**合回忆尺子**：12 格（§2.2，`tokens` 计入）＋演化占位 7 格（可缺席），**多出尺子外的键即不合**。 */
export declare function isRecallEntry(value: unknown, schema?: MemorySchema): boolean;
/** 记忆库的两类条目：合尺子的回忆（可加固）与**旧条目**（缺 at／who／where／feeling／weight／tag／shock／arousal／tokens）。 */
export interface RecallBank {
    readonly path: string;
    readonly entries: readonly RecallEntry[];
    /** 旧条目 id：按 B2 映射表**挂起**（九格缺依据），因此不参与检索／加固／巩固（如实交回，不静默丢）。 */
    readonly legacyIds: readonly string[];
}
/** 拆库：**只按尺子分类**，不改盘上任何一格。 */
export declare function splitRecallBank(path: string): RecallBank;
/**
 * **写侧**落回忆（压缩产物／巩固产物）：按 `id` 合并（同 `id` 新值覆盖同名键，外来键原样）。
 * 落盘走唯一入口（upsert 批量）；`at` 由调用方给，没给取本适配层此刻。
 */
export declare function writeRecallEntries(path: string, entries: readonly RecallEntry[], at?: number): MergeWrite;
/** **删小抄**（§2.1「压缩后直接删小抄」；原件仍在 `turns/<n>.json`）。`id` 已不在库里 ⇒ 跳过（**可重复执行**）。 */
export declare function deleteAtoms(path: string, ids: readonly (string | number)[]): {
    readonly path: string;
    readonly deleted: number;
    readonly remaining: number;
};
/** 一次演化字段写回：`id` ＋ 该条要改的演化占位（**只许演化占位那 7 格**）。 */
export interface EvolutionFieldWrite {
    readonly id: string;
    readonly fields: Readonly<Record<string, unknown>>;
}
/** 把演化占位写回 `memory.json` 的 `entries[]`（加固／巩固的唯一落盘点）：只动演化占位，其余格一字不动。 */
export declare function writeEvolutionFields(path: string, writes: readonly EvolutionFieldWrite[], at?: number): {
    readonly path: string;
    readonly written: number;
    readonly chars: number;
};
/**
 * **演化占位初始化**（只在回忆**刚写成**时调用一次；口径见下，未在规格原文的标「团队构造」）：
 * - `activation`＝M-08 `initialActivation(shock, weight)`（系数读参数件）；`recallCount`＝0（新条目被想起 0 次）；
 * - `firstAt`／`lastAt`＝该条的 `at`（团队构造：写入时「首次／最近」都取事件时刻；M-05 的 Δt 自 `lastAt`）；
 * - `forgetting`＝`tickForget` 在该时刻的投影（Δt=0 ⇒ 0；不手写 0）。
 * 条目已有对应键 ⇒ **原样保留**（不覆盖既有演化状态）。
 */
export declare function seedEvolutionPlaceholders(entry: RecallEntry, params?: EvolutionParams): RecallEntry;
/** 一次「读后加固」的结果：加固了哪些、哪些是旧条目（挂起）、写回了哪几格。 */
export interface RecallStrengthenRun {
    readonly path: string;
    readonly strengthened: readonly string[];
    readonly hungLegacy: readonly string[];
    readonly fields: Readonly<Record<string, readonly string[]>>;
}
/**
 * **读后加固落盘**（W1-④）：名次结果里的 id ⇒ `onRecall`（M-07 增益，系数读参数件）⇒ 写回 `memory.json`。
 * **同轮同条只记一次**：同一批里的重复 id 只加固一次（顺序＝首次出现序）。旧条目 ⇒ 进 `hungLegacy`（不加固、不静默丢）。
 * 库里没有该 id ⇒ **抛**（调用方与库不同步是真错误，不静默跳过）。
 */
export declare function writeRecallStrengthen(path: string, ids: readonly string[], now: number, options?: {
    readonly params?: EvolutionParams;
}): RecallStrengthenRun;
/** 一次日切巩固的结果：当天被取过（`lastAt` 落在本日内）的条目各再加固一次（M-06）。 */
export interface DiaryConsolidationRun {
    readonly path: string;
    readonly dayKey: string;
    readonly consolidated: readonly string[];
    readonly skipped: readonly string[];
    readonly hungLegacy: readonly string[];
}
/**
 * **日切巩固落盘**（W1-③，M-06）：`consolidated`＝`lastAt ∈ (window.start, window.end]` 的回忆——「当天被取过」
 * 由加固写回的 `lastAt` 判定（**不另设簿记**，判据就是库里的时间戳）；加固时刻＝`anchor`（日切那一刻）。
 * **幂等**：巩固后 `lastAt === anchor`，而 `anchor` 落在**新的一天**（> 上一日窗口右端）⇒ 同一日再调加固 0 条。
 * 日记正文（写日记那一步）**不在本函数**：本批只做巩固这一步（报告已注明）。
 */
export declare function writeDiaryConsolidation(path: string, dayKey: string, window: {
    readonly start: number;
    readonly end: number;
}, anchor: number, options?: {
    readonly params?: EvolutionParams;
}): DiaryConsolidationRun;
/** B2 迁移表里一条「原样保留」的映射结果。 */
export interface LegacyMigrationMapped {
    readonly id: string;
    readonly target: string;
    readonly field: string;
    readonly value: string;
}
/** 旧 3 条按 B2 映射表的处置结果（**本函数不写盘**：表说「整条不迁入新 entries，保留原位」）。 */
export interface LegacyMigrationRun {
    readonly path: string;
    readonly schemaFile: string;
    readonly verdict: string;
    readonly ids: readonly string[];
    readonly mapped: readonly LegacyMigrationMapped[];
    readonly hungTargets: readonly string[];
    readonly missingIds: readonly string[];
    readonly wrote: false;
}
/**
 * **旧 3 条迁移**（W1-⑤）：**只执行 B2 映射表**（`app/data/memory-schema.json` 的 `legacyMigration`）——
 * 表里写「原样保留」的目标格（`recall.id`／`recall.event`／`recall.quote`）逐条核值，写「不填／不迁」的格登记为挂起；
 * 表的 `verdict` 是「整条不迁入新 `entries[]`、保留原位」⇒ 本函数**不改盘**（因此重复执行逐字同结果）。
 * 表缺键／`fill` 无法归类／该有值的格空 ⇒ **真抛点名**（不猜、不代填）。
 */
export declare function migrateLegacyEntries(path: string, options?: {
    readonly schemaFile?: string;
}): LegacyMigrationRun;
/** M1 迁移补的格（顺序即落盘时新键的追加顺序）。 */
export declare const LEGACY_SEED_FIELDS: readonly ["tokens", "weight", "nullCodes", "at", "forgetting", "activation", "recallCount", "firstAt", "lastAt", "tier"];
/** 一次旧记忆补字段迁移的读数。 */
export interface LegacySeedMigrationRun {
    readonly path: string;
    readonly now: number;
    /** 本次使用的 `at`（首轮时刻上界，团队构造）与出处；库内无 `when` 时**抛错**，不会返回到这里。 */
    readonly at: number;
    readonly atSource: string;
    readonly migrated: readonly string[];
    readonly skipped: readonly string[];
    readonly missingIds: readonly string[];
    readonly tokens: Readonly<Record<string, readonly string[]>>;
    readonly wrote: boolean;
    readonly chars: number;
}
/**
 * **旧记忆补字段迁移**（M1，幂等）：把 B2 表登记的旧条目补成可评形状并落盘。
 * @param options.now 迁移时刻（unix 秒；缺省读**本进程登记的钟** `core/clock-holder.ts`，没登记就抛——不取系统时间、不发明默认钟）
 * @param options.ids 覆盖 B2 表登记的 id（缺省读尺子文件；不猜 id）
 * @param options.table 词根表（缺省读 `app/data/synonyms.json`，经 `loadSynonymTable`）
 * @param options.params 演化参数（缺省读 `app/data/evolution-params.json`）
 * 拒收（真抛）：库不存在／`entries` 里没有该 id 不算错（进 `missingIds`）／条目缺 `text`（tokens 无从抽）／
 *   库内没有任何 `atoms[].when`（`at` 无从取）／`now` 非非负整数。
 */
export declare function migrateLegacySeeds(path: string, options?: {
    readonly now?: number;
    readonly ids?: readonly string[];
    readonly schemaFile?: string;
    readonly table?: SynonymTable;
    readonly params?: EvolutionParams;
}): LegacySeedMigrationRun;
/** `M3` 映射的一次读数：映射成功的条目 ＋ 为什么少了某条（空＝一条没少）。 */
export interface SelfViewMemoryRead {
    readonly entries: readonly MemoryEntry[];
    readonly sourceNote: string;
    readonly gaps: readonly string[];
}
/** 把库里的旧形状行映射成 `MemoryEntry`（严格：缺有限数 ⇒ 不造值，记 gap 并跳过该条）。 */
export declare function readMemoryEntriesForSelfView(path: string): SelfViewMemoryRead;
/** 检索切片的读数（`entries` 给循环；`gaps` 如实点名少了哪条／为什么）。 */
export interface RetrievalMemoryRead {
    readonly entries: readonly RetrievalMemoryEntry[];
    readonly sourceNote: string;
    readonly gaps: readonly string[];
}
/** 把记忆库（`entries[]`）映射成**检索循环**要的 `MemoryEntry[]`（词元缺则按既有分词器现抽）。 */
export declare function readMemoryEntriesForRetrieval(path: string, options?: {
    readonly table?: SynonymTable;
}): RetrievalMemoryRead;
