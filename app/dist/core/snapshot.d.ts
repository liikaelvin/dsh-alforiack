import type { ClockSource } from '../ports/clock.js';
import type { Timestamp } from '../types/time.js';
/** 原子写要用的 `rename`：`adapters/node-builtins.d.ts` 只声明本阶段实际用到的形状，故此处补一条（同签名可合并）。 */
declare module 'node:fs' {
    function renameSync(from: string, to: string): void;
}
/** §一：单一文件、相对工作区根。 */
export declare const SNAPSHOT_FILE = "app/runtime/snapshot.json";
/** §一／§二：`schema` 字段用于版本。 */
export declare const SNAPSHOT_SCHEMA = "snapshot/1";
/** §二：`character` 的八段（顺序即写盘顺序）。 */
export declare const CHARACTER_SECTIONS: readonly ["archive", "emotion", "affection", "derived", "expression", "appraisal", "memory", "state_flags"];
/** §二：`world` 的六字段（顺序即写盘顺序）。 */
export declare const WORLD_FIELDS: readonly ["nature", "civ", "seed", "weather", "daypart", "section"];
/** `character` 八段（值形态照 §二 示例；**缺就是不出现**）。 */
export interface SnapshotCharacter {
    archive?: Readonly<Record<string, string>>;
    emotion?: Readonly<Record<string, number>>;
    affection?: Readonly<Record<string, number>>;
    derived?: Readonly<Record<string, number>>;
    expression?: Readonly<Record<string, number | string>>;
    appraisal?: Readonly<Record<string, number>>;
    memory?: {
        readonly count?: number;
        readonly recent?: readonly string[];
    };
    state_flags?: Readonly<Record<string, boolean>>;
    /**
     * `rate-wire`（**补一处，不改既有八段**）：**事件驱动刷新的主动表达率**读数
     * `{rate, timeLeg, emoLeg, at, reason}`（由 `core/proactive-refresh.ts` 产出）。
     * ⚠️ 它**不在** `CHARACTER_SECTIONS` 里（该常量一字未动 ⇒ 缺它**不记 `gaps`**：尚未有事件，不是缺项）。
     */
    proactive?: Readonly<Record<string, number | string>>;
    /**
     * 〔H258〕**静息成长染色的持久状态**（`core/resting-drift.ts:driftOf` 的产出 ＋ 口径标注）：
     * `{version, basis:'init+current-drift', drift, rest, gaps, clamped}`。落它 = 「漂移结果持久化」——
     * 下一轮读得到「上一轮染到哪」，但**算式仍以初值为底**（`basis` 逐字写死，不读上一轮的 `rest` 当入参）。
     * ⚠️ 与 `proactive` 同款：**不在** `CHARACTER_SECTIONS` 里（该常量一字未动 ⇒ 缺它**不记 `gaps`**：
     * 首轮之前没有漂移不是缺项），但 `ordered()` 单独搬一行 ⇒ 它**真的落盘**。
     */
    restingDrift?: Readonly<Record<string, unknown>>;
    /**
     * 〔R50〕**窗口统计的样本历史**（每轮 `/turn` 末追加一条 `{roundIndex, atEpochSeconds, values}`；
     * 写者＝`adapters/ui-api.ts:runTurnRound`，读者＝`adapters/window-readings.ts`）。
     * 与 `proactive`／`restingDrift` 同款：**不在** `CHARACTER_SECTIONS` 里（该常量一字未动 ⇒ 缺它**不记 `gaps`**：
     * 还没跑过一轮不是缺项），但 `ordered()` 单独搬一行 ⇒ 它**真的落盘**、且每轮写回不丢。
     */
    windowHistory?: readonly Readonly<Record<string, unknown>>[];
    /**
     * 〔R58〕**上一次整理完成的时刻**（短期窗口的边界＝「未整理段」）：
     * `{at（epoch 毫秒）, atEpochSeconds, daypartKey}`，由整理成功时落（`adapters/daypart-tidy-wire.ts`），
     * 读者＝`adapters/window-boundary.ts`（窗口取样）与 `adapters/daypart-tidy-wire.ts`（同段幂等键）。
     * 与上面三格同款：**不在** `CHARACTER_SECTIONS` 里（缺它不记 `gaps`：还没整理过不是缺项），
     * 但 `ordered()` 单独搬一行 ⇒ 真的落盘、每轮写回不丢。
     */
    lastTidyAt?: Readonly<Record<string, unknown>>;
    /**
     * 〔R58〕**最近一次时段收尾失败的缺口**（`{at, gap}`，「时段收尾失败：原因」）。
     * 失败**不许静默**：整理抛错时标记**不落**（未整理段原样保留），这条缺口落盘供读数与下一时段重试用；
     * 整理成功 ⇒ 该格被 `null` 覆盖（缺口消掉）。同样**不在** `CHARACTER_SECTIONS` 里。
     */
    lastTidyGap?: Readonly<Record<string, unknown>>;
}
export interface SnapshotWorld {
    nature?: string;
    civ?: string;
    seed?: string;
    weather?: string;
    daypart?: string;
    section?: string;
}
export interface SnapshotGates {
    wall?: Readonly<Record<string, string>>;
}
/** §二 v1 断面（字段名与顺序对齐；`at` 无时钟时为 `null`，**不进 0**）。 */
export interface Snapshot {
    schema: typeof SNAPSHOT_SCHEMA;
    at: Timestamp | null;
    turn: number | null;
    character: SnapshotCharacter;
    world: SnapshotWorld;
    gates: SnapshotGates;
    gaps: readonly string[];
}
/** 写后回执（落到哪个文件、多少个字符、回读是否逐字相等）。 */
export interface SnapshotWrite {
    readonly path: string;
    readonly chars: number;
    readonly verified: true;
}
/** 初始断面（§一「缺文件 ⇒ 视为「初始断面」」）：只有 `schema` 与 `gaps` 是实值；**八段与数值一律不填、不造 0**。 */
export declare function initialSnapshot(clock?: ClockSource): Snapshot;
/** 读：缺文件 ⇒ 初始断面＋`gaps`；坏 JSON／坏 `schema`／非对象 ⇒ **抛**（不静默当初始断面）。 */
export declare function readSnapshot(file?: string, clock?: ClockSource): Snapshot;
/** 本模块**拥有**的顶层字段（§二 v1 表）。写回只覆盖这些；其余键（`classId`／`preset`／将来新增）原样保留。 */
export declare const OWNED_FIELDS: readonly ["schema", "at", "turn", "character", "world", "gates", "gaps"];
/** 读盘上的**原始对象**（不校验 `schema`、不记 `gaps`）：缺文件 ⇒ `null`；坏 JSON／非对象 ⇒ 抛（不静默覆盖别人的字段）。 */
export declare function readSnapshotRaw(file?: string): Record<string, unknown> | null;
/**
 * 〔H39·FC〕**断面的写口端口**（审计 `h39-C.md:33` 反例①／`:60` 第 6 项「原子写若归 main，则此处改注入写口」）。
 * - 形状＝`(path, text) => {chars}`：**只收一个原子写实现**，本件不自己拼 `.tmp`／`rename`；
 * - 产品装配点（`adapters/ui-api.ts` 的 `/turn`）传 `main.io.writeText` 的绑定
 *   （kind=`'snapshot'`）⇒ 断面与其余持久件共用同一个原子写与同一本落盘账；
 * - **不给**（缺省）⇒ 走本件既有的 `writeAtomic`，那是**未接 main 的调用方**那条路（域外，见 `writeAtomic` 的申报）。
 *   「给了就用、没给就退回旧写口」这一格是**如实保留的两态**，不是本单新开的开关：旧调用点在本单写域外，
 *   删掉缺省会把它们全打红（`core/init/init-snapshot-complete.ts` 等），见报告 §③ 待归属 2。
 */
