/**
 * core/subconscious/prune.ts —— E3「删除与淘汰」（读不出＋无绑才删；归档按句；点按「序」淘汰）
 *
 * ## 口径出处（不新造）
 * - `team/memory-v2-structure.md` **§七.4**：「删除：意群读不出（可读度低于它所在情景里的末位）且**没有任何记忆点绑着它**
 *   ⇒ 物理删除；归档以句为单位，一句里所有意群都读不出且无绑 ⇒ 连归档那句一起删。」
 * - 同件 **§七.6**：「记忆点淘汰：长期不被点亮且无贡献 ⇒ 沉掉。」
 * - 同件 **§十二.3**：「删除归档副本＝按句删……只要还有一个意群有用，整句保留（原文不能删一半）。」
 * - 同件 **§七.3**：「内容侵蚀的比例＝1 − 可读度（按意群内顺序替换为 `▓`……）」＋ E2 简报
 *   「读不出＝意群内已无可读字」⇒ **读不出 ⇔ 意群内一个可读字都没有（全 `▓`／空白）**。
 *   本件只认这条**字判据**，**不另设阈值**、不复制 E2 的侵蚀算法；判态直接问 E2 的
 *   `erosionStateByReadable`（H4-D 起三处判定的同一入口，底在 `./read-state.ts`）。
 *
 * ## 订正（H4-D：统一「读不出」的定义，以字为准）〔2026-10 追加；旧文一字不删，以本段为准〕
 * 旧文（上一条旧行）把「读不出」落成 `可读度 === 0` 的**端点等价**，并申明「不 import `erode.ts`」。
 * 该等价**不成立**：替换数＝`round(可替换字数 × 侵蚀比例)`，短意群取整饱和时**可读度仍 > 0 却已全 `▓`**
 * （`app/reports/h4-verify.md` §4 列了 17 格分歧），于是 E2 判「读不出」而本件判「读得出」⇒ 三处不同源。
 * 本批统一：
 * - **`可读度` 只驱动侵蚀比例**（`1 − 可读度`），**不再**兼任「读不出」的判据；
 * - **判据＝字**：本件问 `erode.ts` 的 `erosionStateByReadable(意群原文, 当前可读度)`，
 *   它返回的三态由产出文本按 `read-state.ts` 的 `readStateOfText` 算得（**同一实现，不是复制算法**）；
 * - `可读度 = 0` 与「全 `▓`」在本件里**必然一致**（`0` ⇒ 侵蚀比例 `1` ⇒ 可替换字全换 ⇒ 无不可读字 ⇒ 读不出）。
 * - 可读度的算法与台账形状**全部来自 E1** `./readability.ts`（本件不重算比例、不改它一行）。
 * - 意群身份沿用 S1 `./model.ts` 的 `sentenceId@start`（意群无独立 id）；记忆点绑定形状只有
 *   `{detailId}`／`{pointId}` 两种，**意群绑在它所属那句上**（`point.ts` 文件头第 7 条的既有口径）。
 *
 * ## 纪律
 * - **零模型**：不 import 任何 model／网络／文件系统件；不读时钟、不读环境、不取随机。
 * - **零魔数**：本件出现的数只有 `0`（可读度比例的**下界**、计数起点；H4-D 起「读不出」的判据里**没有** `0`
 *   这个阈值，判据是字）与「比它旧」的**序**；**没有**阈值、没有年限、没有「多久没点亮算长期」。时间只以
 *   `lastLitAt` 的**先后**进入（§七.6 的「长期不被点亮」原文即按序判）。
 * - **纯函数**：`(Store, ReadabilityLedger) → PrunePlan`；入参一个字段都不改（只读遍历），同输入**逐字**同输出；
 *   返回的列表另冻结。**不执行删除**：本件只交「要删哪些」的清单，实际删由调用方做（简报原文）。
 * - **有绑永不删**（硬纪律）：意群的删除条件里 `无绑` 是**必要**条件；本件**没有**任何「有绑也删」的支路。
 * - **不静默**：非 Store／非台账、非法可读度、未知点 id 一律**抛**（`[subconscious] …`），不兜底、不猜。
 *
 * ## 判据（逐条可复核）
 * ① **意群级删除**：**读不出**（＝该意群在**当前可读度**下已无一个可读字；由 `erosionStateByReadable`
 *    按字判定，H4-D 订正）**且**没有任何记忆点以 `{detailId: 它所属那句}` 绑着它 ⇒ 进 `deletedSenseGroups`。
 * ② **句级删除（归档按句）**：该句**切出过意群**（无意为群 ⇒ 无判据，不删），且**每一个**意群都满足① ⇒ 句 id 进 `deletedDetailIds`。
 * ③ **点淘汰**：`无贡献`（它（含经 `{pointId}` 传递）绑着的句里，**没有一个**读得出的意群）**且**
 *    `比它所在情景的点都旧`（`lastLitAt` 的**严格**先后；`null`＝从未点亮＝最早；并列最旧 ⇒ 不算「都旧」）⇒ 进 `retiredPointIds`。
 *    「所在情景」＝它的绑定句出现在哪些 `Scene.detailIds` 里。
 *
 * ## 团队构造·可调（设计件未给，逐条标出来，供核验方复核／所有者裁）
 * 1. **「读不出」按字**（H4-D 订正，取代此前的 `可读度 === 0` 端点口径）：§七.4 括号写「可读度**低于**它所在情景里的
 *    **末位**」——数值上不可满足（没有值低于末位），故不采用；按 §七.3 ＋ E2 简报的「意群内已无可读字」落地，
 *    实现问 `erode.ts`（三处同源）。此前按 `可读度 === 0` 落地会漏删「可读度 > 0 但取整饱和已全 `▓`」的意群
 *    （分歧读数见 `app/reports/h4-verify.md` §4）；本件改为与 E2 输出文本**同一判据**后，该窄带按「读不出」处理。
 *    本件**不自证**这条改动「无影响」：以核验方另写仪器复跑为准（见报告未决节）。
 * 2. **没有切出意群的句子不进句删除表**：一句没意群就没有「所有意群都读不出」的判据对象，保守不删（不把空集全称当真）。
 * 3. **句级删除不另看「是否已入云」**：`Store.details` 即「所有细节都收进空间」（§〇-1），句就是归档单位（§十二.3）；
 *    某句在哪些云里可由 `scenesOfDetail` 取**读数**，**不参与判据**。
 * 4. **点贡献的传递**：`{pointId}` 绑定按下层点继续展开（带 visited 集合防环）；**悬空**绑定（指向 Store 里没有的点／句）
 *    按「那条线没有内容」处理，不报错、不计贡献。
 * 5. **判据不成立 ⇒ 不淘汰**（保守侧）：点没有任何绑定句 ⇒ 不知它属于哪个情景 ⇒ `isOldestInItsScenes` 返回 `false`；
 *    两个点并列最旧（含都从未点亮）⇒ 谁都不满足「比**其他**点都旧」；情景里只有它一个点 ⇒ 「其他点」为空集 ⇒ 比较全称成立。
 * 6. **点淘汰不看层级**：§七.6 未按层设限，故 `sense`／`sentence`／`concept` 用同一条判据；不另设「概念层不许沉」。
 *
 * ## 订正 H82·cv（2026-10）：本件补上**执行**这一半〔旧文一字不删，以本段为准〕
 *
 * 上面「纪律」里那句「**不执行删除**：本件只交『要删哪些』的清单，实际删由调用方做」**已作废**：
 * 全仓此前**没有任何调用方**执行这份清单（`grep -rn planPrune app/src` 只有定义与注释），
 * 结果是「只增不收」——细节／意群永不删除。本段补 `applyPrunePlan(store, ledger, plan)`：
 * 只把 `planPrune` 已算好的三张清单**落成新 `Store`**，**判据一条都不新增**（判据仍在 `planPrune` 里，唯一份）。
 *
 * 本函数做的事恰好是清单的三条：
 * - `deletedSenseGroups` ⇒ 从 `store.senseGroups` 移除（键＝`sentenceId@start`）；
 * - `deletedDetailIds` ⇒ 从 `details` 移除，并从**所属**云的 `scenes[].detailIds` 里摘掉；
 * - `retiredPointIds` ⇒ 从 `points` 移除，并把**指向它们**的 `{pointId}` 绑定一并摘掉。
 *
 * 三条**执行前的把关**（不是新判据，是把既有判据在执行点再问一次——清单与库不一致即抛，不静默跳过）：
 * ① 清单里的 id **必须真在库里**（不在 ⇒ 抛）；
 * ② 要删的意群此刻仍须「读不出 ＋ 无绑」、要删的句此刻仍须「每个意群都读不出且无绑」；
 * ③ 要淘汰的点此刻仍须「无贡献」——**被淘汰的点若还绑着可读细节 ⇒ 不得淘汰**（硬纪律在**执行点**再落一次）。
 *    （`planPrune` 已按同一判据排除过；此处是防止「调用方自己拼一份清单」把可读细节带走。）
 *
 * **不碰的三样（如实登记，不代裁）**：
 * - `Detail.senseGroupIds` **不回收**：清单里没有它，且全仓**零消费者**读这个字段（`grep -rn senseGroupIds app/src`
 *   只有 `ingest.ts` 的写入与 `model.ts` 的形状断言）；若日后有人读它，需另立口径，别在本函数里偷着补。
 * - `{detailId}` 绑定**不摘**：清单只说「点淘汰时摘 `{pointId}`」；删句后留下的 `{detailId}` 悬空绑定
 *   按 `hasContributionRaw` 的既有口径算「那条线没有内容」（下次 `planPrune` 自会看见）。
 * - 空云**不删**：摘完 `detailIds` 后可能剩一朵没有细节的云；清单里没有「删云」，本函数不新增这条判据。
 */
