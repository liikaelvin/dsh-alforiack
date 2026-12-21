/**
 * core/subconscious/sleep-third-layer.ts —— H92·sl「整理·第三层」：多个**关联性强的老资历**浓缩成一个
 *
 * ## 口径出处（不新造）
 * - `team/spec-memory-revision-01.md` §6.2 第三行：「**三层**：**不能想说长就长**：必须是
 *   **多个关联性强的老资历**，才能**浓缩成一个**。」§7 所有者原话：「第三层的记忆点不能说长就长了，
 *   得是多个关联性强的老资历可以浓缩成一个。」
 * - 「合并文本＝原文按出现顺序拼接、不重写、不生成」：`team/memory-v2-structure.md` §十二.2
 *   ⇒ 直接复用 `layers.ts:mergeTextInAppearanceOrder`（唯一实现，本件不复制）。
 * - 「关联性强」的字面判据：复用 `layers.ts:touchpointLinked`（触点说法互为子串）；
 *   新点触点集＝成员触点并集（`layers.ts:unionTouchpoints`）。**不新写相似度／词干化／同义词表**。
 *
 * ## 「老资历」与「多个」的数值线**文档未载**（必注入，缺即抛）
 * - 设计件只给定性（「老」「多个关联性强」「浓缩成一个」），**没有任何数字**；
 *   `spec-memory-revision-01.md` §6 也没给「看见多少次算老」「几个算多个」。
 *   ⇒ 本件只认注入：`minSeenCount`（老资历：点被看见次数下界）与 `minMembers`（一组至少几个）。
 *   缺项／非法（含 `minMembers < 2`）⇒ 抛并点名（体例同 `sleep-rhythm.ts` 的待定登记）。
 *
 * ## 做法（纯函数；只新建「承载点」，**不删任何点**）
 * 1. 候选＝`level === 'concept'` 且 `seenCount ≥ minSeenCount` 的点（「老资历」）；
 * 2. 候选之间按 `touchpointLinked` 连边 ⇒ **连通分量**（顺序＝`Store.points` 出现序，不排序）；
 * 3. 分量成员数 ≥ `minMembers` ⇒ **浓缩成一个承载点**：
 *    - 绑定＝成员（概念点）各自绑的**整句层点**之并（出现序去重）——层约束仍是「概念只绑整句」（`assertLayerBindings`）；
 *    - 文本＝这些整句层点原文按出现序**机械拼接**（`mergeTextInAppearanceOrder`，不生成）；
 *    - 触点＝成员触点并集（`unionTouchpoints`）；
 *    - id＝`layerPointIdOf('concept', 整句层成员)`（由成员决定 ⇒ 幂等）；
 *    - 该 id 已在库 ⇒ 结局 `exists`（**不新建**，幂等）。
 *
 * ## 未做（如实申报；见报告「本条未做的」）
 * - **成员点不删**：「浓缩成一个」在本仓落成**一个承载点**，不删成员。理由两条，都不属本件可自裁：
 *   ① 仓内只有三层（`layers.ts:LAYER_LEVELS`），`assertLayerBindings` 只许「概念绑整句」⇒ 造不出第四层；
 *   ② 判据①要求「一次长睡眠后概念数**不变或上升**」，删成员会把概念数拉低。
 *   **删除语义属所有者裁定**（本件不自证「无损失」）。
 * - **不搬计数**：承载点 `hitCount/seenCount` 从 `0` 起、`lastLitAt = null`（没有「搬多少」的依据）；
 *   副作用：它是「老资历」的反面，下次睡眠**不会**被再浓缩一次（本件不当成缺陷，如实登记）。
 * - **组大小恰 2 时多半是空操作**：二轮的「对点」id 也是 `layerPointIdOf('concept', 那两位整句点)`，
 *   两者同 id ⇒ `exists` ⇒ 不新建。第三层真正起作用的场景是 **≥ 3 个成员**。
 */
import { type Store } from './model.js';
/** 第三层的两条待定线（**只有 id／原因／出处／注入形式，一个数值都不落**）。 */
export interface ThirdLayerPendingSpec {
    readonly id: string;
    readonly name: string;
    readonly reason: string;
    readonly source: string;
    readonly injectedAs: string;
}
export declare const THIRD_LAYER_PENDING: readonly ThirdLayerPendingSpec[];
export declare const THIRD_LAYER_PENDING_IDS: readonly string[];
/** 第三层浓缩的注入参数（两格都必填，缺 ⇒ 抛）。 */
export interface ThirdLayerParams {
    /** 「老资历」：点的 `seenCount` 下界（含）。 */
    readonly minSeenCount: number;
    /** 「多个」：一组至少几个老资历才允许浓缩成一个（≥ 2）。 */
    readonly minMembers: number;
}
/** 断言注入参数；缺／非法 ⇒ 抛并**点名是哪一格**（先点名，再查多键）。 */
export declare function assertThirdLayerParams(value: unknown): asserts value is ThirdLayerParams;
/** 一个被浓缩出来的承载点的读数（外部仪器可用成员与原文独立复算）。 */
export interface ThirdLayerCondenseRead {
    /** 参与这一组的老资历概念点（顺序＝`Store.points` 出现序）。 */
    readonly memberPointIds: readonly string[];
    /** 承载点 id（`layerPointIdOf('concept', 整句层成员)` 派生；`exists` 时是库里真有的那个）。 */
    readonly carrierPointId: string;
    readonly created: boolean;
    readonly reason: 'created' | 'exists';
    /** 承载点文本（＝整句层成员原文按出现序拼接；逐字可复算）。 */
    readonly text: string;
    /** 承载点触点集（＝成员触点并集）。 */
    readonly touchpoints: readonly string[];
    /** 承载点绑的整句层点（出现序、去重）。 */
    readonly sentenceMemberIds: readonly string[];
}
/** 过关前被挡掉多少（只计数，不逐条留痕：量级是概念点数的平方）。 */
export interface ThirdLayerSkipped {
    readonly conceptPointCount: number;
    readonly nonSeniorCount: number;
    readonly withoutTouchpointsCount: number;
    readonly candidateCount: number;
    readonly componentCount: number;
    readonly belowMinMembersComponents: number;
    readonly belowMinMembersPoints: number;
    readonly alreadyCarriedGroups: number;
}
/** 一次浓缩的结果（**新 `Store`**；入参一个字段都不改）。 */
export interface ThirdLayerResult {
    readonly store: Store;
    readonly condensed: readonly ThirdLayerCondenseRead[];
    readonly skipped: ThirdLayerSkipped;
}
/**
 * **第三层：多个关联性强的老资历 ⇒ 浓缩成一个承载点**（纯函数；只新建承载点，不删任何点）。
 *
 * 判据与做法逐条见文件头；`minSeenCount`／`minMembers` 只认注入（缺 ⇒ 抛）。
 */
export declare function condenseThirdLayer(store: Store, params: ThirdLayerParams): ThirdLayerResult;
/** 第三层结果的紧凑读数（写进 `sleep-settle` 与回合末读数；不含整份 `Store`）。 */
export interface ThirdLayerReading {
    readonly condensed: readonly ThirdLayerCondenseRead[];
    readonly createdCount: number;
    readonly skipped: ThirdLayerSkipped;
}
/** 由结果取紧凑读数（唯一一处换算，避免调用方各写一套）。 */
export declare function thirdLayerReadingOf(result: ThirdLayerResult): ThirdLayerReading;
