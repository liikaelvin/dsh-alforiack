/**
 * core/world/update-order.ts —— `世界系统.md` §八「更新顺序五步」的可判形态（C 类第 6 条 / `partial-6`）
 * `source` ＝本步原句所占全部行（含子项行）。出处：资产 L631–L654（主表锚记 `L631~L653`，而 Step 5 在 L654 ⇒ 主表区间漏末行，如实记）。
 * 纪律：`quote` 须**逐字连续**取自 `source` 所列某一行（不许跨行拼资产没有的标点）；读／写面每项自带 `Anchor{name,source}`，
 * 名字须在该行逐字出现，**原句未载 ⇒ 空数组，不代填**。只登记顺序／归属／读写面与出处，不取任何数值。
 */
export type UpdateOrderOwner = '感知层' | '人格系统' | '模型';
export interface Anchor {
    readonly name: string;
    readonly source: string;
}
export interface UpdateStep {
    readonly step: 1 | 2 | 3 | 4 | 5;
    readonly owner: UpdateOrderOwner;
    readonly reads: readonly Anchor[];
    readonly writes: readonly Anchor[];
    readonly quote: string;
    readonly source: readonly string[];
}
export declare const WORLD_LAYER: {
    readonly pure: true;
    readonly zeroToken: true;
    readonly source: "L634";
};
/** Step 3 四产出（L651 同行连续逐字）＋ 写回项（L652 单列，不并入引文；L634 世界层纯函数零 token）。 */
export declare const STEP3_OUTPUTS: readonly ["环境描述", "调制信号", "时间感知", "注意到的变化"];
export declare const STEP3_WRITEBACK: Anchor;
/** Step 2 两项读面（L648「只有两项」；L649／L650 各一项）＋步数（L644「对话发生时：」＋L645–L654 Step 1..5）；五步名册见下。 */
export declare const STEP2_READS: readonly Anchor[];
export declare const UPDATE_STEP_COUNT = 5;
/** `reads`／`writes` 空 ＝ 原句未载该面 ⇒ **不代填**。 */
export declare const UPDATE_ORDER: readonly UpdateStep[];
export declare function updateOrderViolations(steps: readonly UpdateStep[], world?: {
    readonly pure: boolean;
    readonly zeroToken: boolean;
}): string[];
export declare function assertUpdateOrder(steps?: readonly UpdateStep[], world?: {
    readonly pure: boolean;
    readonly zeroToken: boolean;
}): void;
export interface SeqEvent {
    readonly seq: number;
    readonly kind: string;
}
/** Step 1 上半：`世界事件序号 > cache_world_cursor → 新的`（L646）。 */
export declare function freshEvents<T extends SeqEvent>(events: readonly T[], cursor: number): T[];
/** Step 1 下半：按 `cache_attention` 过滤 ⇒ 注意到的（L647）。**空集合法**（L123「若无则空」／L270「她今天没有抬头」）；白名单**未给** ⇒ 抛不代填。 */
export declare function noticedEvents<T extends SeqEvent>(events: readonly T[], attentionWhitelist?: readonly string[]): T[];