import { type SenseGroup, type Store } from './model.js';
import type { ReadState } from './read-state.js';
import { type ReadabilityLedger, type SenseRef } from './readability.js';
/**
 * 一次淘汰计算的**产出清单**（三项都是「要删什么」，不是「删掉了什么」）：
 * - `deletedSenseGroups`：意群级删除（读不出 ＋ 无绑）；顺序＝`Store.senseGroups` 的入库序；
 * - `deletedDetailIds`：句级删除（归档按句，§十二.3）；元素即 `detailId`，顺序＝`Store.details` 的入库序；
 * - `retiredPointIds`：记忆点淘汰（长期不被点亮 ＋ 无贡献）；顺序＝`Store.points` 的入库序。
 *
 * 三张表**允许交集**（一句被删 ⇒ 它的意群自然也在意群表里）——它们是三种粒度的读数，不是一个集合的三次投影。
 */
export interface PrunePlan {
    readonly deletedSenseGroups: readonly SenseRef[];
    readonly deletedDetailIds: readonly string[];
    readonly retiredPointIds: readonly string[];
}
/** 断言一份清单形状合法（键齐、三表皆数组、意群引用合法且不重复、id 表不重复）。 */
export declare function assertPrunePlan(value: unknown): asserts value is PrunePlan;
/** 空清单（唯一合法起点；不内建任何默认条目）。 */
export declare function createPrunePlan(): PrunePlan;
/**
 * **一个意群此刻的三态**（H4-D：三处判定的同一入口）。
 *
 * 问 E2 的 `erosionStateByReadable(意群原文, 可读度)`：它按**产出文本里的字**判（`./read-state.ts`），
 * 所以「读不出」的语义与本批定义**逐字一致**，本件不另写一套、也不看替换数。
 *
 * 比例只用来决定「按当前可读度该换掉多少字」——**不**兼任判据。
 */
