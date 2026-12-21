/**
 * adapters/creed-induction-wire-run.ts —— 信念链编排：读库／参数 → 逐桩五段 → 升核心 → 成长 → 回写 → 落库 → 读数。
 */
import { type CreedInductionInput, type CreedInductionReading } from './creed-induction-wire-types.js';
/**
 * **跑一次信念链**（征兆 → 推荐 → 选举 → 立住 → 升核心 → 成长）。
 *
 * @throws 读库／参数件／桩表坏 —— 抛（读都读不到就谈不上接线）
 * @returns 逐步骤读数 ＋ 立住／落选／升核心／成长／底色重算的结构化读数（同时已追加到读数文件）
 */
export declare function runCreedInduction(input: CreedInductionInput): Promise<CreedInductionReading>;
