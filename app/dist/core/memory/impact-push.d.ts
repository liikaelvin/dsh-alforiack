import type { MemoryRecord } from './retrieval-tool.js';
/** θ 的在册出处（本件不复制数值，只点名来源）。 */
export declare const THETA_SOURCE = "app/data/approved-values-stage3.json#impact.theta.value.base\uFF08\u03B8=0.9\uFF1B\u6240\u6709\u8005\u5DF2\u6279\uFF0C\u89C1 team/spec-emotion-chain-v2.md \u00A72 \u7B2C 4 \u884C\uFF09";
/** 档数封顶的在册出处。 */
export declare const CAP_SOURCE = "team/spec-stage3-appendix.md \u00A74\uFF08\u5355\u6B21\u51B2\u51FB\u6700\u591A 3 \u6863\uFF09\uFF1Dcore/numeric/dynamics.ts:IMPACT_MAX_STEPS";
/** 冲击阈值（θ）与档数封顶（C）——两个数都由调用方给；缺 ⇒ 调用方不许跑本出口。 */
export interface ImpactThresholds {
    readonly theta: number;
    readonly capSteps: number;
}
/**
 * **在册值装载口**：读 `app/data/approved-values-stage3.json`（唯一集中处）取 θ，
 * 档数上限取 `dynamics.ts:IMPACT_MAX_STEPS`（同一份已定值，不再写第二遍）。
 * 文件缺／已批缺项 ⇒ 真抛并点名（不按 0 顶、不自造默认值）。
 */
export declare function loadImpactThresholds(paths?: {
    readonly approved?: string;
}): ImpactThresholds;
/** 本出口的入参。`push`＝本轮七维推动量；`touchedMemoryIds`＝本轮被检索命中且与旧情绪同类的条目 id。 */
export interface ImpactInput {
    readonly push: Readonly<Record<string, number>>;
    readonly touchedMemoryIds: readonly string[];
    readonly theta: number;
    /** 档数封顶（在册值 3；由 `capImpactSteps` 再封一次）。 */
    readonly capSteps: number;
    /** 记忆库条目（用于把 id 解成事实；缺 ⇒ 事实格全 `null` 并点名，不编）。 */
    readonly store?: readonly MemoryRecord[];
    /** 当前 unix 秒（算「多久以前」；缺 ⇒ 该格 `null`）。 */
    readonly now?: number;
}
/** 冲击的触发理由（§二②：「哪一维推了多少、碰到了哪条旧记忆」）。 */
export interface ImpactWhy {
    /** 推得最狠的那一维（逐维取最大，同 `detectImpact`）。 */
    readonly dimension: string;
    readonly push: number;
    readonly theta: number;
    /** 在册档数封顶（`capImpactSteps` 的结果）。 */
    readonly capSteps: number;
    /** 本轮实际落档数：`0`＋`stepsGap` —— 各维冲击的**幅度表未载**（`参数清单.md` #39）⇒ 只判不落。 */
    readonly steps: number;
    readonly stepsGap: string | null;
    readonly touched: readonly string[];
}
/** 一次冲击（一次最多一条；**只给事实**）。 */
export interface Impact {
    readonly channel: 'impact';
    readonly memoryId: string;
    /** 事件（原样原文）。 */
    readonly event: string | null;
    /** 当年情绪词（条目自己的 `feeling`；缺 ⇒ `null`，不代拟）。 */
    readonly emotionWords: readonly string[] | null;
    /** 当年那一下有多重＝写入时的 `arousal`（M-03 口径；档表未载，不新造边界）。 */
    readonly strengthTier: number | null;
    /** 多久以前（秒；`now` 缺 ⇒ `null`）。 */
    readonly agoSeconds: number | null;
    /** 事实缺格的原因（`null`＝齐）。 */
    readonly factsGap: string | null;
    readonly why: ImpactWhy;
    /** 只给事实的短句（不含任何「所以你应该…」）。 */
    readonly text: string;
}
/**
 * **出口二：情绪冲击**。两条触发同时成立 ⇒ 一条 `Impact`；否则 `null`（不出声）。
 */
export declare function impactOf(input: ImpactInput): Impact | null;