export declare function readStateOfGroup(group: SenseGroup, readable: number): ReadState;
/**
 * **读不出** ⇔ 该意群在当前可读度下**已无一个可读字**（全 `▓`／空白）。
 *
 * 本函数**没有**「低于多少算读不出」的参数，也不接受这种参数：判据是字，不是比例。
 * 负控制（本批要求）：可读度极低但**仍有可读字** ⇒ `false`（＝半烂，不删）。
 */
export declare function isUnreadableGroup(group: SenseGroup, readable: number): boolean;
/** 一个意群此刻的可读度（直接问 E1 的台账；未登记 ⇒ `0`，与 E1 的 `readabilityOf(0,0)` 同口径）。 */
export declare function readableOfGroup(ledger: ReadabilityLedger, group: SenseGroup): number;
/** 一个意群此刻**读不读得出**（台账取可读度 → 按字判态；`planPrune` 与 `hasContribution` 共用这一支）。 */
export declare function isUnreadableAt(ledger: ReadabilityLedger, group: SenseGroup): boolean;
/** 公开版：断言 Store 后取该点绑着的句 id；点不存在 ⇒ 抛（未知 id 不猜）。 */
export declare function boundDetailIds(store: Store, pointId: string): readonly string[];
/** 公开版：一个意群此刻有没有点绑着（读不出但**有绑** ⇒ 不删）。 */
export declare function isBound(store: Store, ref: SenseRef): boolean;
/** 公开版：该点此刻是否有贡献（`true` ⇒ 永不淘汰）。 */
export declare function hasContribution(store: Store, ledger: ReadabilityLedger, pointId: string): boolean;
/** 某句在哪些云里（**只作读数**，不参与任何删除判据；顺序＝`Store.scenes` 序）。 */
export declare function scenesOfDetail(store: Store, detailId: string): readonly string[];
/** 该点所在的那些情景 id（＝它的绑定句出现在哪些云的 `detailIds` 里；顺序＝`Store.scenes` 序）。 */
export declare function scenesOfPoint(store: Store, pointId: string): readonly string[];
/**
 * **比它所在情景的点都旧**（§七.6「长期不被点亮」的落地：只用序，不设年限）。
 * - 「所在情景」＝`scenesOfPoint`；没有情景 ⇒ 判据不成立 ⇒ `false`（不淘汰）；
 * - 「都旧」＝对同情景里**每一个其他点**都 `litOrder(它, 别的) < 0`（严格）；并列最旧 ⇒ `false`；
 * - 情景里只有它一个点 ⇒ 「其他点」是空集 ⇒ 比较全称成立 ⇒ `true`（另由「无贡献」把关）。
 */
