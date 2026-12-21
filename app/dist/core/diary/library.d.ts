/**
 * core/diary/library.ts —— **日记库**(三态 · 24h 触发 · 事后推断断档 · 补写留痕)
 *
 * 出处:`team/spec-stage5.md` §2.2(24h 触发)、§2.3(断档定义与可见性)、§4(日记不得写记忆)。
 *
 * ## 【未见211·日记(第二组)】本文件新增的三条(骨架落在文件尾,不碰以上既有导出)
 * - **D4** 日切＝**墙上时刻**,切点由调用方声明 ⇒ `dayKey(..., splitHour)` 既有实现即落点,见文件尾注;
 * - **D5** 隐藏备份:**只追加、不可改、不参与推演**(`日记系统.md` L248／L266–267／§10 L611／L614);
 * - **D6** 管理员对日记备份**只能看(扫墓)、不能写**(同件 L693／L707「2026-10-15 所有者裁定」)。
 *   D5／D6 的载体类型只在本文件私有,**不进 `types/memory.ts`**(写域限制在 `core/diary/**`)。
 *
 * ## 三条已载语义,逐条落位
 * 1. **三态**:每日条目**有且仅有** 有内容／空白日／断档 之一;
 * 2. **作者不同**:有内容与空白日＝**她写的**;断档＝**系统事后推断的**(`inferred=true`);
 * 3. **断档不能实时记录**:⇒ `trigger24h()` **只处理她来的日子**;
 *    **她没来的日子在触发时什么都不写**;断档**只能**由 `inferGaps()` 事后补出。
 *    (「她不在,系统也可能不在」——所以当时根本无法记录。)
 * 4. **补写后痕迹仍在**:`backfill()` 把状态改成「有内容」,但 **`trace` 保留**。
 *
 * ⚠️ **按日切分的时区口径未载(待回查确认)** ⇒ 由夹具声明偏移,本文件不设默认值。
 */
import type { DiaryEntry, DiarySummaryRow, DiaryTriggerRecord } from '../../types/memory.js';
/** 时区口径的桩标注。 */
export declare const TIMEZONE_SPLIT_STUB = "\u6869 \u00B7 \u65F6\u533A\u53E3\u5F84\u672A\u8F7D(\u5F85\u56DE\u67E5\u786E\u8BA4)\u21D2 \u7531\u5939\u5177\u58F0\u660E\u504F\u79FB";
/** 断档痕迹文本(**补写后保留**)。 */
export declare const GAP_TRACE = "\u65AD\u6863\u75D5\u8FF9:\u8BE5\u65E5\u5979\u6CA1\u6765,\u7531\u7CFB\u7EDF**\u4E8B\u540E\u63A8\u65AD**\u8865\u51FA(\u975E\u5B9E\u65F6\u8BB0\u5F55)";
/**
 * 把 epoch 秒按**夹具声明的时区偏移**切成 `YYYY-MM-DD`。
 *
 * ⚠️ **墙上切点（凌晨几点算新的一天）＝由调用方声明，本文件不设默认值**：
 * 出处要求「时基切点＝墙上时刻，默认凌晨 4 点，可配置」（`日记系统.md` L30／L510–519）；
 * 而**切点时刻本身未载** —— 本函数**不发明默认值**、不改 `TIMEZONE_SPLIT_STUB`：
 * `splitHour` **省略** ⇒ 按**本文件既有的等价写法 `0`**（＝切点本地零点＝改前行为，既有调用方一字不改）；
 * 要用墙上切点 ⇒ **调用方显式给**（如 4 须由夹具／规格声明，本文件不写这个数）。
 * 实现＝只把小时数往后移（`−splitHour`），不产生"整天差"。
 */
export declare function dayKey(epochSeconds: number, offsetHours: number, splitHour?: number): string;
/** 两个日期字符串之间相差的天数(`a` → `b`)。 */
export declare function daysBetween(a: string, b: string): number;
/** 她来过的日子:24h 触发时写入「有内容」或「空白日」(**作者＝她**)。 */
export declare function writePresentDay(library: readonly DiaryEntry[], date: string, text: string): readonly DiaryEntry[];
/**
 * **24h 触发**:到点调用一次。
 * ★ **她没来的日子:什么都不写**(这就把「断档不能实时记录」写进了结构)。
 */
