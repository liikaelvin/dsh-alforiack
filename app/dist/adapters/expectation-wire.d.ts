/**
 * adapters/expectation-wire.ts —— 〔R60〕**期待 ⇒ 渴望**这条链的装载口与两个实跑点（唯一读文件的地方）
 *
 * ## 为什么在这里
 * `core/memory/expectation-window.ts` 是纯函数（零 I/O）：识别／兑现／两阶段全部由调用方注入参数。
 * 本件就是那个调用方：读参数件（`app/data/expectation.json`）、读**期待台账**（`app/runtime/expectations.json`）、
 * 判兑现、算渴望、落盘、每次调用写一条读数（`app/runtime/readings/expectations.jsonl`，供窗口看）。
 *
 * ## 三个实跑点（`/turn` 上的次序是固定的）
 * ```
 * ⓪ recordPromises({sentence, at})            回合**开始**：他那句话带承诺性措辞 ⇒ 记一条**明示**期待（〔R87〕）
 * ① advanceExpectations({sentence, at})       回合**开始**：拿他这一轮的话判兑现 ⇒ 结账（信任位移）⇒ 算渴望 ⇒ 交出
 *    `{aff_longing}` 驱动值 ＋ `{aff_trust}` 位移量 ⇒ 入口把它们送进管线
 * ② recordExpectations({texts, at})           回合**结束**：把她这一轮的话（以及本轮整理出来的摘要）识别成期待 ⇒ 落台账
 * ```
 * 次序不能反：渴望是**这一轮开始时**的读数（窗口＝到上一轮为止的期待）；她这一轮新说出的期待
 * 要到**下一次**才可能被兑现（否则「刚说完就兑现」会把两阶段压平）。
 *
 * ## 口径（与 spec 逐条对上）
 * - 驱动源＝窗口里「被满足比例 ＋ 悬着比例」（`team/spec-longing-origin.md` §一 §二；〔R87〕所有者「渴望就是没被收的期待」）
 *   ——本件不读情绪单点、不借别的感情维；
 * - 两阶段（抗议 → 绝望）由 `core/memory/expectation-window.ts:longingOf` 的算式给出，**本件不再改形状**；
 * - 台账里一条期待都没有 ⇒ 渴望 `status:'missing'`（**无可算输入，不是 0**）⇒ 入口**不送驱动值**，
 *   s7 把该维记进 `skipped` 并带原话理由（这一条就是负控制 ③）。
 *
 * ## 〔R87〕两件新事
 * - **结账 ⇒ 信任**：`trustSettlementOf` 只交**位移量**（`{aff_trust: delta}`，一条染色），不碰基线；
 *   同时把这一笔写进心云（既有写口 `adapters/memory-store.ts:writeMemoryEntries`，不改库结构），
 *   并把「累计兑现比例」写回台账的 `stats` 块（账本自留统计，不依赖记忆）。
 * - **两型**：明示（他那句话的承诺措辞）／隐形（她的期待重复到 `habitCount` 次）。词表与曲线全在
 *   `app/data/expectation.json:params.promiseWords／kind／trust`，本件不写任何数值。
 */
import { type ExpectationAxes, type ExpectationConfig, type ExpectationRecord, type LongingReading, type TrustSettlementItem, type TrustSettlementReading } from '../core/memory/expectation-window.js';
/** 参数件（唯一数值源）。 */
export declare const EXPECTATION_CONFIG_FILE = "app/data/expectation.json";
/** 期待台账（产品落点）。 */
export declare const EXPECTATION_STORE_FILE = "app/runtime/expectations.json";
/** 读数（一行一次调用；追加写，供窗口看）。 */
export declare const EXPECTATION_READINGS_FILE = "app/runtime/readings/expectations.jsonl";
/** 台账的磁盘形状（与 `core/memory/expectation-window.ts:ExpectationRecord[]` 同形 ＋ 三格信封）。 */
export interface ExpectationStoreDisk {
    readonly kind: 'expectation-window';
    readonly version: 'expectation-window/v1';
    readonly updatedAt: number;
    readonly records: readonly ExpectationRecord[];
    /** 〔R87〕账本自留统计（累计兑现比例；不依赖记忆）。 */
    readonly stats?: ExpectationStoreStats;
}
/**
 * **读期待参数件**（`app/data/expectation.json`）。
 * @throws 缺文件／缺段／缺 `value`／形状不对 —— 抛并点名（不兜底成默认值）。
 */