export declare function isOldestInItsScenes(store: Store, pointId: string): boolean;
/**
 * 按 §七.4／§七.6／§十二.3 算出**要删什么**（不删、不改 Store、不落盘）。
 *
 * 三张清单的口径见 `PrunePlan`；判据逐条见文件头。入参不动，返回新冻结清单。
 */
export declare function planPrune(store: Store, ledger: ReadabilityLedger): PrunePlan;
/**
 * 一次「执行淘汰」的产物：新 `Store` ＋ 三张清单各删掉几条（只是读数，不是判据）。
 * 读数取自**实际删掉的条数**（＝清单长度；清单与库不一致时本函数**抛**，故两者必相等）。
 */
export interface ApplyPruneResult {
    readonly store: Store;
    readonly deletedSenseGroupCount: number;
    readonly deletedDetailCount: number;
    readonly retiredPointCount: number;
}
/**
 * **执行** `planPrune` 交来的清单（纯函数；入参 `store`／`ledger`／`plan` 一个字段都不改）。
 *
 * 判据**一条都不新增**：本函数只删清单点名要删的条目。删之前先核「清单与库一致 ＋ 既有判据仍成立」
 * （见文件头订正 ①②③）；**任何一处不符 ⇒ 抛**（`[subconscious] …`），不静默跳过、不顺手多删。
 *
 * 顺序（三张清单互不干扰）：
 * 1. 意群：按 `sentenceId@start` 过滤 `senseGroups`；
 * 2. 句：按 `id` 过滤 `details`，并把该 id 从**每一朵**云的 `detailIds` 里摘掉（云本身保留）；
 * 3. 点：按 `id` 过滤 `points`，再把存活点里指向被淘汰点的 `{pointId}` 绑定摘掉（存活点用 `makeMemoryPoint` 重建）。
 */
export declare function applyPrunePlan(store: Store, ledger: ReadabilityLedger, plan: PrunePlan): ApplyPruneResult;