export declare function trigger24h(library: readonly DiaryEntry[], inputs: {
    readonly atEpochSeconds: number;
    readonly date: string;
    readonly sheCame: boolean;
    readonly text: string;
}): {
    readonly library: readonly DiaryEntry[];
    readonly record: DiaryTriggerRecord;
};
/**
 * **事后推断断档**:对**已过去且没有任何条目**的日子,补出第三态
 * (**作者＝系统**,`inferred=true`,带痕迹)。
 */
export declare function inferGaps(library: readonly DiaryEntry[], pastDates: readonly string[]): readonly DiaryEntry[];
/** **补写**:把断档日改成「有内容」,但 **`trace` 保留**(断档的证据仍在)。 */
export declare function backfill(library: readonly DiaryEntry[], date: string, text: string): readonly DiaryEntry[];
/**
 * 【未见211·日记 D1】**「划掉」＝「有内容」上的一个标记,不是第四态**(`日记系统.md` L199–203)。
 * ★ 资产原样句:`L199`「**"划掉"不是第四态,是「有内容」上的一个标记。**」;
 *   `L202`「内容**被保留在系统中**,但标记为私密 + 划掉。」
 * ⇒ 守卫＝**只受理「有内容」**(划掉的是**她写的**文字;`空白日` 没有正文可划、`断档` 不是她的选择);
 *   `state` **保持不变**(不新增第四态、不动 `text`)。
 */
export declare function strikeEntry(library: readonly DiaryEntry[], date: string): readonly DiaryEntry[];
/**
 * 【未见211·日记 D2】**她可以在未来的某一天「重新打开」这段被划掉的文字**(`日记系统.md` L203)。
 * ⚠️ 资产只给了「重新打开」这一句,`L202` 的「私密标记」**与划掉并列而不由它派生**
 *   ⇒ 重开**只清 `struck`**,`private` **原样保留**(若要一并翻回去,是另一条待载条款)。
 */
export declare function reopenEntry(library: readonly DiaryEntry[], date: string): readonly DiaryEntry[];
/**
 * 【未见211·日记 D3】**重读可以留下一行批注**(`日记系统.md` L244、§9.3 L488–508)。
 * ★ 同件 L543「**已定 A**」＝「绝不改正文,只能批注」(L539–541)
 * ⇒ 本函数**追加** `annotations`,**一个字都不动 `text`**(正文保留＝「当时的她」,批注＝「现在的她」)。
 * ⚠️ 「一行」＝**每篇可多行**(§9.3 的示例是连着的几句);时刻由**调用方**给(不发明时间戳)。
 */
export declare function annotateEntry(library: readonly DiaryEntry[], date: string, annotation: {
    readonly atEpochSeconds: number;
    readonly text: string;
}): readonly DiaryEntry[];
/**
 * 【管道 13 · 读回】摘要行的**读回视图**：既有 6 栏一字不改，**追加**三栏。
 * 类型只在本文件私有用交集扩（`types/memory.ts` 在写域外；手法同管道 12 的 `InjectionSectionsWithWorld`）
 * ⇒ 既有消费方（`/self/diary` 路由、`cli/stage5`、自检）无须改，读面直接得到正文。
 * - `readable`＝正文能不能给：依据 `日记系统.md` L188／L202「私密标记＝**是否愿意被 用户 看到(她自己决定)**」
 *   ⇒ `private === true` 即不给正文（**团队构造**：以该标记为唯一门，未载处不另设判据）；
 * - `text`＝正文：`readable` 为假时给空串（不是"没有正文"，是"这一篇不给你看"）；
 * - `struck`＝「划掉」标记（L199–203：**不是第四态**，正文保留在系统中）。
 */
