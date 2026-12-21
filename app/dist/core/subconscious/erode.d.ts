/**
 * core/subconscious/erode.ts —— E2「内容侵蚀」（`▓` 替换＋三态；纯函数·零模型·零魔数·只读·不落盘）
 *
 * ## 口径出处（不新造）
 * - `team/memory-v2-structure.md` **§七.3**：
 *   「**内容侵蚀的比例＝1 − 可读度**（按意群内顺序替换为 `▓`，先虚词后实词，人称与专名最后）」。
 * - §七.1：可读度＝`激活次数 ÷ (激活次数 ＋ 未激活过的日界数)`（**本件不复算这个比例**，只用 E1 的
 *   `readability.ts`；本件唯一的比例换算是 §七.3 的 `1 − 可读度`）。
 * - §一：意群是**计量单位**（「烂到几分：可读／半烂含 `▓`／读不出」）——三态就挂在意群上，不是挂在句上。
 * - §七.2：「**可逆是补帧，不是恢复原文**：字不会真的回来」——本件**只烂不补**：输出里被换掉的位置永远
 *   是 `▓`，不猜原字、不倒推、不重排；补帧归表达层（§八.3）。
 * - 批任务 E2 简报：`erosionRatio = 1 − readable`；在意群内部**按顺序**替换，**先功能词 → 状态词 →
 *   普通实词 → 人称代词与专名**；输出带 `▓` 的文本与「可读／半烂／读不出」三态（**读不出＝意群内已无
 *   可读字**）；断言：`readable=1 ⇒ 原文逐字不变`、`readable=0 ⇒ 全 ▓`、**比例单调**。
 *
 * ## 订正（H4-D：统一「读不出」的定义，以字为准）〔2026-10 追加；旧文一字不删，以本段为准〕
 * 此前**三处判定不同源**：本件的三态按「换字数＝可替换字数」判（取整饱和即算读不出），而 `prune.ts`
 * 按「可读度 === 0」判 ⇒ 出现「可读度 > 0 但已全 `▓`」的格子两边结论相反（`app/reports/h4-verify.md` §4
 * 举了 17 格）。本批统一为**以字为准**：
 * - **三态的唯一判据＝产出文本里的字**，实现落在 `./read-state.ts` 的 `readStateOfText`；
 *   本件的 `state` 一律由**产出的文本**算得（`erode` 与 `assertErosionResult` 同一支）。
 * - **`可读度` 只驱动侵蚀比例**（`1 − 可读度`），**不再兼任**「读不出」的判据；本件不设、也不接受阈值。
 * - 「读不出」⇔ **一个可读字都没有**（全 `▓`／空白）；**可读**⇔ 一个 `▓` 都没有；其余＝**半烂**。
 *   负控制（本批要求）：可读度极低但**仍有可读字** ⇒ 判**半烂**，不是读不出。
 * - `readable=0` 与「全 `▓`」的**一致性**由 `erosionRatioOf(0) === 1` 加上同一条字判据同时成立来保证，
 *   并由 `assertUnreadableDefinition`（本件新增的判据）逐个比例网格点实跑校验。
 *
 * ## 词表与替换顺序（**用现有词表，不新造**）
 * - 四个字档与「先烂的在前」的顺序**逐字沿用** `core/memory/garble.ts`（`GARBLE_ORDER`）：
 *   档 0 `function`（功能词／虚词）→ 档 1 `state`（状态词）→ 档 2 `event`（普通实词）→ 档 3 `entity`
 *   （实体与人称代词，即「人称与专名最后」）。词表落盘件＝`app/data/word-class.json`（本件**不新增词表**、
 *   不改一词）。定档函数用既有的 `tiersOf`（逐码位**最长命中**；四表都不中 ⇒ 档 2，即 gable 侧
 *   「按排除法指派给普通实词」的既有口径）。
 * - 档内先后＝**码位从左到右**；替换数＝`round(可替换字数 × 侵蚀比例)`——两条都**逐字沿用** `garble.ts`
 *   的既有取整与排序口径（该件 §10 注释自陈，不再另立）。
 *
 * ## 纪律
 * - **零模型**：不 import 任何 model／adapter／网络件；不调模型。
 * - **零魔数**：本件出现的数只有 `0`／`1`（区间端点与单次增量）、档号 `0–3`（`GARBLE_ORDER` 的下标）、
 *   档 2（既有「都不中 ⇒ 普通实词」的兜底档）。**没有**任何阈值——三态**不是**按比例切的：
 *   「读不出」按简报＝**意群内已无可读字**（H4-D 订正：以字为准，实现见 `./read-state.ts`；不再用
 *   「替换数＝可替换字数」当定义，也不再用「可读度 === 0」当定义），「可读」＝**一个 `▓` 都没有**，
 *   其余即「半烂」。所以三态随字走，不随某个百分比走。
 * - **纯函数**：不读时钟／环境／随机；同输入**逐字**同输出；**返回新冻结对象**，入参不动。
 * - **不静默**：非串／空串／比例越界（<0 或 >1）／非有限数／无任何可替换字 ⇒ **抛**
 *   （`[subconscious] …`），不兜底、不夹取、不补默认值。
 *
 * ## 本批**未接**（如实申报，不假装有依据）
 * - **句级／整段重建**（把一条 `Detail.text` 里多个意群的 `▓` 版拼回整句）**不在本件**：本件只管
 *   意群内部；`recall.ts` 的读出过滤是 E4 的事。
 * - **删除／淘汰**不在本件（E3 `prune.ts`）；**「读不出该不该列」**也不在本件（E4 用三态去过滤）。
 * - **不给「半烂」再分档**：§七只给三态与一个比例，本件不发明「半分烂／三分烂」之类的中间档。
 * - **不把 `▓` 写回 `Store`／不改 `SenseGroup.f`**：本件只算、只返回，落盘与否由调用方定。
 * - **不声明「无损失／等价」**：`1 − 可读度` 的正确性以核验方另写仪器复算为准。
 */
