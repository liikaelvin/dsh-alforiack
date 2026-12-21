/**
 * core/subconscious/detail-m-erosion.ts —— **读侧按模糊度 `m` 出文本**（`fw` 的 F-b 支路；默认关）
 *
 * ## 出处（逐条，不新造）
 * - `team/spec-forgetting.md:8`「细节存全文，按细节自身的性质算一个模糊度，**按比例**把它最不重要的意群
 *   替换成乱码」——`m` 算在**细节**上（`Detail`），作用单位是**意群**（`:53-55`）；
 * - `:13-16` `保留率 = 曲线(龄期) × 情绪调制 × 激活叠加`、`m = 1 − 保留率`：曲线本体**不在本件**，
 *   本件只调 `core/numeric/retention-curve.ts` 的 `requireRetentionParams`／`retentionOf`（不复制式子）；
 * - `:39-49` 激活＝**新增一条细节绑同一点**，**不改旧细节的 `m`** ⇒ 本件是纯函数，没有写口；
 * - 载荷三项（`weight`／`shock`／`consolidationLevel`）来自**入库时写下的** `Detail.forgetting`
 *   （`./model.ts` 的可选键，`./ingest.ts` 的 `IngestRequest.forgetting` 注入），情绪标签取 `Detail.emotionTags`
 *   （H19 路径写）；**缺任何一格即抛**，不代拟。
 *
 * ## 与既有产品路的关系（**默认关，原路逐字不变**）
 * 产品链当前的侵蚀是**可读度台账 `f` 按字换 `▓`**（`./recall.ts:detailViewOf` → `erodeByReadable`）。
 * 本件是**并列的第二条支路**：只有 `RecallRequest.mErosion` 注入时，`detailViewOf` 才把这一条细节交给本件；
 * 不注入 ⇒ 一个字节都不变（`PLAN-run-mw0s540j-2z6c.md` D6）。本件**不读也不改**台账 `f`。
 *
 * ## 丢序：**本件不自造「意群重要度」**
 * 全仓没有意群重要度字段（`./model.ts` 的 `SenseGroup` 只有 `text/start/end/sentenceId/t/f/scopes`；
 * `./erode-by-m.ts:15-19` 已同样申报）⇒ 丢序由**调用方注入**：`order` 是意群键（`sentenceId@start`）
 * 的**全序**，升序＝最不重要在前；不是该细节全部意群的一个排列 ⇒ 抛（不兜底、不补齐）。
 *
 * ## 纪律
 * - **纯函数**：不读时钟／环境／随机；`elapsedSeconds`（龄期）由调用方给；
 * - **不删原文**：产物与原文等长、未丢位置逐字相同（`erodeByOpacity` 已自证，本件再验「逐意群切片拼得回产物」）；
 * - **不静默**：缺载荷／缺情绪标签／缺意群／丢序不合法／参数缺项，一律抛并**点名**。
 */
import { type RetentionParams } from '../numeric/retention-curve.js';
import { type Detail, type SenseGroup } from './model.js';
import type { RecallDetailView } from './recall.js';
/**
 * 一次「按 `m` 出文本」的输入（全部由调用方给；本件不取默认值）：
 * - `detail`：要渲染的细节（**必须**带 `forgetting` 与 `emotionTags`）；
 * - `senseGroups`：该细节的全部意群（`SenseGroup`；本件校验归属／偏移／原文，不用别的口径）；
 * - `params`：曲线六参数（`RETENTION_PARAM_PENDING` 六项；**产品链一个数都没有** ⇒ 只能注入）；
 * - `elapsedSeconds`：该细节的龄期（秒，有限且 ≥ 0；时钟由调用方给）；
 * - `order`：丢序（意群键全序，升序＝最不重要在前）；
 * - `emotionStrength`：该细节**当时情绪强度**（有限数；〔H137〕P0 修复——载荷严格键集
 *   `detail-forgetting-payload.ts` 自 H136 起含 `emotionStrength`，构造载荷必须给这一格。
 *   来源＝调用方注入的 `emotionStrengthOf(detailId)`（`recall.ts` 的 `RecallMErosion`）；
 *   **缺注入或非有限数 ⇒ 抛并点名，不按 0 顶、不默认「无情绪」**。不新增落盘字段，
 *   「强度该存哪」属所有者裁定（PLAN §6 R-1））。
 * - `covered`：〔H170〕**该细节是否被覆盖**（被 ≥1 个记忆点绑定；由调用方按 `Store` 现算，
 *   `recall.ts:RecallMErosion.coveredOf`）。喂遗忘下界二分 `L = covered ? coveredFloor : uncoveredFloor`；
 *   **缺注入／非布尔 ⇒ 抛**，不按 `false` 顶。
 */
export interface DetailMInput {
    readonly detail: Detail;
    readonly senseGroups: readonly SenseGroup[];
    readonly params: RetentionParams;
    readonly elapsedSeconds: number;
    readonly order: readonly string[];
    readonly emotionStrength: number;
    readonly covered: boolean;
}
/** 本次 `m` 支路的读数（供核验方复算；`m`／`τ`／保留率都来自 `retention-curve.ts`）。 */
export interface DetailMReading {
    /** 模糊度 `m = 1 − 保留率`（0–1）。 */
    readonly m: number;
    /** 保留率（0–1，下界＝`floor`）。 */
    readonly retention: number;
    /** 〔H170〕本次用的下界 `L`（`covered ? coveredFloor : uncoveredFloor`；供核验方复算）。 */
    readonly floor: number;
    /** 〔H170〕本次的覆盖事实（是否被 ≥1 个记忆点绑定）。 */
    readonly covered: boolean;
    /** 本次用的 `τ`（秒）。 */
    readonly tauSeconds: number;
    /** 被换成 `▓` 的字数。 */
    readonly replacedChars: number;
    /** 全文可替换字数（分母）。 */
    readonly replaceableCount: number;
    /** 被整组丢掉的组序（升序＝最不重要在前）。 */
    readonly replacedGroupOrders: readonly number[];
    /** 被丢掉的意群键（与 `replacedGroupOrders` 同序）。 */
    readonly expiredSenseKeys: readonly string[];
}
/**
 * **按 `m` 渲染一条细节**（返回与 `recall.ts` 原路同形的 `RecallDetailView`，另带 `path`／`mReading`）。
 *
 * - `m` 由 `retentionOf({params, payload, elapsedSeconds})` 现算（**不存 `m`**：本件没有写口）；
 * - 丢的是**最不重要的意群**，按 `ceil(m × 可替换字数)` 的预算整组丢（`./erode-by-m.ts`）；
 * - 每条意群的读出文本＝**从侵蚀产物切片**（不是另算一遍），拼回去不逐字等于产物即抛；
 * - `readable`：`m` 支路按**整组丢**，故只取 `0`（该组已无可读字）或 `1`——判据是文本（`hasReadableChar`），
 *   不是台账（台账 `f` 本件不读，见头注）。
 */
export declare function detailMViewOf(input: DetailMInput): RecallDetailView;
