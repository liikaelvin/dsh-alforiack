/**
 * core/derive/slim.ts —— **断面瘦身口径**：哪些是输入／状态（要存）、哪些是派生（只现算，不落盘）
 *
 * 依据 `app/reports/d6-init-audit.md` §8b（「真正该存的输入与状态」表）与 `app/scripts/check-registry.mjs`
 * 的 `droppable` 标记（`app/data/param-registry.json`：断面派生 53 条 `droppable=true`，唯一例外 `character.memory.count`）。
 *
 * - **派生块**（`DERIVED_SNAPSHOT_BLOCKS`）＝写侧**不落盘**、读侧由 `deriveSnapshotView` 现算补回；
 *   块内叶子逐条对应 A1 登记的 53 条（26＋9＋6＋5＋5＋`gaps`＋`pending`）。
 * - **输入／状态路径**（`INPUT_STATE_PATHS`）＝瘦身后**保留**的路径（含两处常量 `schema`／`preset.version`、
 *   数据件抄录 `preset.pending`）。
 * - 本件不做写入（写路径归 B2 的 `adapters/snapshot-entry.ts`／`draft-store.ts`）：只给「瘦身投影」「补回视图」
 *   「拍平成叶子路径」三个纯函数，供写侧与核验共用同一份清单（防两侧各写一份口径）。
 */
import { type SnapshotView, type SnapshotViewDeps, type SnapshotViewInputs } from './snapshot-view.js';
/** 派生路径（写侧不落盘）。**13 个块级路径 + 5 个 `character.proactive` 读数 + 5 个 `world` 字段 + 2 个顶层数组**。
 * `R2` 追加（原 11 条不改）：本轮**读数**也不落盘 —— 它们每轮重算，落盘只会让下一轮读到上一轮的旧数：
 * - `character.derived`：VAD 三量（读侧由情绪当前值现算，`snapshot-view.ts:derivedOfValues`）；
 * - `character.appraisal`：s5 评价六维（**要模型看本轮输入**才出得来 ⇒ 读侧不代算，缺就报缺）；
 * - `character.proactive.rate|timeLeg|emoLeg|at|reason`：主动表达率的**读数**（回合开始由 `proactiveStamp` 现算）。
 *   ⚠️ 同块下的 `character.proactive.settle` 是**状态**（区间结算：`lastRefreshAt`／`pendingEvents`／…），
 *   不在本清单里 ⇒ 照旧落盘（`adapters/entry-pipeline.ts:withSettleState`）。
 * 依据 `app/reports/d6-init-audit.md` §8b 与 `app/scripts/check-registry.mjs` 的 `droppable` 标记（`app/data/param-registry.json`）。 */
export declare const DERIVED_SNAPSHOT_BLOCKS: readonly string[];
/** **读侧视图能现算**的派生块（＝`deriveSnapshotView` 的产出；`derived-read.ts` 用它做清单自检）。
 *  由 `DERIVED_SNAPSHOT_BLOCKS` 减去 `NOT_RECOMPUTED_BY_VIEW` 得出 ⇒ 两侧不会各写一份清单。 */
export declare const VIEW_RECOMPUTED_BLOCKS: readonly string[];
/** 输入／状态路径（瘦身后保留；缺就不出现——本件**不补 0、不补 `{}`**）。 */
export declare const INPUT_STATE_PATHS: readonly string[];
/** 按路径取块（缺 ⇒ `undefined`；不做类型断言、不造值）。
 *  `derived-read.ts` 的读侧块自检也用这一份（清单与取块只有一处写法），故导出。 */
export declare function blockAt(raw: Record<string, unknown>, path: string): unknown;
/** 原始断面对象 ⇒ 现算输入（缺的字段**原样缺**，由 `deriveSnapshotView` 抛错点名，不默认）。 */
export declare function inputsOfSnapshot(raw: Record<string, unknown>): SnapshotViewInputs;
/** **瘦身投影**：只留输入／状态；被剔掉的派生路径逐条记在 `removed`（写侧与核验都要的读数）。 */
export declare function slimSnapshotOf(raw: Record<string, unknown>): {
    readonly slim: Record<string, unknown>;
    readonly removed: readonly string[];
};
/** 补回视图：输入／状态原样 ＋ 53 条派生现算（键序不保证与旧文件相同；值逐条相同由 `_tmp/b1/compare.mjs` 对账）。 */
export declare function applySnapshotView(raw: Record<string, unknown>, deps?: SnapshotViewDeps): Record<string, unknown>;
/** 拍平：视图 ⇒ **53 条叶子路径**（26＋9＋6＋5＋5＋`gaps`＋`pending`）＋各自的值，供逐字对账。 */
export declare function derivedLeafPaths(view: SnapshotView): readonly {
    readonly path: string;
    readonly value: unknown;
}[];
