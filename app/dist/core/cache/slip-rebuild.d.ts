/**
 * core/cache/slip-rebuild.ts —— **从小抄池重建小抄**（A2 新件）
 *
 * ## 出处
 * - 批任务 A2：「**从小抄池重建**：`rebuildAtomsFromTurns(turnsDir, lastCompressedAt)`——`at > 上次压缩时刻`
 *   的轮次可重建小抄」。
 * - `team/spec-memory.md` §2.1：小抄 9 格；§1「原件留底：`app/runtime/turns/<n>.json`（可追溯）」。
 * - `core/trace-store.ts`：轮文件命名＝`<整数>.json`，只认这种文件，目录里其它文件不动。
 *
 * ## 重建依据（**只读轮文件，不重算数值**）
 * `core/turn-context.ts:toJSON()` 已把该轮的小抄写进轮文件的 `atoms[]`（实盘 `turns/1.json` 的
 *   `atoms[0].id = "1#0"`，与 `memory.json` 的 `atoms[0]` 逐字相同）。本件因此**原样搬运**这些条目：
 *   不调 `atomOf`、不判冲击、不抽词元、不补默认值——重建层不重算业务。
 *
 * ## 判据
 * - 轮次时刻：`input.atEpochSeconds` → 文件顶层 `at` → 逐条 `atoms[].when`（依次取第一个有限数）；
 *   三者皆无 ⇒ 该轮**判不了**，进 `untimed`（如实报出，不猜）。
 * - 入选：时刻 `> lastCompressedAt`（严格大于；`lastCompressedAt` 之前（含）的轮次已被压缩，不再是小抄）。
 * - 一个轮文件里若有的条目自带 `when`，按**该条 `when`** 判，而不是按轮次时刻（同轮多条时口径一致）。
 * - 顺序：轮号升序 → 轮内原序（＝当初追加序），好与 `memory.json` 的 `atoms[]` 对拍。
 */
declare module 'node:fs' {
    function readdirSync(path: string): readonly string[];
}
/** 重建结果（读数与原因同时给，供核验方对拍）。 */
export interface SlipRebuild {
    /** 重建出的小抄（原样从轮文件搬来；未改一字段）。 */
    readonly atoms: readonly Readonly<Record<string, unknown>>[];
    /** 扫到的轮文件数（只要文件名合 `^\d+\.json$`）。 */
    readonly turnsScanned: number;
    /** 入选的轮文件名（时刻 > `lastCompressedAt`）。 */
    readonly turnsIncluded: readonly string[];
    /** 因时刻不新而排除的轮文件名。 */
    readonly turnsExcluded: readonly string[];
    /** 判不了时刻的轮文件名（三处都无时刻；**不猜**、不入选）。 */
    readonly untimed: readonly string[];
    /** 换算用到的判据声明（随产出报出）。 */
    readonly basis: string;
}
/**
 * 从小抄池（轮缓存目录）重建小抄池。
 * - `turnsDir` 不存在 ⇒ 抛（不静默返回空，免得把「路径写错」当成「没有小抄」）。
 * - 坏 JSON ⇒ 抛（同 `trace-store` 不吞错）。
 * - `lastCompressedAt` 须为有限数（缺 ⇒ 抛；不默认 0——「上次压缩时刻」不该由本件代拟）。
 */
export declare function rebuildAtomsFromTurns(turnsDir: string, lastCompressedAt: number): SlipRebuild;