import { type WordClassTable } from '../memory/garble.js';
import { type SenseGroup } from './model.js';
import { type ReadState } from './read-state.js';
import { type ReadabilityLedger, type SenseRef } from './readability.js';
/**
 * 被换上去的字符＝`▓`（§七.3 原文）。**逐字沿用** `garble.ts` 的 `GARBLE_CHAR`（同一个字，只有一处定义）。
 */
export declare const ERODE_CHAR: string;
/**
 * 四个字档的**替换先后**（先烂的在前）——档名逐字沿用 `garble.ts` 的 `GARBLE_ORDER`，
 * 中文释义逐字照 §七.3「先虚词后实词，人称与专名最后」：
 * - `function` → **功能词／虚词**（最先烂）
 * - `state` → **状态词**
 * - `event` → **普通实词**
 * - `entity` → **人称代词与专名**（最后烂）
 */
export declare const EROSION_ORDER: readonly ["function", "state", "event", "entity"];
export type ErosionTier = (typeof EROSION_ORDER)[number];
/** 三态（§一「可读／半烂含 `▓`／读不出」）——**定义件在 `./read-state.ts`**（H4-D 起的唯一事实源），本件只转出。 */
export { READ_STATES } from './read-state.js';
export type { ReadState } from './read-state.js';
/**
 * **内容侵蚀比例**＝`1 − 可读度`（§七.3 原文）。
 *
 * 入参是 E1 给的**可读度**（0–1）；返回**侵蚀比例**（0–1，方向相反：越好读越不烂）。
 * 本函数只做减法，**不复算**可读度公式（那是 `readability.ts` 的事）。
 */
