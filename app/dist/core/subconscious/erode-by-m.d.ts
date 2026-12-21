/**
 * core/subconscious/erode-by-m.ts —— **按模糊度 `m` 的意群侵蚀**（按比例、整体作用；不删原文）
 *
 * ## 出处（逐条照 `team/spec-forgetting.md`）
 * - `:8`「细节存全文，按细节自身的性质算一个模糊度，按比例把它最不重要的意群替换成乱码」；
 * - `:53`「单位＝意群……**意群可以切细一点**」；`:54`「**按比例、整体作用**：意群按重要程度排序，
 *   **从最不重要的开始**，丢 `m` 那一份」；`:55`「替换为 `▓`，替换后原文仍在（只是读出来是乱码）」；
 * - `:57` 例：「我想吃冰激凌」→ 十分钟后剩下「冰激凌」，而不是「我」。
 *
 * ## 与既有件的关系（**复用，一行不改**）
 * - `▓` 字符：`./erode.ts:94` 的 `ERODE_CHAR`（＝`garble.ts` 的 `GARBLE_CHAR`，全仓只有一处定义）；
 * - 组内替换：`erode(groupText, 1)`（`./erode.ts:261`）——档序沿用既有的「先虚词后实词、人称与专名最后」；
 * - 可替换字数（分母）：`replaceableCountOf`（`./erode.ts:179`，＝非空白字数）；**预算与分母同一口径**。
 *
 * ## 重要度：**本件不自造评分**
 * 全仓没有「意群重要度」字段（`./model.ts:130-144` 的 `SenseGroup` 只有
 * `text/start/end/sentenceId/t/f/scopes`；`grep importance` 只命中评价六维 `appr_importance`）
 * ⇒ 丢序由**调用方注入**：`groups[].order` 升序＝最不重要在前，且必须构成 `0..N−1` 的**全序**
 * （重复／跳号／篡改顺序 ⇒ 抛）。本件只负责「按给的序丢」。
 *
 * ## 预算口径（**双口径都报，避免整数化差值被当成不符**）
 * - `budget = ceil(m × replaceableCountOf(text))`（整份文本的非空白字数）；
 * - 按 `order` 升序把**整组**换掉，累计替换字数 **≥ budget** 即停（整组丢，不切半组）；
 * - `charRatio = 已替换字数 ÷ replaceableCountOf(text)`；`groupRatio = 选中组数 ÷ 组数`；
 * - 因整组丢，`charRatio` 可以略超 `m`，超出量不超过「最后一组占全文可替换字数的比例」
 *   （仪器 `_tmp/h84/fg/selftest.mjs` 逐点打这两条界）。
 * - 未落在任何 `groups` 里的可替换字数一并报成 `uncoveredReplaceableCount`——
 *   若意群没盖满全文，`m=1` 也不会把全文换完；这条**如实暴露**，不靠断言掩盖。
 *
 * ## 纪律
 * - **纯函数**：不读时钟／环境／随机；入参不动；返回冻结新对象；同输入逐字同输出。
 * - **不删原文**：`original` 原样带回；产物与原文**等长**，未替换位置**逐字相同**（本件自己断言）。
 * - **不静默**：非串／`m` 越界／组表不合法／组内无可替换字 ⇒ 抛，不兜底、不夹取。
 * - **未接线**：不碰 `erode-settle.ts`／`turn-write.ts`／`due-settlement.ts`；产品链仍是 `1 − 可读度`
 *   （`./erode.ts:131`），`spec-forgetting.md:4` 的取代**尚未接线**（PLAN `E7`）。
 */
/**
 * 一个意群在**丢序**里的位置（本件不收「重要度评分」，只收全序）。
 * - `order`：`0..N−1` 的全序，**升序＝最不重要在前**（最先被换成 `▓`）；
 * - `start`／`end`：它在 `text` 里的偏移，左闭右开（与 `SenseGroup` 同口径）。
 */
export interface OpacityGroup {
    readonly order: number;
    readonly start: number;
    readonly end: number;
}
/** 一次按 `m` 的侵蚀结果（冻结；只报事实）。 */
export interface OpacityErosion {
    /** 侵蚀后的文本（被选中组的位置是 `▓`；其余位置与原文逐字相同）。 */
    readonly text: string;
    /** 原文（**原样保留**，不删）。 */
    readonly original: string;
    /** 本次用的模糊度（0–1）。 */
    readonly m: number;
    /** 被整组替换的组（按 `order` 升序）。 */
    readonly replacedGroupOrders: readonly number[];
    /** 被换成 `▓` 的字数。 */
    readonly replacedChars: number;
    /** 全文可替换字数（分母＝`replaceableCountOf(text)`）。 */
    readonly replaceableCount: number;
    /** 预算（`ceil(m × replaceableCount)`）——被替换字数的目标。 */
    readonly budget: number;
    /** `replacedChars ÷ replaceableCount`（整数化后的实测字数比）。 */
    readonly charRatio: number;
    /** 选中组数 ÷ 组数。 */
    readonly groupRatio: number;
    /** 没有任何意群覆盖的可替换字数（见头注：不盖满时 `m=1` 也不换完）。 */
    readonly uncoveredReplaceableCount: number;
}
/**
 * **按 `m` 侵蚀一份细节**（spec `:53-55`）：整份文本为一个细节，`groups` 是它的意群切分 ＋ 丢序。
 *
 * - `m=0` ⇒ `text` 与 `original` 逐字相同、无组被替换；
 * - `m=1` ⇒ 所有组被替换（未覆盖部分仍原样，见 `uncoveredReplaceableCount`）；
 * - `m` 增大 ⇒ 选中组数不减、替换字数不减（正是「从最不重要的开始，按比例」）。
 */
export declare function erodeByOpacity(input: unknown): OpacityErosion;
