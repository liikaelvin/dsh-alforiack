/**
 * core/subconscious/activation-stack.ts —— **激活＝叠加一条新细节（永不回拨）**
 *
 * ## 出处（逐条照 `team/spec-forgetting.md` §4）
 * - `:45`「**`m` 永不回拨**——一条细节写下后只会越来越模糊」；
 * - `:46`「激活 ⇒ **新增一条细节 ＋ 绑到同一个点**，**不修改旧细节的 `m`**」；
 * - `:47`「点的『覆盖』＝ 它绑着的**可读细节的并集**——旧的烂了新的补上」；
 * - `:51`「反复提一件事，原句照样烂，只是这件事有了别的说法」。
 *
 * ## 本件做的恰是什么
 * 1. 新细节走既有 `makeDetail`（`./model.ts:221`）校验，再 `storeAddDetail`（`:456`）入 `Store`；
 * 2. 把 `{ detailId }` 追加进目标点的 `bindings`——点用既有 `makeMemoryPoint`（`:334`）重建，
 *    再 `assertStore`（`:425`）整体复验（仓里**没有**「替换点」的导出，故此处构造新 `Store` 后立即断言形状，
 *    不改 `model.ts` 一行）；
 * 3. `m` **不落盘**（`Detail` 没有 `m` 字段）⇒「不回拨」只能以「旧细节的 `m` 重算前后相等」证：
 *    旧载荷表按引用原样带回，`retentionOf` 逐条复算，`before === after` 逐条断言。
 *
 * ## 诚实边界（不写成「无损失」）
 * - 「`m` 重算相等」是**必要条件**，不是充分证明：它只证明本函数没把新输入喂进旧细节的算式；
 *   「旧细节逐字段不变」由 `unchangedDetailIds`（新旧 `Store` 逐条比对）另行断言。
 * - 覆盖读数里的「可读」**复用既有定义** `readStateOfText`（`./read-state.ts`，以字为准：
 *   一个可读字都没有＝读不出）；本件**不设新阈值**。
 * - 本件**不接产品链**：不碰 `erode-settle.ts`／`turn-write.ts`／`due-settlement.ts`／`pipeline.ts`。
 */
import type { RetentionParams } from '../numeric/retention-curve.js';
import type { DetailForgettingPayload } from './detail-forgetting-payload.js';
import { type Detail, type MemoryBinding, type Store } from './model.js';
/** 一个点绑着的细节的可读数（spec `:47`「覆盖＝可读细节的并集」）。 */
export interface Coverage {
    /** 绑着的细节条数。 */
    readonly total: number;
    /** 其中「不是读不出」的条数（`readStateOfText(原文) !== 'unreadable'`）。 */
    readonly readable: number;
    /** 其中「读不出」的条数。 */
    readonly unreadable: number;
    /** 绑着的细节 id（按 `bindings` 顺序）。 */
    readonly detailIds: readonly string[];
}
/**
 * 一个点当前的覆盖读数。
 * - 绑到**细节**（`{ detailId }`）的算作覆盖；绑到**下层点**（`{ pointId }`）的不在此计数（那是下层的事）；
 * - 「可读」按**原文**判（`readStateOfText`）——细节的原文不因侵蚀而改写（侵蚀只产出 `▓` 文本，不改 `Detail.text`）；
 * - 细节 id 在 `Store.details` 里找不到 ⇒ 抛（不静默当成不可读）。
 */
export declare function coverageOf(store: Store, pointId: string): Coverage;
/**
 * 〔H170〕**被覆盖细节的名册**：被 **≥1 个记忆点**以 `{ detailId }` 直接绑定的细节 id 集合。
 *
 * 这是所有者裁定②的「被覆盖」定义在本仓的**唯一落地读法**（`core/numeric/retention-curve.ts:COVER_FLOOR_RULING`）：
 * `L = 被覆盖 ? coveredFloor : uncoveredFloor`。点被撤除／消散 ⇒ 该细节不在名册里 ⇒ 下界回到 `uncoveredFloor`
 * （每次现算、**不缓存**，这正是「点撤除即回落」的前提）。
 * 绑到下层点（`{ pointId }`）的**不计**：覆盖只认直接把这条细节绑住的点。
 */
export declare function coveredDetailIdsOf(store: Store): ReadonlySet<string>;
/** 一次激活叠加的入参。 */
export interface ActivationStackInput {
    /** 激活前的 `Store`（**不被修改**）。 */
    readonly store: Store;
    /** 要绑到的记忆点（同一个点）。 */
    readonly pointId: string;
    /** 新增的那条细节（原文；`m` 不落盘）。 */
    readonly detail: Detail;
    /** 新细节自己的遗忘载荷（`payload.detailId` 必须等于 `detail.id`）。 */
    readonly payload: DetailForgettingPayload;
    /** **旧细节的载荷表**（只读传入；本件按引用原样带回，绝不改）。 */
    readonly previousPayloads: readonly DetailForgettingPayload[];
    /** 曲线参数（调用方注入；见 `core/numeric/retention-curve.ts` 的登记表）。 */
    readonly params: RetentionParams;
    /** 取某条细节的龄期（秒；由调用方给时钟，本件不读时钟）。 */
    readonly elapsedSecondsOf: (detailId: string) => number;
}
/** 一次激活叠加的结果（冻结；`mBefore`／`mAfter` 是**旧细节**的重算读数）。 */
export interface ActivationStack {
    /** 叠加后的新 `Store`（入参 `store` 不动）。 */
    readonly store: Store;
    /** 新追加的绑定。 */
    readonly binding: MemoryBinding;
    /** 旧载荷表（**原引用**带回——引用相同即证明本件没重建/改写它）。 */
    readonly previousPayloads: readonly DetailForgettingPayload[];
    /** 激活前后的覆盖读数。 */
    readonly coverageBefore: Coverage;
    readonly coverageAfter: Coverage;
    /** 除新细节外、逐字段与旧 `Store` 相同的细节 id（旧细节不变的名册）。 */
    readonly unchangedDetailIds: readonly string[];
    /** 旧细节的 `m`（激活前重算）。 */
    readonly mBefore: Readonly<Record<string, number>>;
    /** 旧细节的 `m`（激活后、用同一份旧载荷表再算一次）。 */
    readonly mAfter: Readonly<Record<string, number>>;
}
/**
 * **激活＝新增一条细节 ＋ 绑到同一个点**（spec §4）。
 *
 * 前置（任一不满足 ⇒ 抛，不兜底）：
 * - 目标点存在；
 * - `detail.id` 不在 `Store.details` 里（**撞库即抛**，不覆盖）；
 * - `payload.detailId === detail.id`；`previousPayloads` 里不得有新细节（新细节不是「旧载荷」）；
 * - 该点还没绑过这条细节（重复绑定即抛）。
 *
 * 结果里断言（不满足 ⇒ 抛）：
 * - 除新细节外，所有旧细节**逐字段不变**（`unchangedDetailIds` 列名册）；
 * - 旧细节的 `m` 重算前后**相等**（`mBefore[id] === mAfter[id]`）——spec `:45`「永不回拨」；
 * - 点的**覆盖数**按可读细节条数恰好 +1（新细节原文有可读字时）。
 */
export declare function appendActivationDetail(input: ActivationStackInput): ActivationStack;