export declare function erosionRatioOf(readable: number): number;
/** 直接由两个计数取侵蚀比例：`1 − readabilityOf(act, idle)`（公式只有 E1 那一份，此处不重写）。 */
export declare function erosionRatio(activationCount: number, idleDayBoundaries: number): number;
/** 由 E1 台账里某个意群的可读度取侵蚀比例（未登记 ⇒ `readable=0` ⇒ 侵蚀 `1`，与 E1 同口径）。 */
export declare function erosionRatioOfSense(ledger: ReadabilityLedger, ref: SenseRef): number;
/** 逐码位定档（0 功能／1 状态／2 普通实词／3 人称与专名；与 `garble.ts` 的 `tiersOf` 同一结果）。 */
export declare function tiersOfText(text: string, table?: WordClassTable): readonly number[];
/**
 * 一个意群内**被替换的先后顺序**（返回码位下标数组）：
 * 先按档（`0→3`，即功能词→状态词→普通实词→人称与专名），档内按**码位从左到右**；
 * **空白不参与替换**（§七.3 说「字」；空白不是字，也不进分母）。
 *
 * 返回的下标序列是**固定的**：侵蚀只按这个序列**从头取前 k 个**，因此「换得更多」永远是
 * 「在前面的又换了一批」，不会出现「上次换的是后面、这次换前面」的抖动。
 */
export declare function replacementOrder(text: string, table?: WordClassTable): readonly number[];
/** 一个意群里**可替换字数**（＝非空白字数；侵蚀比例的分母）。 */
export declare function replaceableCountOf(text: string): number;
/** 一个意群的侵蚀结果（全是新冻结对象；入参不动）。 */
export interface ErosionResult {
    /** 带 `▓` 的文本（原文里被换掉的位置；**不补字、不改写其余位置**）。 */
    readonly text: string;
    /** 三态：`readable`＝可读／`half`＝半烂／`unreadable`＝读不出（意群内已无可读字）。 */
    readonly state: ReadState;
    /** 本次用的侵蚀比例（＝`1 − 可读度`）。 */
    readonly erosionRatio: number;
    /** 可替换字数（非空白字；分母）。 */
    readonly replaceableCount: number;
    /** 实际被换成 `▓` 的字数（分子；`replacedCount / replaceableCount ≈ erosionRatio`，按 `round` 取整）。 */
    readonly replacedCount: number;
    /** 被换掉的码位下标（顺序＝`replacementOrder` 的前缀；供核验方复算，不参与判断）。 */
    readonly replacedAt: readonly number[];
    /** 该意群内每个字档被换掉的字数（档名→计数；只报诊断读数，不参与判断）。 */
    readonly replacedByTier: Readonly<Record<ErosionTier, number>>;
}
/** 断言一个侵蚀结果的形状（核验方拿它校验外部读数；键齐、计数自洽、三态与计数一致）。 */
export declare function assertErosionResult(value: unknown): asserts value is ErosionResult;
/**
 * **内容侵蚀**：把一个意群内**按顺序**把字换成 `▓`（§七.3）。
 *
 * - `ratio`＝**侵蚀比例**（`1 − 可读度`）；`0` ⇒ 原文逐字不变；`1` ⇒ 可替换字**全**为 `▓`；
 * - 换哪些字：`replacementOrder` 的**前 `round(字数 × ratio)` 个**（先功能词→状态词→普通实词→人称与专名）；
 * - 三态**以字为准**（H4-D）：`state` 由**产出的文本**按 `read-state.ts` 的 `readStateOfText` 算得——
 *   一个可读字都没有（全 `▓`／空白）＝`unreadable`；一个 `▓` 都没有＝`readable`；其余＝`half`。
 *   **不由比例切、不由替换数切**（比例只决定换掉多少字）。
 *
 * 纯函数：不读时钟／环境／随机；入参不动；返回新冻结对象。
 */
export declare function erode(text: string, ratio: number, table?: WordClassTable): ErosionResult;
/**
 * **一个意群在给定侵蚀比例下的三态**（H4-D：三处判定的**同一个**入口；只判不产出全文给调用方时用）。
 *
 * - 底仍是**字**：内部走 `erode`，`state` 由产出文本按 `read-state.ts` 判（不另写第二套判据）；
 * - **一个可替换字都没有（全空白）** ⇒ 按定义「没有可读字」⇒ `unreadable`（`erode` 本身对全空白抛，
 *   此处先按定义给出三态，不把「无字可换」误当「可读」）；
 * - 比例越界／非串 ⇒ 抛（不夹取）。
 */
