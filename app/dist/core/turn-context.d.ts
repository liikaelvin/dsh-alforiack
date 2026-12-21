/**
 * core/turn-context.ts —— **回合对象（唯一载体）**
 *
 * 所有者指令：先把短期记忆落实（能生成一条短期记忆为准）＋缓存每轮一个文件、留 50 轮；**计算与记录同源**。
 * 口径：**每步只写自己那段**（同一个键重复写即抛错），**禁止整份覆盖**；轮末 `toJSON()` 交给落盘
 * （`app/runtime/turns/<turn>.json`）。本件**不含门槛数值**：判据线由调用方给，缺 ⇒ 判不了。
 */
/** 一格数值段（对外只读视图）。 */
export type NumSection = Readonly<Record<string, number>>;
/**
 * **一段的交付**（`setSegment` 的唯一入参）：`produced`＝本段算出了值没有；`gaps`＝缺依据**逐条原因**（无缺 ⇒ `[]`，不许空着）；
 * `value`＝该段产出**原样**（不换形、不重算、不补默认值）。逐段写进 `segments[<步名>]`，**不是**逐格写数值。
 */
export interface SegmentDelivery {
    readonly produced: boolean;
    readonly gaps: readonly string[];
    readonly value?: unknown;
}
/** 段一览的一条（`segmentsSummary()` 用）：只有 `produced`／`gaps`／产出键名，不另算值。 */
export interface SegmentSummary {
    readonly produced: boolean;
    readonly gaps: readonly string[];
    readonly valueKeys: readonly string[];
}
/** `shock` 的两条判据线：`ratio`＝`r_d` 的线，`push`＝`max push_d` 的线（口径给定；本件不设默认值）。 */
export interface ShockThresholds {
    readonly ratio: number;
    readonly push: number;
}
/** 冲击读数（`fired=null` ＝ **判不了**，与「没冲击」不是一回事）。 */
export interface ShockReading {
    readonly fired: boolean | null;
    readonly maxRatio: number | null;
    readonly maxPush: number | null;
    readonly thresholds: ShockThresholds | null;
    readonly gaps: readonly string[];
}
/** 一份回合对象：`turn`＋原样输入＋各步的段＋原子（小抄）。下游一律读它，不另建一份。 */
export declare class TurnContext {
    #private;
    readonly turn: number;
    readonly input: Readonly<Record<string, unknown>>;
    readonly snapshotFingerprint: string;
    arousal: number | null;
    shock: ShockReading | null;
    /** 〔① 时间快照〕本轮「此刻」一行（装配侧给的原文；缺省 null ⇒ 不落格）。 */
    nowText: string | null;
    /** `snapshotFingerprint` 由调用方给（本件不算、不补默认值）。 */
    constructor(turn: number, input: Readonly<Record<string, unknown>>, snapshotFingerprint: string);
    get segments(): Readonly<Record<string, SegmentDelivery>>;
    get derived(): NumSection;
    get appraisal(): NumSection;
    get pushes(): NumSection;
    get headrooms(): NumSection;
    get stiffness(): NumSection;
    get deltas(): NumSection;
    get composed(): NumSection;
    get atoms(): readonly unknown[];
    /**
     * 某一步**交付自己那一段**：`step`＝步名（如 `s5`），`delivery`＝该段产出＋缺依据原因。
     * **同名段只许写一次**：重写即抛（防覆盖）。**语义订正**（2026-10-19）：旧形 `setSegment(step, key, value)` 是段内逐格写数值、
     * 按「段内键」去重；现按「段名」去重、整段交付 —— 产出（`value`）原样写，缺依据（`gaps`）逐条写、不许空着。
     */
    setSegment(step: string, delivery: SegmentDelivery): this;
    /** 段一览（供缓存与调试）：逐段 `produced`／`gaps`／产出的键名；**不另算值**（与 `segments` 同源）。 */
    segmentsSummary(): Readonly<Record<string, SegmentSummary>>;
    setDerived(key: string, value: number): this;
    setAppraisal(key: string, value: number): this;
    setPush(key: string, value: number): this;
    setHeadroom(key: string, value: number): this;
    setStiffness(key: string, value: number): this;
    setDelta(key: string, value: number): this;
    setComposed(key: string, value: number): this;
    /** 当时的唤醒值（派生量已有）＋冲击读数：各由对应步写一次。 */
    setArousal(value: number): this;
    setShock(reading: ShockReading): this;
    addAtom(atom: unknown): this;
    /** 登记一处「该有值而值空」的原因码（`null` 必须带码；本方法只记码，值由对应步骤照实写 `null`）。码由调用方按 schema 四码给，本件不设默认码。 */
    setNull(path: string, code: string, why?: string): this;
    /** 轮末整份序列化（同一份对象，不另算；`JSON.stringify(ctx)` 自动走这里）。 */
    toJSON(): {
        shock: ShockReading | null;
        arousal: number | null;
        atoms: unknown[];
        nulls: {
            [x: string]: {
                code: string;
                why?: string;
            };
        };
        nowText?: string | undefined;
        turn: number;
        input: Readonly<Record<string, unknown>>;
        snapshotFingerprint: string;
        segments: Record<string, SegmentDelivery>;
        derived: Record<string, number>;
        appraisal: Record<string, number>;
        pushes: Record<string, number>;
        headrooms: Record<string, number>;
        stiffness: Record<string, number>;
        deltas: Record<string, number>;
        composed: Record<string, number>;
    };
}
/** 轮末落盘的形状（`toJSON()` 的返回；落盘侧照此写 `app/runtime/turns/<turn>.json`）。 */
export type TurnContextJson = ReturnType<TurnContext['toJSON']>;
/** `shock` 判据：`r_d = push_d ÷ headroom_d`，`shock = (max r_d ≥ ratio) ∧ (max push ≥ push)`。
 *  **同源**：只读本对象已写的 `pushes`／`headrooms`，不另算一份；缺 headroom 或 ≤0 的维跳过并记 gap（不按 0 顶）。 */
