/**
 * core/cognition/trace-sign.ts —— **认知挂签**：不同情景里说同一件事的痕迹，**不合并**，挂到同一个签下
 *
 * ## 出处（逐条）
 * - `team/spec-memory-stacking.md:1-3`（所有者 2026-11 逐字，标级「所有者设计 · 文档未载」）：
 *   「**重合的单条记忆不合并**」（`:15`）、「我们需要保证这个落在不同情景里面的这几篇奶酪在用到的时候
 *   能自然的叠在一起，**这就是认知层要干的事情**」（`:5`／`:47`）；
 * - 同件 `§3`（`:33-36`）：认知层提供**「同一件事」的那根签子**；**记忆各自独立保留、各自衰减**；
 *   **叠加只发生在用到的时候（读取时取并集），不是存储时**；
 * - 单条 `r=L+(1−L)e^(−t/τ)`／多条 `R=1−∏(1−rᵢ)`：**不另写一遍**，一律走既有 `stackRetention`
 *   （`core/numeric/retention-curve.ts:266`，H85）；
 * - 形状约束：`team/spec-cognition.md:20-31`（交集条目**只存一份**，`CognitionSelection { id, memoryId, role }`
 *   **没有**内容字段）＋ `:65`（冻结契约，**改名＝停手报 Lead**）。
 *
 * ## 与冻结契约的关系（**新增件，非改契约**；PLAN `PLAN-run-mw0r6nxx-drdc.md` §3 T2／§4 D1）
 * 若把 `supportingTraceIds` 加到 `CognitionSelection` 上，就是改冻结契约（`spec-cognition.md:65`），
 * 且会撞 h78 的 C5 闸（`app/scripts/h78-cognition-check.mjs:48` 的豁免集只认三件）。
 * ⇒ 本件是**独立的新增件**：签对象自带 `cognitionId`（**指向**认知条目的 id，不复制条目内容）。
 * 代价（如实登记）：签与条目之间的关联靠 `cognitionId` 相等来认，**不是**类型层面的字段挂载。
 *
 * ## 三条纪律（本文件的判据由 `app/_tmp/h86/sign-selftest.mjs` 核）
 * 1. **不合并内容**：本件只持有 **id 列表**；没有 `text`／`content` 字段，也**没有任何**读写正文的入口。
 * 2. **不修改痕迹**：签是**只读对象**（`Object.freeze`），`bindTrace`／`unbindTrace` 返回**新对象**，
 *    不改入参；本件拿不到记忆库，**没有**存／改／删痕迹的能力（不是靠纪律，是靠没有入口）。
 * 3. **缺注入即抛**：签下没有任何痕迹、某条痕迹没有读数、读数不是对象 ⇒ 一律抛并**点名**，
 *    不当作「保留 0／保留 1」兜底（与 `retention-curve.ts` 的 `requireRetentionParams` 同口径）。
 *
 * ## 不做什么
 * - **不落盘**、不接产品链（与 `core/cognition/**` 三件同档：本件在 `app/src` 内无引用）；
 * - **不发明数值**：本件不含任何常数（`L`／`τ₀`／`a`／`k` 仍挂在 `RETENTION_PARAM_PENDING`，本件只**透传**）；
 * - **不代 `stackRetention` 决定空集语义**：空签直接抛，不下判断。
 */
import type { RetentionParams } from '../numeric/retention-curve.js';
import { type StackedRetentionReading, type StackedTraceInput } from '../numeric/retention-curve.js';
/**
 * **一个认知挂签**：同一件事在**不同情景**里的多条痕迹，各自仍是独立实体，只是共用一个签。
 *
 * - `cognitionId`：指向认知条目的 id（**引用**，不复制条目内容；档位／可变性归条目，归本件不管）；
 * - `supportingTraceIds`：挂在本签下的痕迹 id（**有序**；顺序＝并集读数的 `parts` 顺序，不重排）。
 *   重复 id 一律拒（静默去重会把「挂错了」藏起来）。
 */
export interface CognitionSign {
    readonly cognitionId: string;
    readonly supportingTraceIds: readonly string[];
}
/** 校验一份签（形状对不上就点名抛；不返回修正后的副本）。 */
export declare function requireSign(value: unknown, where?: string): CognitionSign;
/** 造一个签（`supportingTraceIds` 可省＝空签；空签能造，但**读不出保留率**，见 `signRetention`）。 */
export declare function signOf(cognitionId: string, supportingTraceIds?: readonly string[]): CognitionSign;
/** 签下的全部痕迹 id（只读快照，与签同序）。 */
export declare function tracesOf(sign: CognitionSign): readonly string[];
/**
 * **挂签**：把一条痕迹挂到本签下（**只增绑定**）。
 * - 幂等：已挂过 ⇒ 原样返回**同一个**签（不重复、不抛）；
 * - 不改进参：新签是新冻结对象，旧签逐字不变（判据：挂签前后痕迹指纹不变）。
 */
export declare function bindTrace(sign: CognitionSign, traceId: string): CognitionSign;
/**
 * **解绑**：把一条痕迹从本签下摘掉 —— **只减绑定，不删痕迹**。
 *
 * 痕迹本体归记忆层（`spec-cognition.md` §3「记忆管生死」）；本件**没有任何删除痕迹的入口**。
 * 解绑一条**没挂过**的 id ⇒ 抛并点名（缺即抛；不静默当成功）。
 */
export declare function unbindTrace(sign: CognitionSign, traceId: string): CognitionSign;
/**
 * **读取时取并集**：按签取出全部痕迹的读数，算 `R = 1 − ∏(1 − rᵢ)`（**复用 H85 的 `stackRetention`**）。
 *
 * - `readings`：`痕迹 id → 该痕迹的叠加输入`（`payload` ＋ `elapsedSeconds`）。本件**不建读数、不重算曲线**；
 * - **缺注入即抛**：签下某条 id 在 `readings` 里没有 ⇒ 抛并**点名该 traceId**（不当 0、不当 1）；
 * - 多给的（`readings` 里有、签下没有）**不参与**本签并集 —— 那是别的签的痕迹，不影响本签读数；
 * - 签下一条痕迹都没有 ⇒ 抛（空集合不是「保留 0」；空集语义不归本件定）。
 */
export declare function signRetention(sign: CognitionSign, params: RetentionParams, readings: ReadonlyMap<string, StackedTraceInput>): StackedRetentionReading;
/** 只要并集 `R` 的薄封装（同 `stackedRetentionOf` 的用意：不另写一遍式子）。 */
export declare function signRetentionOf(sign: CognitionSign, params: RetentionParams, readings: ReadonlyMap<string, StackedTraceInput>): number;
