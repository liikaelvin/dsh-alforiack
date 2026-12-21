/**
 * core/derive/derived-read.ts —— **派生读口**：盘上断面 ＋ 现算派生块 ⇒ 读侧断面（只内存、不落盘）
 *
 * ## 为什么有本件（断点 M1／P0-1，`app/reports/all-breaks-summary.md` §3）
 * 断面瘦身后盘上**没有**派生块（`derive/slim.ts:DERIVED_SNAPSHOT_BLOCKS` 11 块／53 条叶子），
 * 而多处读取口仍是「`readSnapshot(...)` 之后**直取派生块**」（如 `character.emotionResting`）⇒ 盘上缺即抛 ⇒
 * `GET /proactive` 与 `GET /heartbeat?visible=1` 恒 500。
 * ⇒ 读取口一律经本件：**读盘（只有输入／状态）＋ `deriveSnapshotView` 现算** ⇒ 内存里补回派生块再交给消费侧。
 *
 * ## 口径（**一处不改**）
 * - 现算只调 `deriveSnapshotView`（`snapshot-view.ts`）；本件**不写一行算式、不补默认值、不以 0 顶**。
 * - **写回仍用盘上原样**（交回 `disk`）：派生块**不落盘**（瘦身口径＝`slim.ts`，落盘归 `adapters/snapshot-entry.ts`
 *   的 `writePayloadOf`）。故本件同时交回两面，界线与 `writePayloadOf`／`withSnapshotView` 同一口径：
 *   - `snapshot`（读侧）＝输入态 ＋ 现算派生块 ⇒ 算率／取派生块用它；
 *   - `disk`（写侧）＝盘上原样，不含派生块 ⇒ 任何 `writeSnapshot` 都用它，免得把派生块写回文件。
 * - 老断面（盘上仍带派生块，别的写入口留下的）⇒ 视图值**覆盖**它们（同一份清单、同一套算式；同 `withSnapshotView`）。
 * - **清单自检**：读侧断面上必须取得到 `DERIVED_SNAPSHOT_BLOCKS` 的每一条；缺 ⇒ **抛**（本件与清单漂移时当场报错，
 *   不静默漏读一块）。
 * - 缺文件（＝初始断面）⇒ **抛**：没有 `classId`／世界四项，派生块算不出来（不猜类、不按初始断面假装有派生）。
 */
import type { ClockSource } from '../../ports/clock.js';
import { type Snapshot } from '../snapshot.js';
import { type SnapshotView, type SnapshotViewDeps } from './snapshot-view.js';
/** 读侧断面的 `character`：八段 ＋ 三个由视图现算的块（`emotionResting`／`affectionBase`／`derived`）。 */
export type DerivedCharacter = Snapshot['character'] & {
    /** 静息值（人格参数；`core/init/snapshot-emotion.ts:EMOTION_RESTING_FIELD` 是名字的唯一事实源）。 */
    readonly emotionResting?: Readonly<Record<string, number>>;
    /** 感情基线（不变块）。 */
    readonly affectionBase?: Readonly<Record<string, number>>;
    /** `R2`：VAD 三量（由情绪当前值现算；盘上不再落 `character.derived`）。 */
    readonly derived?: Readonly<Record<string, number>>;
};
/** 一次派生读的全部证据（两面 ＋ 现算视图）。 */
export interface DerivedReadRun {
    /** 读的是哪个文件（绝对／相对原样回交，便于报错与留痕）。 */
    readonly file: string;
    /** 盘上原样（**写回只用它**：派生块不落盘）。 */
    readonly disk: Snapshot;
    /** 现算视图（53 条派生：26＋9＋6＋5＋5＋`gaps`＋`pending`）。 */
    readonly view: SnapshotView;
    /** 读侧断面＝输入态 ＋ 现算派生块（**只内存**，不写盘）。 */
    readonly snapshot: Snapshot & {
        readonly character: DerivedCharacter;
    };
}
/**
 * **读一次断面（经现算）**：盘上输入／状态 → `deriveSnapshotView` → 补回派生块的读侧断面。
 * 纯读：不写盘、不合并、不补值（同输入必得逐字同输出）。
 */
export declare function readDerivedSnapshot(file?: string, clock?: ClockSource, deps?: SnapshotViewDeps): DerivedReadRun;