/** 判一次并**写回**本对象（`setShock` 的产品调用点）：已写 ⇒ 直接读它（同源，不重判）。 */
export declare function recordArousal(ctx: TurnContext, value: number | null): number | null;
/**
 * **读上一轮**（硬口径 2）：`turnsDir` 里 turn 最大的那个文件＝上一轮（含出生基线 `0000.json`；
 * 名单与编号口径复用 `trace-store` 的 `listTurnFiles`，不另立一套）。**读不到 ⇒ 明说**：
 * `{kind:'no-previous', reason:'无上一轮，按初始化基线'}`——**不静默当 0／不假装空回合**。
 * 文件在但读不出（非 JSON／不是对象）⇒ **真抛**：坏缓存不算「没有上一轮」。本件不算差值、不判冲击。
 * `at` 只取文件自己的 `at` 字段（出生基线有；**普通回合的时刻在 `file.input.atEpochSeconds`**，本件不挪不改，缺 ⇒ `null`）。
 */
export type LastTurnReading = {
    readonly kind: 'previous';
    readonly turn: number;
    readonly path: string;
    readonly at: number | null;
    readonly file: Readonly<Record<string, unknown>>;
} | {
    readonly kind: 'no-previous';
    readonly reason: typeof NO_PREVIOUS_REASON;
};
/** 「没有上一轮」的唯一说法（读侧与报告共用同一句，不各写一份）。 */
export declare const NO_PREVIOUS_REASON: "\u65E0\u4E0A\u4E00\u8F6E\uFF0C\u6309\u521D\u59CB\u5316\u57FA\u7EBF";
/** 最近一轮缓存；`turnsDir` 缺目录 ⇒ 同「没有上一轮」（首次初始化前就是这个状态）。 */
export declare function readLastTurn(turnsDir: string): LastTurnReading;