export interface DiaryReadableRow extends DiarySummaryRow {
    readonly readable: boolean;
    readonly text: string;
    readonly struck: boolean;
}
/** 逐日条目摘要(产出可见性用)；**行内带正文**⇒ 写进去的日记读得回来（管道 13 出口）。 */
export declare function diarySummary(library: readonly DiaryEntry[]): readonly DiaryReadableRow[];
/**
 * **D4 · 日切＝墙上切点,不是"她什么时候写"**(`日记系统.md` L30／L33)。
 * ★ 原样句:`L33`「所以"一天"的边界由**墙上时刻**决定,不由"她什么时候写"决定。」
 *
 * ## 它补的是什么(缺口先写下)
 * `dayKey()`(上方 L35)已把 `splitHour` 收成**显式参数**、并**不建默认值**;
 * 缺的是**一处可引用的口径**:切点时刻**资产未载**(旧文档给过一个默认值,
 * 但 `日记系统.md` L716–719 的 2026-10-16 裁定已把 L30／L33 那两句判为**不得作依据**)
 * ⇒ 本函数**只转发**,`hour` **不可省略**;要 4 点就由调用方／夹具声明 4。
 *
 * ⚠️ **「巩固窗口」不在本侧**:资产里唯一的「巩固」出口在**记忆系统**
 * (`日记系统.md` L525「喂给记忆系统作为**巩固信号**」;阈值＝`参数清单.md` #56–#58)
 * —— 那属记忆侧,本文件**不落、也不取值**。本单只落「日切」这半边。
 */
export declare function dayKeyAtWallCut(epochSeconds: number, offsetHours: number, hour: number): string;
/** **D5 · 隐藏备份(副本)**的来源条款(逐字;`日记系统.md` L248)。 */
export declare const BACKUP_SOURCE = "\u65E5\u8BB0\u7CFB\u7EDF.md L248:\u9690\u85CF\u5907\u4EFD(\u526F\u672C)\uFF5C\u72EC\u7ACB\u7684\u52A0\u5BC6\u5B58\u50A8\uFF5C\u6BCF\u7BC7\u843D\u76D8\u65F6,\u53EA\u8FFD\u52A0\u3001\u4E0D\u53C2\u4E0E\u63A8\u6F14";
/** **D5 · 只追加**这条的性质(逐字;同件 L267「备份**只追加、不可改、加密**」)。 */
export declare const BACKUP_APPEND_ONLY = "\u53EA\u8FFD\u52A0\u3001\u4E0D\u53EF\u6539(`\u65E5\u8BB0\u7CFB\u7EDF.md` L267\u3001\u00A710 L614\u300C\u53EA\u8FFD\u52A0,\u4E0D\u53EF\u6539\u300D)";
/** **D6 · 管理员只读**的所有者裁定(逐字;同件 L707,含「旧设计残留不得作依据」)。 */
export declare const BACKUP_READ_ONLY = "\u65E5\u8BB0\u7CFB\u7EDF.md L707:2026-10-15 \u6240\u6709\u8005\u88C1\u5B9A\u2014\u2014\u7BA1\u7406\u5458\u5BF9\u65E5\u8BB0\u5907\u4EFD\u53EA\u80FD\u770B(\u626B\u5893)\u3001\u4E0D\u80FD\u5199";
/** 隐藏备份里的一条(载体**仅本文件私有**;写域限制在 `core/diary/**`)。 */
export interface DiaryBackupEntry {
    /** 被追加进备份的那一天(与活体日记同日期;`L611`「同一份内容的只追加副本」)。 */
    readonly date: string;
    /**
     * **只追加的副本**:正文、批注、划掉三类内容的快照。
     * ★ 键名逐个对上 `L611`「她的正文、批注、划掉」,本件**不自造语义**。
     */
    readonly content: {
        readonly text: string;
        readonly annotations: NonNullable<DiaryEntry['annotations']>;
        readonly struck: boolean;
    };
}
/** 追加一次的收据(不引入编号／计数 —— 那些资产未载)。 */
export interface DiaryBackupAppend {
    readonly backup: readonly DiaryBackupEntry[];
    readonly appendedDate: string;
}
/**
 * **D5 · 每篇日记落盘时,同步追加一份隐藏备份**(逐字:`L266`「每篇日记落盘时,同步追加一份隐藏备份」)。
 * ★ **只追加、不可改**(`L267`／`L614`)⇒ 同一天**绝不追加第二份**(否则就不是"副本"而是"新版本"了);
 *   **不动入参**(返回新数组);`content` **只读**填法,正文／批注／划掉一字不改。
 */
