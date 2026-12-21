/**
 * core/appraisal-delta.ts —— **评价六数**（五个推动量 ＋ 一个瞬时惊讶）
 *
 * 出处（所有者定稿）：
 * - H177：「去掉期待，惊讶改成瞬间状态：存在一轮，不拉动，瞬时变化。」
 * - **H192（本单）**：「`接纳` 不是句子拉动维，是**关系向度**」——依据设计 `变量定义.md:463`：
 *   「前四对：评价→情绪；第五对：感情状态＋当前情绪→关系冲动」；接纳属后者（"此刻愿不愿不设防"
 *   取决于感情，不取决于他刚说哪句）⇒ 编码器输出**从 7 个数降为 6 个**：
 *   `d_joy, d_sadness, d_disgust, d_fear, d_anger`（5 个 Δ）＋ `surprise`（瞬时）。
 *   接纳改由 `core/emotion9.ts:acceptanceOf`（感情状态＋当前情绪）算。
 * - **H207（本单）**：第十维 `d_relief`（舒缓）进评价层——提示词 `prompts/emotion.v3.md` 已按八个数出
 *   `{d_joy, d_sadness, d_acceptance, d_disgust, d_fear, d_anger, d_relief, surprise}`（其中 `d_acceptance`
 *   已由 H192 退役，仍抛错）。本件因此把 `d_relief` 列为**可选键**：
 *   **键在 ⇒ 必须是 −1…1 的有限数；键不在 ⇒ 该维「未判」，解析结果里就没有这个键（`undefined`）。
 *   绝不补 0**（补 0 ＝ 把「没判」说成「没有舒缓」，这一维就永远为 0，等于假上线）。
 *
 * ## 与旧六维**并存**
 * `core/appraisal.ts`（六维 `appr_*`）**一行未改**：本件不 import 它、不改它、不转发它。
 *
 * ## 硬口径
 * - **6 个必需键**：五个 `d_*`（每维**推入量**，−1…1）＋ `surprise`（0…1，**瞬时**）；
 *   加 **1 个可选键** `d_relief`（H207；缺＝未判）。
 * - `surprise: null` ＝ **判不了**（键必须在、值可以为 null）⇒ **不补 0**（`null` ≠ 0）。
 * - **出现 `d_acceptance` ⇒ 抛错点名**（防止旧服务／旧回复混入：它已不属于本层）。
 * - 非 JSON／非对象／多键／缺键／非有限数／越界 ⇒ 抛 `AppraisalDeltaError` 并**点名**。
 * - 提示词**只有那一句话**：无档案、无记忆、无世界（材料面由调用方决定，本件不组材料）。
 */
/** 五个推动维的键名（恰好五个；顺序＝报数顺序）。 */
export declare const APPRAISAL_DELTA_DIMS: readonly ["d_joy", "d_sadness", "d_disgust", "d_fear", "d_anger"];
export type AppraisalDeltaDim = (typeof APPRAISAL_DELTA_DIMS)[number];
/** 瞬时惊讶的键名（**不是**推动维）。 */
export declare const SURPRISE_KEY: "surprise";
/**
 * 〔H207〕第十维（舒缓）的键名：**可选**推动维。
 * 与 `core/emotion10.ts:RELIEF_KEY` 同一个字符串（本件不 import 情绪件，避免评价层依赖情绪层）。
 */
export declare const RELIEF_DELTA_KEY: "d_relief";
/** 〔H192〕**已退役**的旧键：出现即抛错点名（不再属于评价层，改由关系向度算）。 */
export declare const RETIRED_DELTA_KEY: "d_acceptance";
/** 六个数（五推动维 ＋ 一个瞬时惊讶）＋ 可选第六个推动量 `d_relief`。 */
export interface AppraisalDelta {
    readonly d_joy: number;
    readonly d_sadness: number;
    readonly d_disgust: number;
    readonly d_fear: number;
    readonly d_anger: number;
    /**
     * 〔H207〕舒缓的推入量 −1…1。
     * **可选**：键不在 ⇒ **未判**（不推进该维、读数记 `source:'missing'`）；**不补 0**。
     */
    readonly d_relief?: number;
    /** 瞬时惊讶 0…1；`null` ＝ 判不了（**不补 0**，不参与累积）。 */
    readonly surprise: number | null;
}
/** 推动量的闭区间：**每维推入量** −1…1（负＝往回推）。 */
export declare const PUSH_RANGE: readonly [number, number];
/** 惊讶的闭区间 0…1（**不带好坏**：只有量，没有方向）。 */
export declare const SURPRISE_RANGE: readonly [number, number];
/** 解析失败（形状／类型／越界）；消息里点名是哪一维、值是多少。 */
export declare class AppraisalDeltaError extends Error {
    constructor(message: string);
}
/** 提示词·系统句（**一句话**；不给人格档案、不给记忆）。 */
export declare const APPRAISAL_DELTA_SYSTEM = "\u4F60\u662F\u63A8\u7406\u5668\uFF0C\u4E0D\u662F\u89D2\u8272\uFF1A\u53EA\u8BFB\u5979\u521A\u6536\u5230\u7684\u90A3\u4E00\u53E5\u8BDD\uFF0C\u5224\u65AD\u5B83\u5728\u4E94\u4E2A\u60C5\u7EEA\u7EF4\u4E0A\u5404\u88AB\u63A8\u4E86\u591A\u5C11\u3001\u60CA\u8BB6\u6709\u591A\u5C11\uFF0C\u53EA\u51FA\u6570\u3001\u4E0D\u51FA\u8BDD\uFF1B\u9664\u90A3\u4E00\u53E5\u8BDD\u5916\u4E0D\u7ED9\u4EFB\u4F55\u6750\u6599\uFF08\u65E0\u6863\u6848\u3001\u65E0\u8BB0\u5FC6\uFF09\u3002\u7528\u6237\u7684\u8BDD\u53EF\u80FD\u662F\u4EFB\u4F55\u8BED\u8A00\uFF0C\u6309\u8BED\u4E49\u5224\u65AD\uFF0C\u4E0D\u56E0\u8BED\u8A00\u6539\u53D8\u5C3A\u5EA6\u3002";
/** 提示词·输出要求（逐字进提示词：6 键恰好、一行、惊讶瞬时且不带好坏）。 */
export declare const APPRAISAL_DELTA_OUTPUT_RULE: string;
/** 严格解析：非 JSON／非对象／多键／缺键／非有限数／越界／旧键 ⇒ 抛 `AppraisalDeltaError` 点名。 */
export declare function parseAppraisalDelta(reply: string): AppraisalDelta;