export declare function erosionStateOf(text: string, ratio: number, table?: WordClassTable): ReadState;
/**
 * **一个意群在当前可读度下的三态**（＝`erosionStateOf(text, 1 − readable)`；`prune.ts` 的删除判据与
 * `recall.ts` 的过滤都用这一支，保证与 `erode` 的产出文本**同源**）。
 *
 * `readable=0` ⇒ 侵蚀比例 `1` ⇒ 可替换字全换 ⇒ 无不可读字 ⇒ `unreadable`（本批要求的端点一致）。
 */
export declare function erosionStateByReadable(text: string, readable: number, table?: WordClassTable): ReadState;
/**
 * 由**可读度**直接侵蚀（调用方手上是 E1 的 `readable` 时用这支，省得自己取反把方向弄反）：
 * 等价于 `erode(text, erosionRatioOf(readable))`。`readable=1` ⇒ 原文不变；`readable=0` ⇒ 全 `▓`。
 */
export declare function erodeByReadable(text: string, readable: number, table?: WordClassTable): ErosionResult;
/**
 * 侵蚀一个**已登记烂度**的意群：比例取 `SenseGroup.f`（`model.ts` 已声明「`f`：烂度，0–1 比例」，
 * 即 §七 的侵蚀比例）。本件不把结果写回意群——`SenseGroup` 一字不改。
 */
export declare function erodeSenseGroup(group: SenseGroup, table?: WordClassTable): ErosionResult;
/** 三态的中文名（交报告／日志用；不参与判断）。 */
export declare function stateLabel(state: ReadState): string;
/** 档的中文名（交报告用；顺序即 `EROSION_ORDER`）。 */
export declare function tierLabels(): Readonly<Record<ErosionTier, string>>;
/**
 * **三条不变式**（E2 简报原文）——跑在自己身上，不满足就抛（**不是注释，是判据**）：
 *
 * ① `readable=1`（侵蚀 `0`）⇒ **原文逐字不变**，且三态＝`readable`、`replacedCount=0`；
 * ② `readable=0`（侵蚀 `1`）⇒ **全 `▓`**（可替换字一个不剩，空白原样），且三态＝`unreadable`；
 * ③ **比例单调**：按 `k/n`（`n`＝该意群可替换字数，`k=0…n`，**网格由字数算得、非拍的**）扫一遍，
 *    `replacedCount` 恰为 `k` 且**不减少**；同时替换序列按档**非递减**（先虚词后实词、人称专名最后）。
 *
 * 三条都过 ⇒ 静默返回（`void`）；任一条不过 ⇒ 抛，并带上反例读数。
 *
 * H4-D：三态一律**以字为准**复验（`readStateOfText`），不再拿「替换数＝可替换字数」当定义；
 * ② 另加端点判据「读出的文本里**可读字个数＝0**」。`readable=0 ⇔ 全 ▓` 的逐格一致性另由
 * `assertUnreadableDefinition` 跑（本件两条判据都由核验方单独调用）。
 */
export declare function assertErosionInvariants(text: string, table?: WordClassTable): void;
/**
 * **H4-D 判据：「读不出」的定义在实现里是一致的**（本批的 ① 项；纯读、可复跑）。
 *
 * 逐格扫**可读度**网格 `r = k/n`（`n`＝可替换字数，`k=0…n`；网格由字数算得，**不拍样本量**）与
 * 同一批的**侵蚀比例**端点，断言下列两条**同时**成立：
 *
 * ① **以字为准**：`erodeByReadable(text, r).state === readStateOfText(产出文本)`，且
 *    `state === 'unreadable'` **⇔** `readableCharCount(产出文本) === 0`（不是看比例、不是看替换数）；
 * ② **端点一致**：`r === 0` ⇒ 侵蚀比例 `1` ⇒ 产出文本**可读字个数 0** 且三态 `unreadable`；
 *    `r === 1` ⇒ 产出文本逐字＝原文。
 *
 * 两条都过 ⇒ 静默返回；任一条不过 ⇒ 抛（带反例读数）。**不声明「无损失／等价」**：这是判据，不是结论。
 * 负控制（「可读度极低但仍有可读字 ⇒ 半烂」）由**外部仪器**构造样本后实跑（本函数不内建样本量：
 * 取样大小属核验方自选，写在实现里就成了自定样本量）。
 */
export declare function assertUnreadableDefinition(text: string, table?: WordClassTable): void;
