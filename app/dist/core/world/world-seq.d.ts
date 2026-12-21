/**
 * core/world/world-seq.ts —— **`world_seq` 单调递增序号 ＋ 「序号更大者＝新的」**（`世界系统.md` §2.6 L241–L252）
 *
 * 依据（逐字）：
 * - L243「世界事件带「单调递增序号」world_seq」
 * - L246「├─ 取出序号更大的事件 → 新的」
 * - L248「└─ 写回 cache_world_cursor = 当前最大序号」
 * - L254 表行「| **`cache_world_cursor`** | **缓存数据(她这一侧)** | **感知层**读取时更新 |」
 *   ⇒ **写者＝感知层，存放处＝缓存**（不是世界内部状态）
 *   ⇒ 本件只落**世界侧的纯判定**（序号守卫 ＋ 「哪些是新的」），**不落任何写回、不落任何缓存字段**。
 * - L274「`cache_attention` 决定她注意到什么」⇒ 「注意到的」过滤**不在本件**（属感知层＋缓存）。
 *
 * 零数值：序号原点常数**未载** ⇒ 本件只要求「整数、≥0」，「未读过」由调用方用 `null` 表示。
 * 落点边界：`world_seq` 作为**字段**挂在 `WorldObservation`（`app/src/types/world.ts`）**不属本单写域** ⇒ 本件只落判定。
 */
/** 这条处置的一句出处（L243 逐字）。 */
export declare const WORLD_SEQ_RULE = "\u4E16\u754C\u4E8B\u4EF6\u5E26\u300C\u5355\u8C03\u9012\u589E\u5E8F\u53F7\u300Dworld_seq";
/** **「单调递增序号」守卫**（L243）：非空（R9）、逐个整数 ≥0、**严格递增**（并列即真抛）。 */
export declare function assertMonotonicWorldSeq(seqs: readonly number[]): void;
/** **「取出序号更大的事件 → 新的」**（L246）；`cursor === null` ＝ 调用方声明「未读过」。 */
export declare function newerThanCursor(cursor: number | null, seqs: readonly number[]): readonly number[];
/** **「写回 cache_world_cursor = 当前最大序号」**（L248）——只算值，**写回本身不在本件**。 */
export declare function maxWorldSeq(seqs: readonly number[]): number;