export declare function loadExpectationConfig(file?: string): ExpectationConfig;
/**
 * 〔B-38〕**从断面读八根人格轴**（期待链 19 个派生量的自变量）。
 *
 * ```
 * 亲密／承诺／信任／依恋焦虑／依恋回避   ← 断面 character.affection.{aff_intimacy, aff_commitment, aff_trust, aff_attach_anx, aff_attach_avo}
 * 易感度／恢复速度／尽责               ← 断面 initParams.personaAxes.{P1, P2, P4}（＝per_volatility／per_recovery／per_conscientiousness）
 * ```
 * **缺任何一根 ⇒ 抛并点名**（不按 0.5 顶、不退回池化值）：19 个数不再允许「所有人一个值」。
 *
 * @param snapshotRaw 原始断面（`readSnapshotRaw` 的产出；`null` ＝没有断面）
 */
export declare function expectationAxesOfSnapshot(snapshotRaw: Record<string, unknown> | null): ExpectationAxes;
/** 读台账（缺文件 ⇒ 空；坏形状 ⇒ 抛，不静默丢弃坏记录）。 */ export declare function readExpectationStore(file?: string): readonly ExpectationRecord[];
/** 〔R87〕台账自留统计（兑现比例；不依赖记忆）。 */
export interface ExpectationStoreStats {
    readonly fulfilled: number;
    readonly missed: number;
    readonly settled: number;
    readonly pending: number;
    readonly fulfilledRatio: number | null;
}
/** 写台账（原子写：先写 `.tmp` 再 rename；**写失败抛**，不静默）。 */
export declare function writeExpectationStore(file: string, records: readonly ExpectationRecord[], now: number, stats?: ExpectationStoreStats): ExpectationStoreDisk;
/** 追加一条读数（一行一条 JSON；目录缺 ⇒ 建）。 */
export declare function appendExpectationReading(reading: Record<string, unknown>, file?: string): void;
/** 一次「回合开始」的读数。 */
export interface ExpectationAdvanceReading {
    /** 这一轮被判成兑现的期待条数。 */
    readonly fulfilled: number;
    /** 这一轮到期而判成未兑现的条数。 */
    readonly missed: number;
    /** 仍然挂着的条数。 */
    readonly pending: number;
    /** 渴望读数（三态；`missing` ⇒ 入口**不送**驱动值）。 */
    readonly longing: LongingReading;
    /**
     * 〔R87〕**结账 ⇒ 信任**（读数：逐条贡献＋账本自留统计＋原话理由）。
     * `applied:false` ⇒ 这一轮没有新的定论 ⇒ 信任不动（`delta:0`，不是「失约没降」）。
     */
    readonly trust: TrustSettlementReading;
    /**
     * 〔R87〕要送进 s7 的**信任位移量**（`{aff_trust: delta}`；没有新定论／位移恰为 0 ⇒ `null`）。
     * 这是**染色**不是驱动值：基线一格不动，位移与回归腿并列落进 `composeDimension`。
     */
    readonly trustDelta: Readonly<Record<string, number>> | null;
    /** 要送进 s7 的驱动值（`longing` 有值 ⇒ `{aff_longing: value}`；否则 `null`）。 */
    readonly driverValues: Readonly<Record<string, number>> | null;
    /** 台账的条数（写盘后）。 */
    readonly records: number;
    /** 〔R87〕这一轮写进心云的结账记忆（`null` ⇒ 没有新定论，一笔都没写）。 */
    readonly memory: {
        readonly file: string;
        readonly written: number;
        readonly entryIds: readonly string[];
    } | null;
    readonly readingsFile: string;
}
/** 〔R87〕结账记忆的落点（心云＝产品记忆库；与 `adapters/turn-assembly.ts:RUNTIME_MEMORY_FILE` 同一份，不建第二份存储）。 */
export declare const EXPECTATION_MEMORY_FILE = "app/runtime/memory.json";
/** 〔R87〕一次结账 ⇒ 一条**原始记录**写进心云（既有写口 `writeMemoryEntries`，不改库结构、幂等）。 */
export declare function writeSettlementMemories(input: {
    readonly items: readonly TrustSettlementItem[];
    readonly at: number;
    readonly memoryFile?: string;
}): {
    readonly file: string;
    readonly written: number;
    readonly entryIds: readonly string[];
};
/**
 * **回合开始：判兑现 ⇒ 结账（信任位移）⇒ 算渴望**。
 *
 * @param input.sentence 他这一轮说的话（`''`／空白 ⇒ 本轮没有「他做了什么」可判，只判到期）
 * @param input.at       本轮时刻（epoch 毫秒）
 * @param input.memoryFile 〔R87〕结账记忆写到哪（缺省＝心云 `app/runtime/memory.json`；负控制／自测可换路径）
 * @throws 台账坏／参数件坏／写盘失败 —— 抛（不静默吞）
 */
