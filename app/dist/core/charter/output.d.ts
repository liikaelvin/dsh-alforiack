/**
 * core/charter/output.ts —— 〔B0〕**产出封套：`at`／`runId`／`stepId`／`prev` ＋ 版本闸**（幂等的依据）
 *
 * ## 出处
 * `docs/plan-memory-v2-mainline.md`：
 * - §三.3 幂等：「模块按 `(runId, stepId)` 幂等：产出已在且版本对 ⇒ 直接回成功，不重写」；
 * - §三.4 因果从文件重建：「每条产出带 `at`、`runId`、`stepId`、`prev`（上一步产出文件的引用/哈希）」。
 *
 * ## 三句话
 * 1. 产出文件外面包一层**固定封套**，里面是模块自己的 `body`；模块怎么写 `body` 不管本件的事。
 * 2. 断电重跑时，模块拿 `isCharterOutputOf` 一判：文件在、`schema/version` 对、`(runId, stepId)` 对
 *    ⇒ **不重写**，直接回成功（同一批块/索引/信念不会因重跑写两遍）。
 * 3. `prev` 只记**引用**（上一步产出文件路径或哈希），不解析、不打开 —— 因果链重建是读的人的事。
 *
 * ## 本件不做什么
 * 不决定路径、不取时钟（`at` 由调用方给）、不判断业务内容。
 */
import type { CharterAtomicWrite, CharterIo } from './atomic.js';
/** 封套 schema 名（写进文件；读的时候逐字对）。 */
export declare const CHARTER_OUTPUT_SCHEMA = "charter-step-output";
/** 封套版本（形状变化才动；模块自己的数据版本请放进 `body`）。 */
export declare const CHARTER_OUTPUT_VERSION = 1;
/** 一条产出（模块写进声明过的 `outputs` 文件里的东西）。 */
export interface CharterOutputEnvelope {
    readonly schema: string;
    readonly version: number;
    readonly runId: string;
    readonly stepId: string;
    readonly at: number;
    /** 上一步产出的引用（路径或哈希）；本 run 的第一步 ⇒ `null`。 */
    readonly prev: string | null;
    /** 模块自己的数据（形状归模块，本件不碰）。 */
    readonly body: unknown;
}
/** 造一条封套（冻结；`body` 原样放进去，不深拷贝）。 */
export declare function charterOutputOf(runId: string, stepId: string, at: number, prev: string | null, body: unknown): CharterOutputEnvelope;
/** 校验并冻住一条读到的封套（形状/版本不对 ⇒ 抛并点名文件，不猜）。 */
export declare function parseCharterOutput(raw: unknown, source: string): CharterOutputEnvelope;
/**
 * 「这条产出是不是这个 `(runId, stepId)` 已经写好的那一份」（幂等判据，§三.3）。
 * 读不到／形状不对 ⇒ `false`（当作「没有」⇒ 该重写）；**不抛**，因为这是重跑时的常规分支。
 */
export declare function isCharterOutputOf(raw: unknown, expect: {
    readonly runId: string;
    readonly stepId: string;
    readonly version?: number;
}): boolean;
/** 读一条产出（缺文件 ⇒ `null`；坏文件 ⇒ 抛并点名，不静默当空）。 */
export declare function readCharterOutput(file: string, io?: CharterIo): CharterOutputEnvelope | null;
/** 原子写一条产出（封套 ＋ `.tmp`→`rename`→回读逐字校验）。 */
export declare function writeCharterOutput(file: string, envelope: CharterOutputEnvelope, io?: CharterIo): CharterAtomicWrite;