export type SnapshotTextWrite = (path: string, text: string) => {
    readonly chars: number;
};
/**
 * **合并写**（`f2`）：读旧断面原始对象 → **只覆盖 `patch` 给出的键** → 原子写回。
 * 旧文件里 `patch` 未出现的键（含本模块不认识的字段，如 `classId`／`preset`）**原样保留**，不整份覆盖。
 * 〔H39·FC〕第三参＝断面的写口端口（见 `SnapshotTextWrite`）：给了 ⇒ 由它原子写（产品路径＝`main.io`）。
 */
export declare function mergeSnapshot(file: string, patch: Record<string, unknown>, write?: SnapshotTextWrite): SnapshotWrite;
/** 写：**合并写**（不再是整份覆盖）——`snapshot` 里已有的键覆盖，旧文件其余字段保留；原子写＋回读校验。 */
export declare function writeSnapshot(snapshot: Snapshot, file?: string, write?: SnapshotTextWrite): SnapshotWrite;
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
export { deriveSnapshotView, expressionBaselineFrom, DERIVED_SNAPSHOT_BLOCKS, INPUT_STATE_PATHS, applySnapshotView, derivedLeafPaths, inputsOfSnapshot, slimSnapshotOf, type ExpressionBaselineDeps, type SnapshotView, type SnapshotViewDeps, type SnapshotViewInputs, } from './derive/index.js';
