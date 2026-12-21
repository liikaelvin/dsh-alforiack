/**
 * adapters/wall-judge-cache.ts —— **同一句只判一次**（次元壁判定的去重）
 *
 * 病根（实测 2026-11-28）：一轮里同一句话被**判了两遍**——
 * `turn-chain` 的 `wall` 段一遍、管线 `s15` 又一遍，各调一次模型（1.0s／0.6s），
 * 而且理论上两次结论可能不一致（同一句话两个答案）。
 *
 * 做法：进程内按"句子原文"缓存判定结果（带 TTL），第二处直接用第一处的结论。
 * - 只在**同一进程**内生效（产品是一进程服务，够用）；
 * - TTL 默认 90 秒：同一轮两处几乎同时发生，跨轮不会误用（不同时刻的话语境不同）。
 */
export interface WallJudgeMemo<T> {
    readonly value: T;
    readonly atMilliseconds: number;
}
export declare const WALL_JUDGE_TTL_MS = 90000;
/** 清空（自验／测试用；产品路径不调）。 */
export declare function clearWallJudgeCache(): void;
/**
 * 同一句只判一次：命中且未过期 ⇒ 直接返回旧结论（不调模型）；否则执行并记下。
 *
 * 注意：`judge` 抛错**不缓存**（失败会被下一处重试，与改前一致）。
 */
export declare function judgeOnce<T>(key: string, nowMilliseconds: number, judge: () => Promise<T>): Promise<T>;
