/**
 * core/diary/emotion-backdrop.ts —— §9.7 **情感底色**:按书写时的情绪**分流**(不是二选一)
 *
 * 出处(原样句):`日记系统.md` L555「## 9.7 情感底色:不是二选一」/ L557「写完日记,她是**平静下来**、
 * 还是**更清晰 / 更强烈**?」/ L563 表行「| **高唤醒负面**(愤怒、恐惧) | **唤醒下降** → 平静 | 宣泄 |」/
 * L564 表行「| **低唤醒负面 / 混合情绪** | 情绪更**清晰**(维度更明确) | 整理 |」/
 * L565 表行「| **正面情绪** | 略微**加强**(被记录下来更确凿) | 确认 |」。
 * 三态:设计片 `design-code-diary.md` 记「**未见**:设计件 L255 自认「**这是本模块与情绪系统之间唯一没接上的线**」」。
 * ⚠️ **几类映射到几条分支**由 `rows` 给(本文件不落条数常量),「唤醒下降」一类**取值不在本件**。
 */
/** L563–L565 表的三列:`tone`(书写时的情绪)／`after`(写完之后)／`mechanism`(机制)。 */
export interface BackdropRule {
    readonly tone: string;
    readonly after: string;
    readonly mechanism: string;
}
/** 书写时的情绪(十维名),用作 `BackdropRule.tone` 的**词表**;**顺序取自情绪十维既有名单**。
 *  〔R05〕**口径对齐 v4**：情绪十维现为 喜悦／悲伤／接纳／厌恶／恐惧／愤怒／惊讶／**舒缓**／趋近／疏离——
 *  旧表里的「期待」（`emo_anticipation`）已随所有者定稿摘除、换成「舒缓」（`emo_relief`）；
 *  这里只改**词表口径**，不新增情绪名、不改任何分流规则（`rows` 由调用方给）。 */
export declare const WRITING_TONE_NAMES: readonly string[];
export declare function assertBackdropTable(rows: readonly BackdropRule[]): readonly BackdropRule[];
/** 分流的结果面:**只允许**表里的三条机制(宣泄／整理／确认),别的名字一律拒。 */
export declare function backdropFor(tone: string, rows: readonly BackdropRule[]): BackdropRule;
