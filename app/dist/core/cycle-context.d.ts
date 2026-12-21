/** 固定部分里的**状态断面**七段（顺序即正文与指纹里的顺序；id 与 `prompt/render.ts` 的段 id 同一套叫法）。 */
export declare const CYCLE_SECTION_IDS: readonly ["persona", "emotion", "affection", "derived", "expression", "world", "sentence"];
export type CycleSectionId = (typeof CYCLE_SECTION_IDS)[number];
/** 状态断面：七段正文（**原样**，本件不改写、不裁剪、不补默认值）。 */
export type CycleSections = Readonly<Record<CycleSectionId, string>>;
/** 开一个周期的入参。 */
export interface OpenCycleInput {
    /** 本轮回合号（周期身份；产品侧＝`TurnContext.turn`）。 */
    readonly turn: number;
    /** 周期开始的 unix 秒（墙上时刻由调用方给，本件不取钟）。 */
    readonly at: number;
    /** 状态断面七段。 */
    readonly sections: CycleSections;
    /**
     * 固定部分里的**提示词骨架正文**（她是谁／规则／输出要求那一份；由 `prompt/render.ts` 拼好交给本件）。
     * 不给 ⇒ 记 `null` 并进 `gaps`（**本件不造提示词**；也只有这一格可缺）。
     */
    readonly prompt?: string | null;
}
/** 冻结下来的一份周期上下文（`readFrozen()` 的返回值；每次都是同一份内容）。 */
export interface FrozenCycleContext {
    readonly cycle: number;
    readonly turn: number;
    readonly at: number;
    readonly prompt: string | null;
    readonly sections: CycleSections;
    /** 冻结正文（段 id ＋ 段正文逐行；指纹的输入）。 */
    readonly body: string;
    /** 正文的 sha256（十六进制）。 */
    readonly fingerprint: string;
    /** 第几次取（1 起；只用于读数，不参与内容）。 */
    readonly readNo: number;
    /** 开周期时登记的缺口（如未给提示词）。 */
    readonly gaps: readonly string[];
}
/** 周期末交出的一份（`closeCycle()` 的返回值）。 */
export interface CycleCloseReceipt {
    /** 本次调用是否真的收口（`false` ⇒ 已收口过／从未开过，`reason` 说明）。 */
    readonly closed: boolean;
    readonly reason: string;
    readonly cycle: number;
    /** 收口时刻（`at`；**未收口前为 `null`**——「周期末才推进」）。 */
    readonly refreshedAt: number | null;
    /** `refreshedAt === null ? false : true`（机读；供入口读数直读）。 */
    readonly refreshedAtEnd: boolean;
    readonly context: FrozenCycleContext;
}
/**
 * 一个周期对象（工厂 `openCycle` 造；构造即冻结）。
 * 周期内 `readFrozen()` 反复调用 ⇒ 正文／指纹逐字相同；`closeCycle()` 之后 `readFrozen()` **抛**
 * （周期已结束，不许再取上一周期的上下文冒充本轮）。
 */
export declare class CycleContext {
    #private;
    constructor(input: OpenCycleInput);
    get cycle(): number;
    get fingerprint(): string;
    /** 是否已收口（＝本周期上下文已交出、可开下一周期）。 */
    get closed(): boolean;
    /** 周期末推进的时刻；**未收口前恒 `null`**。 */
    get refreshedAt(): number | null;
    /** 取过几次（读数用）。 */
    get reads(): number;
    /** 取本周期上下文：每次都是同一份内容（正文与指纹逐字相同）。 */
    readFrozen(): FrozenCycleContext;
    /**
     * 周期末**一次性**交出并推进。第二次调用 ⇒ `closed:false` ＋ 原因（幂等，不重复推进 `refreshedAt`）。
     * `at` 必须由调用方给（墙上时刻无来源 ⇒ 抛；本件不取钟、不用 `Date.now()`）。
     */
    closeCycle(at: number): CycleCloseReceipt;
}
/** 开一个周期（唯一入口；构造即冻结）。 */
export declare function openCycle(input: OpenCycleInput): CycleContext;