export declare function appendBackupEntry(backup: readonly DiaryBackupEntry[], entry: DiaryEntry): DiaryBackupAppend;
/**
 * **D6 · 管理员对日记备份:只能看(扫墓)、不能写**(逐字:`L693`「**查阅**备份 ｜ **只有管理员**」
 * ＋`L707`「管理员对日记备份**只能看(扫墓)、不能写**」;`L706` 的「允许,但后果为终止」已过期、不得作依据)。
 *
 * ⚠️ **只裁"读"这一面**:资产**没有**写备份的既有条款(`L273` 的「谁写＝**系统**」
 * 记的是"备份由系统写"这件事,**不是**一条可求值的写权条款)⇒ 本函数**不发明写权判据**,
 * 未裁处一律 `未载`＋fail-closed,与 `core/authority/boundary.ts` 的 `UNDEFINED_CELL_POLICY` 同口径。
 */
export interface DiaryBackupReadVerdict {
    readonly allowed: boolean;
    readonly code: string;
    readonly reason: string;
}
export declare function backupReadVerdict(actor: '她' | '用户' | '飞升者'): DiaryBackupReadVerdict;
export declare function backupWriteVerdict(actor: '她' | '用户' | '飞升者'): DiaryBackupReadVerdict;
/** **D7 · 封存＝合取**:「情感强度降到很低 **且** 长期未被重读 → 标记"封存"(仍在系统中,但不再被主动检索)」
 * (`日记系统.md` L280 表行)＋同件 L284–285「**两处是同一个合取条件**——"低强度"指的是**重读那一刻重新评出的
 * 强度**,不是当初落盘时的强度。」＋`参数清单.md` L354／L654 #75「**合取**」；⚠️ 阈值待定(L354 末列「⚠️(形状已定,阈值待定)」／L560「阈值没定」)⇒ 两个合取项的真值**由调用方给**,本件不落阈值。 */
export interface DiarySealConjuncts {
    readonly longUnread: boolean;
    readonly strengthAtRereadLow: boolean;
}
export interface DiarySealVerdict {
    readonly sealed: boolean;
    readonly code: string;
    readonly reason: string;
}
export declare function sealVerdict(conjuncts: DiarySealConjuncts): DiarySealVerdict;
/** 封存**不改库本体**:它「仍在系统中,但不再被主动检索」(L280 括注)⇒ 只把封存日从可检索面里摘掉。 */
export declare function searchableEntries(library: readonly DiaryEntry[], sealedDates: readonly string[]): readonly DiaryEntry[];
/** **D8 · 销毁＝主动的、不可逆的删除,只有她能执行**(`日记系统.md` L281 表行;同件 L692
 * 「| **销毁**日记 | **只有她** | 那一篇没有了;**她还在** |」)。★ 与「划掉」相反(L199:划掉＝标记、正文保留)
 * ⇒ 把那一篇**从库里去掉**,本文件**不提供恢复入口**(不可逆)。 */
export interface DiaryDestruction {
    readonly library: readonly DiaryEntry[];
    readonly destroyedDate: string;
}
export declare function destroyEntry(library: readonly DiaryEntry[], date: string, actor: '她' | '用户' | '飞升者'): DiaryDestruction;
/** **D9 · Step 7 `self_concept`:只有她能改;形态＝一组陈述,每条带一个确信度**(`日记系统.md` L411
 * 「Step 7 更新自我认知表 `self_concept`(长期记忆第三张表;只有她能改)」;同件 L365 初值／L366 之后／L367 形态)。⚠️ 条数上限未载(`参数清单.md` L355 #76「**设上限**……⚠️(形状已定,数值待定)」)⇒ 本件**不落上限**。 */
export interface SelfConceptStatement {
    readonly statement: string;
    readonly confidence: number;
}
export declare function selfConceptWriteVerdict(actor: '她' | '用户' | '飞升者'): DiaryBackupReadVerdict;
export declare function assertSelfConceptStatements(rows: readonly SelfConceptStatement[]): readonly SelfConceptStatement[];
