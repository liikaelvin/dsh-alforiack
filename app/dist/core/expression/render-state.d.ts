/**
 * core/expression/render-state.ts —— **表达层渲染原型：纯函数 `renderState`**
 *
 * 出处：run R06 派单（规则六条定死）＋ `team/spec-expression-banding.md` §三/§四。
 * **原型件**：只做纯函数与样例，**不改产品接线**（不进 `/turn`、不进 prompt）。
 *
 * ## 六条规则（逐字实现，改动须改本节）
 * ```
 * ① 过滤：|值−0.5| < 0.05 的维视为「贴中性」，不渲染
 * ② 排序：按 |值−0.5| 降序；并列时负面维优先
 * ③ 逐维渲染：取该维该档的一句（9 档表，见 band-table.ts）
 * ④ 合成：排序后相邻两维「一正一负且都高（档≥6）」⇒ 合成一句（**不加连接词**，强的在前）
 * ⑤ 变化：Δ 超冲击阈（|Δ|≥0.5）⇒ 该维句子前加「突然」；普通变化（0.2–0.5）**不加词**（R11 裁定）
 * ⑥ 输出：按顺序的句子序列；全部贴中性 ⇒ 一句「她现在很平」
 * ```
 *
 * ## 两处口径要写明（免得把「没做」当「做了」）
 * - **只渲染四维**：文案表只有喜／怒／厌／怕（`band-table.ts`）。`levels` 里其余六维**被跳过**，
 *   不猜档、不补词 ⇒ 调用方要自己核「这一轮少句是不是因为没表」。
 * - **变化只并入已渲染的维**：某维被①过滤掉时它没有句子，Δ 再大也不单独成句（规则⑤说的
 *   「并入该维句子」以存在该句为前提）。
 * - **「转折词起头」已作废（R11）**：所有者裁定合成句**不加任何连接词**，
 *   合成句形如 `强度A＋名A，强度B＋名B。`（强的在前），不再有「可／又」起头。
 */
import type { Emotion10Dim } from '../emotion10.js';
import { type Band, type RenderDim } from './band-table.js';
/** 输入：十维情绪值（0–1）＋ 可选的本轮变化 Δ（逐维）。未给的维按「没有这一维」处理。 */
export interface RenderStateInput {
    readonly levels: Readonly<Partial<Record<Emotion10Dim, number>>>;
    readonly deltas?: Readonly<Partial<Record<Emotion10Dim, number>>>;
}
/** 排序后的一维：维 id、档号、该档那一句（含变化并入后的形态）。 */
export interface RenderEntry {
    readonly dim: RenderDim;
    readonly band: Band;
    readonly sentence: string;
}
/** 输出：按顺序的句子序列 ＋ 逐维明细（合成句在 `lines` 里，`ordered` 保持逐维原样）。 */
export interface RenderStateResult {
    readonly lines: string[];
    readonly ordered: RenderEntry[];
}
/** 全部贴中性时的那一句（规则⑥）。 */
export declare const FLAT_LINE = "\u4F60\u6B64\u523B\u5F88\u5E73\u9759\u3002";
/**
 * 渲染：`levels`（十维，0–1）＋ `deltas`（可选，逐维 Δ）⇒ 按顺序的句子。
 * 纯函数：无 I/O、无随机、无时钟；同输入逐字同输出。
 */
export declare function renderState(input: RenderStateInput): RenderStateResult;