export declare function advanceExpectations(input: {
    readonly sentence: string;
    readonly at: number;
    /** 〔B-38〕八根人格轴（19 个派生量的自变量；缺轴抛，不按 0.5 顶）。 */
    readonly axes: ExpectationAxes;
    readonly storeFile?: string;
    readonly configFile?: string;
    readonly readingsFile?: string;
    readonly memoryFile?: string;
}): ExpectationAdvanceReading;
/** 一次「回合结束：记期待」的读数。 */
export interface ExpectationRecordReading {
    /** 这一轮识别出来的新期待（逐条原文）。 */
    readonly created: readonly ExpectationRecord[];
    /** 因为 id 已存在而跳过的条数（幂等）。 */
    readonly skipped: number;
    /** 〔R87〕因为同类期待（`family`）到次数而**升格**成隐形的条数。 */
    readonly promoted: number;
    readonly records: number;
    readonly readingsFile: string;
}
/** 台账里 `family ⇒ 已有条数`（惯例计数的输入；〔R87〕）。 */
export declare function habitHistoryOf(records: readonly ExpectationRecord[]): Readonly<Record<string, number>>;
/**
 * **回合结束：识别期待 ⇒ 落台账**（幂等：id 已存在就不重复记）。
 *
 * 〔R87〕同类计数：`family` 在台账里已有次数 ⇒ 这一条是第几次；到 `habitCount` 次即升 `implicit`。
 *
 * @param input.texts 文本源（她那句话的原文／本轮整理出来的摘要），逐条给 `source`
 */
export declare function recordExpectations(input: {
    readonly texts: readonly {
        readonly text: string;
        readonly source?: '摘要' | '原话';
    }[];
    readonly at: number;
    /** 〔B-38〕八根人格轴（两型曲线的六参数由它现算；缺轴抛，不按 0.5 顶）。 */
    readonly axes: ExpectationAxes;
    readonly storeFile?: string;
    readonly configFile?: string;
    readonly readingsFile?: string;
}): ExpectationRecordReading;
/**
 * 〔R87〕**回合开始：记明示承诺**（他那句话带承诺性措辞 ⇒ 一条 `kind:'explicit'` 期待）。
 *
 * 与 `recordExpectations` 分开：两型的账不互相顶（`family` 前缀 `承诺:`），
 * 且这句话同时可以兑现一条旧期待、又许下一个新承诺——两件事都做，互不吞。
 */
export declare function recordPromises(input: {
    readonly sentence: string;
    readonly at: number;
    /** 〔B-38〕八根人格轴（明示曲线的六参数由它现算；缺轴抛，不按 0.5 顶）。 */
    readonly axes: ExpectationAxes;
    readonly storeFile?: string;
    readonly configFile?: string;
    readonly readingsFile?: string;
}): ExpectationRecordReading;
/** 只读：按台账算一次渴望（不写盘；供入口读数与自检复用）。〔B-38〕`axes` 必填（缺轴抛）。 */
export declare function longingOfStore(input: {
    readonly axes: ExpectationAxes;
    readonly storeFile?: string;
    readonly configFile?: string;
}): LongingReading;
