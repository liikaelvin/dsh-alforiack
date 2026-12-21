export declare const APPROVED_STAGE3_FILE = "app/data/approved-values-stage3.json";
/** 记忆数值层的已批表（`A_min`／`span` 等；缺的两项见 `memoryFeedGap`）。 */
export declare const APPROVED_MEMORY_FILE = "app/data/approved-values-memory.json";
/** 情绪十维的权威 id 前缀（参数表 #10–#19）与其槽位数（每类 29 槽里占 10 槽）。 */
export declare const EMO_PREFIX = "emo_";
export declare const EMO_SLOT_COUNT = 10;
/** 十维静息／区间 ＋ 十维衰减率 ＋ β／k（＝`PipelineSnapshot.emotion` 的全部字段）。 */
export interface FeedEmotion {
    readonly current: Readonly<Record<string, number>>;
    readonly resting: Readonly<Record<string, number>>;
    readonly bounds: Readonly<Record<string, readonly [number, number]>>;
    readonly decayRate: Readonly<Record<string, number>>;
    readonly beta: number;
    readonly gain: number;
}
/** 一次递参的全部结果：能给的就给，给不出的逐条进 `gaps`（供入口原样打印）。 */
export interface FeedParams {
    readonly emotion?: FeedEmotion;
    readonly gaps: readonly string[];
}
/** 已批标量表：`id → value`（非有限数的条目当作不存在）。`w3`：导出给断面预设路（`preset-feed.ts`）共用同一份读数。 */
export declare function approvedValues(file: string): Map<string, number>;
/** 记忆写（段 8）：`A_min`／`span` 能从已批记忆表读到，但**编码三输入里的两项无来源**
 *  （情感强度 0–10 未载／`cache_attention` 所有者未定）⇒ 不建 `memory` 段，只把缺项名明示。 */
export declare function memoryFeedGap(file?: string): string;
