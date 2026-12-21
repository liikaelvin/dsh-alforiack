/**
 * core/subconscious/sense-group.ts —— S2 意群切分器（纯函数、零模型、可复现）
 *
 * ## 〔H142·tg〕切分落地：**一个 token 一个意群**（替换 H100／H101 的「证据处切一刀」）
 * H100 落地的是「块内相邻两段都命中词表时，取离中点最近的那**一刀**」——块越长、块数越少，实盘上
 * `开完会趁脑子还热的时候写，别等下午`（16 字）只切出 **2 个意群**，且同句两意群激活次数恒等 ⇒ 丢序退化成位置序。
 * 本轮按 `team/spec-token-groups.md:8` 的字面口径（「切开的**每一段**就是一个意群」）改为：
 * 1. **逐块按词元序列分段，段边界全部落刀**（`tokenSpansOf`）：一个 token 一个意群，不再只取中点那一刀；
 * 2. **「token」在本件的定义**（如实申报，见报告「口径」节）：`segmentWords` 的**每一段**——
 *    命中词表的多字整词是一段，词表未覆盖的**单字**也是一段（词元库没给它证词，也不假装它是词）。
 *    逐段落刀 ⇒ 译文与原文**全量分区**（`model.ts:172` 的 `end-start === text.length` 契约照旧满足）；
 *    仓内通用词表恒 294 条、且只收 ≥2 字词（`wordOrder`），故未登录处必然落到单字段——这是词表缺口的
 *    如实呈现，不是本件另补的词表（词表缺口仍按文件末尾「词表缺口」节申报）。
 *    〔H147·seg〕补一个**默认关**的开关 `SenseGroupSplitRequest.singleCharWords`：关时 `wordOrder` 仍过滤
 *    `<2` 字（逐字节等价于 H143 行为）；开时单字词（`我/会/的/们/都/在/等`）也可命中，用于判据①
 *    「那句切分无单字碎片」——只改「哪些词可命中」，**不改切点/守门/成组规则**。
 * 3. **冷启动兜底（七条规则）的触发条件＝块内 token 段不足两段**（无内部边界可落刀）。**如实说明**：
 *    自本轮起，正文里 ≥2 字的块**恒有** token 边界（未登录字按单字成段）⇒ 七条规则在真实正文上
 *    **不再参与裁决**；规则本体、词表、`word-cut`／`rule-defer` 标记与相关函数**一条未删**，仍由
 *    `app/scripts/h100-token-check.mjs` 的 NC3（关掉 token 层 ⇒ 老切法逐字复现）证明其能切。
 *    这是「按词元库切」这条裁定的直接后果，本件不替它遮掩（报告「未决」节同样登记）。
 *
 * ## 口径（H101 定稿·正式降级）：**意群＝token**
 * **意群＝词元库切出的 token**。依据 `team/spec-token-groups.md` §1：「按词元库切，切开的每一段就是一个意群；
 * 一个意群＝一个 token」（所有者设计·文档未载）。该件**取代** `team/memory-v2-structure.md` §1 的
 * 「意群按七条语法规则切分」——**七条规则不再定义意群，只是词库查不到时的冷启动兜底**。
 * 1. **先词库**：块内相邻两段**都命中词表**时，其段边界就是词元库给的切点（`source='tokens'`）；
 *    这类切点存在时，七条规则**不参与裁决**（其候选逐条记 `rule-defer` 留痕，不静默吞）。
 * 2. **查不到再走规则**：块内**没有**词元证据切点（或证据切点都不满足长度约束）⇒ 走七条规则
 *    （`source=2..6`），行为与引入词元库前逐字相同。**词库全不命中时规则仍能切**——兜底不删。
 * 3. **冲突时词库胜出**：规则候选若落在词条内部（`word-cut`）或与词元边界冲突（`rule-defer`），一律丢弃。
 * 4. **降级≠删除**：七条规则本体、其判定词表（`SENSE_GROUP_WORDS`）与既有测试**一条不动**；
 *    降级的只有**裁决优先级**——「七条规则定义意群」→「七条规则是冷启动兜底」。
 *
 * ## 判据①的打点出口（旁路，不改判定）
 * `splitSenseGroupsTrace(request)` 逐块给出 `source`／`evidenceCount`／`deferredRuleCandidates`：
 * `source='tokens'` ⇒ 词库命中且该块内规则未参与裁决；`evidenceCount=0` ⇒ 走冷启动兜底层。
 * 主流程 `splitSenseGroups` 的输入输出形状**不变**（打点不参与判定，也不写标记）。
 *
 * ## 冷启动兜底规则（原七条口径，已降级：仅在词库查不到时使用）
 * 出处 `team/memory-v2-structure.md` §一「切分信号（纯规则，按优先级）」——**该节关于「由此定义意群」的效力
 * 已由 `team/spec-token-groups.md` 取代**，下面七条保留为兜底规则（编号与原文一致）：
 * - 七条：
 *   1 标点（，。；？！、——）；2 并列连词前后；3 状语独立成块（时间／地点／方式）；
 *   4 主谓之间（主语长 > 约 6 字或带定语）；5 动宾之间（宾语长时切）；6 「的」常是定语边界（「我的猫」不切）；
 *   7 软约束 8–20 字：超 20 字在下一可能边界强切；短于 6 字一般不单独成块。
 * - 同件 §一末「自检（可机检）：一个意群内**不应出现两个主动词**」。
 * - 事件词表：`app/data/word-class.json` 的 `classes.event.words`（66 词，其 `source` ＝
 *   `app/src/core/init/prose-events.ts` 的 `ACTION` 词表原样收录）——本件**逐字照抄**，不新增词。
 *
 * ## 数值纪律（RULES §0.1／§1）
 * 本件出现的数字**全部逐个带出处**，且集中在本块下面四个常量里：
 * - `LEN_TARGET_MIN`／`LEN_TARGET_MAX`（8／20）＝设计件 §一-7 原文「软约束 8–20 字」；
 * - `LEN_FLOOR`（6）＝设计件 §一-7 原文「短于 6 字一般不单独成块」；
 * - `SUBJECT_LONG`（6）＝设计件 §一-4 原文「主语长 > 约 6 字」；
 * - 「两个主动词」＝设计件 §一 原文「不应出现两个主动词」（**计数阈值 2 来自原文，不是拍的**）。
 * 其余判定一律用**比例／序／计数**：动宾切分用「宾语占比 > 1/2」（比例，无阈值常数）；
 * 候选边界取**离算术中点最近者**（比例位置，无阈值常数）；规则优先级用**序**。
 *
 * ## 纪律
 * - **零模型**：不 import 任何模型／网络件。
 * - **纯函数**：不读系统时钟（`t` 由调用方给）、不读环境、不写盘；同输入同输出。
 * - **不静默**：切不开／被并入／自检不过 ⇒ 一律进 `flags`，**不闭嘴塞进上一块就算完**。
 * - **偏移可核**：每个意群给出 `start`／`end`（左闭右开），且 `text.slice(start,end) === 意群.text`；
 *   标点与空白**不进意群文本**（它们是边界，不是组块内容）。
 *
 * ## 词表纪律
 * 除事件词表（有出处，逐字照抄）外，还有六张**判定用词表**：并列连词表／状语引导词表／
 * 「含事件词但本身不是动词」的排除词表／「含连词字但本身不是连词」的排除词表（`NON_CONJUNCTION_WORDS`）／
 * 「的」非边界排除词表／**谓语链**的两张读法表（`COMPLEMENT_ROLE_VERBS`／`AUX_ROLE_VERBS`）。
 * 设计件未给这些表 ⇒ 本件按**团队构造·可调**标注，取最小可用集，行为逐字可由报告里的样例复核。
 *
 * 两张排除词表用的是**同一机制**：把词原位遮成不可命中字符（长度不变 ⇒ 偏移不变），
 * 只挡单字命中，不做分词。另有 `PROTECTED_WORDS`（四表 ∪ 多字连词）∪ **调用方 `lexicon`** 做**词界守门**：
 * 任何规则的候选切点若严格落在这些词内部，丢弃该候选并记 `word-cut`——**不切在词内，且不静默**。
 *
 * ## 词边界保护（H2／T1 追加：先取词，再在词序列上落切点）
 * 上一轮遗留：切点落在多字词内部（核验件 `app/reports/h1-verify.md` s6 的
 * 「…粥一口一口吃｜完然后站起来…」把「吃完」劈开）。本轮修法＝**先取词、后落切点**，两层：
 * 1. **词序列**（`segmentWords`）：用**词表最长匹配、不重叠**把整块切成 `WordSpan`（`known`＝该段是否命中词表）。
 *    词表＝本件已可枚举的**闭类表**（多字连词／多字状语引导词／多字事件词／三张排除词表）
 *    ∪ **仓内既有词表两件**（`app/data/synonyms.json` 的 zh roots ×125、`app/data/word-class.json` 四表 ×91，
 *    H3／U1 追加；逐字照抄，见 `SOURCE_SYNONYM_ROOTS`／`SOURCE_WORD_CLASS_WORDS`）∪ 调用方 `lexicon`；
 *    未命中的字按**单字**成段（`known=false`＝「不是词」，不是「把它当成一个词」）。
 * 2. **切点只许落在词边界**：`chooseBoundary` 的合法偏移＝切分结果里的**段首位置**；任何规则的候选切点
 *    若严格落在某个 `known` 词内部 ⇒ 丢弃并记 `word-cut`（不静默）。H3／U1 起词表已含**仓内既有两件词表**
 *    （`synonyms.json` zh roots ＋ `word-class.json` 四表），故「留‖下」「接‖纳」这类仓内已登记的复合词不再被劈；
 *    词表**仍不含**的复合词（`直接`／`只读`／`拍板` 一类开放类生词）仍可能被切——本件**不自造词表**
 *    （缺依据，见报告未决节）；调用方可用导出的 `checkWordBoundaries` 独立复核「任一切点两侧都是完整词」。
 * 3. **链尾补语不单独成块**（第二层修法，不靠词表）：规则 5 落刀前先吞掉链尾紧跟的**结果补语**
 *    （`完／掉／好／光／住／成／遍`，`RESULT_COMPLEMENT_CHARS`）与体标记 ⇒「吃完」不再被劈开。
 *
 * ## 降级实现（H100 落地 → H101 定稿；措辞来自 `team/spec-token-groups.md`）
 * `:8` 「按词元库切，切开的每一段就是一个意群」⇒ **切点来源是词元序列**，七条规则**降为冷启动兜底**：
 * 1. **词元证据层**（`chooseBoundary` 的第一段）：块内相邻两段**都命中词表**时，其段边界就是词元序列给的切点；
 *    满足 `LEN_FLOOR` 双侧约束的这类切点里取**离块算术中点最近者**（比例位置，同规则候选的取法）。
 *    此时七条规则的候选**一律不采用**（被丢弃者逐条记 `rule-defer`，留在 `flags` 里可追溯——不留痕就是静默吞）。
 * 2. **冷启动层（兜底唯一去处，不删）**：块内**没有**词元证据切点（或证据切点都不满足长度约束）⇒ 走规则 2→3→4→5→6
 *    （本函数第二段），行为与引入词元库前**逐字相同**；规则的词界守门（`word-cut`）照旧生效。
 * 3. 规则**不删**：`SENSE_GROUP_WORDS` 的表一条不动，降级只改**裁决优先级**。
 * 4. **打点**：`splitSenseGroupsTrace` 逐块报 `source`（`'tokens'`／2–6）与 `evidenceCount`，判据①据此机检
 *    「词库命中时不走规则」，不靠读实现猜。
 * 5. 判据方向说明（不夸大）：H100／H101 证的是「有词元证据处，切点由词元序列产生」；**没有**证明「词元库切出的每一段
 *    都等于一个意群」。**〔H142〕该差距已按 §1 字面口径消除**：`tokenSpansOf` 逐段落刀（见文件头 H142 节），
 *    段数＝意群数；仍不成立的只有「块内只有一个 token 时无边界可切」（单字块），本件原样保留、不并块。
 * 6. 「词库全不命中」在本件的实际含义：块内**无相邻双命中词对**（`evidenceCount=0`）。仓内通用词表恒 294 条
 *    （`builtinWords`），故**空 `lexicon` ≠ 全不命中**——判据②的样例按 `evidenceCount=0` 取，不按「空词表」取。
 *
 * ## 词表缺口（如实申报，不自己补）
 * 设计件**没有给「哪些是词」的词表**，也**没有给词表的来源**。本件因此：
 * ① 只用**有出处**的词表：**闭类词表**（连词／状语引导词／代词性排除串等，可枚举）+ 一张照抄的事件词表；
 * ② **不自造词表**（那等于自定口径）；H3／U1 起另接**仓内既有两件词表**（`synonyms.json` zh roots ＋
 *    `word-class.json` 四表，逐字照抄、不改一词）——这是「用仓里已登记的词源」，不是「拍一张词表」；
 *    仍缺表带来的词内切点（`直接`／`只读`／`拍板` 这类开放类生词）已在报告里**量化并逐类列例**；
 * ③ 把「不可切词」做成**调用方入口**（`SenseGroupSplitRequest.lexicon`）：调用方有词表就给，
 *    本件据此丢弃切点并记 `word-cut`（该标记因此有可达输入，不是死码）。
 * ④ 动词侧的自检计数单位是**谓语链**（「看·见」「打·开」「走·过·去」算一条链＝一个主动词），
 *    链边界也就是规则 3／4／5 的锚点 ⇒ 不会把一条链劈成两块。
 */
import { type SenseGroup } from './model.js';
/**
 * 词序列的一段：`[start,end)`（相对被切文本）。
 * `known=true`＝命中词表（是一个**词**）；`known=false`＝词表不认识，按**单字**成段（不是词）。
 */
export interface WordSpan {
    readonly start: number;
    readonly end: number;
    readonly text: string;
    readonly known: boolean;
}
/**
 * 取词：**词表最长匹配、不重叠**（零模型；同输入同输出）。
 * 未命中处逐**单字**成段（`known=false`）——「不认识就不能假装是词」，故它两侧都是**合法切点**
 * （词表缺口的残留因此不被隐藏：见导出的 `checkWordBoundaries`）。
 */
export declare function segmentWords(text: string, lexicon?: readonly string[], allowSingle?: boolean): readonly WordSpan[];
/**
 * **词边界复核**（导出给外部仪器／核验方独立跑，不依赖本件私有函数）。
 * 判据（T1 简报原文）：**任一切点两侧都必须是完整词**——即切点必须是词序列的段边界，
 * 不得落在任何 `known` 词内部。负控制：把切点故意放进词内 ⇒ `ok=false`。
 */
export interface WordBoundaryCut {
    /** 切点（绝对下标）。 */
    readonly pos: number;
    /** 该切点是否合法（两侧都是完整词）。 */
    readonly ok: boolean;
    /** 左侧紧邻的段（切点左近的那个词）。 */
    readonly left: string;
    /** 右侧紧邻的段。 */
    readonly right: string;
    /** 若切点落在词内，这里是那个词的词形；否则 `null`。 */
    readonly insideWord: string | null;
}
export interface WordBoundaryCheck {
    /** 全部切点都合法才为 `true`。 */
    readonly ok: boolean;
    /** 整段文本的词序列（`known=false`＝词表不认识，按单字成段）。 */
    readonly words: readonly WordSpan[];
    readonly cuts: readonly WordBoundaryCut[];
    /** 落在词内的切点个数（＝ `ok` 为 false 时的违反条数）。 */
    readonly violations: number;
}
export declare function checkWordBoundaries(text: string, spans: readonly {
    readonly start: number;
    readonly end: number;
}[], lexicon?: readonly string[]): WordBoundaryCheck;
/** 自检读数：一个意群内出现了几个主动词。 */
export interface ActiveVerbCheck {
    readonly text: string;
    /** 判据：主动词**至多 1 个**（设计件 §一「不应出现两个主动词」）。 */
    readonly ok: boolean;
    /**
     * **谓语链**的原文片段（按出现序），不是单字命中。
     * 「看见」→ `['看见']`（一条链）；「她又吃又喝」→ `['吃','喝']`（两条链）。
     */
    readonly verbs: readonly string[];
}
/**
 * 自检（可机检）：一个意群内**不应出现两个主动词**。
 * 纯函数、不抛错、只报读数 —— 调用方（切分器／入库／核验）都用这一份判据。
 * 计数单位＝**谓语链**（同一条链只算 1 个主动词），判据本身（`>1` 即红）逐字来自设计件。
 */
export declare function checkActiveVerbs(text: string): ActiveVerbCheck;
/** 同上，但**违反即抛**（供负控制与入库前守门用；抛法同仓 `[subconscious]` 前缀）。 */
export declare function assertOneActiveVerb(text: string): void;
/** 切分规则号（1 标点＝切块阶段；7＝软约束＝收尾阶段；此处只产出 2–6 的候选）。 */
type SplitRule = 2 | 3 | 4 | 5 | 6;
/**
 * 切点来源：`'tokens'`＝**词元序列**给的边界（`team/spec-token-groups.md:8`，优先）；
 * `2`–`6`＝七条规则里的某一条（只在无词元证据处做冷启动兜底）。
 */
type SplitSource = SplitRule | 'tokens';
/**
 * 在块 `[start,end)` 里按规则优先级（2→3→4→5→6）挑一个切点：
 * 先取**优先级最高且有候选的规则**，再在该规则的候选里取**离块算术中点最近**者
 * （比例位置；并列时取靠前者，保证可复现）。两侧都须 ≥ `LEN_FLOOR` 才算数。
 *
 * 规则 6 另加一条下界：切点右侧也须 ≥ `LEN_TARGET_MIN`（软约束下界，设计件 §一-7）。
 * 理由（团队构造·可调）：`的` 是定语边界，切在「的」后会让中心语只剩余几字（「外面的」｜「雨声」），
 * 不成意群；右侧不足软约束下界时**宁可不切**——不切也是一条明确判据，不是静默。
 *
 * **词界守门**（对所有规则生效，H2／T1 改为「先取词」驱动）：块先经 `chunkWords` 切成**词序列**，
 * 合法偏移＝词段的**段首**；候选切点若严格落在某个 `known` 词内部 ⇒ 丢弃并写进 `rejects`
 * （调用方转成 `word-cut`）。宁可少切一刀，也不切在词内。
 *
 * 谓语链内部不会被切：规则 3／4 的锚点是**链首**、规则 5 的锚点是**链尾（并吞链尾补语后）**，
 * 候选天然落在链边界上（「看·见」这类两词链不再被劈成两块——R2 的 A9 就是被劈的实例）。
 */
/**
 * **打点记录**：一次切点裁决的来历（判据①「词库命中时不走规则」的可核读数）。
 * 只由 `splitSenseGroupsTrace` 收集；主流程 `splitSenseGroups` 不产出它（输入输出形状不变）。
 */
export interface SenseGroupBoundaryChoice {
    /** 该次裁决所在的块区间（绝对下标，左闭右开）。 */
    readonly chunkStart: number;
    readonly chunkEnd: number;
    /** 选中的切点（绝对下标）。〔H142〕`source='tokens'` 时块内有**多**刀，本格只记**第一个**切点；
     *  该块的刀数见 `evidenceCount`。 */
    readonly pos: number;
    /** `'tokens'`＝词元库（词元序列）赢；`2`–`6`＝冷启动兜底层的那条规则。 */
    readonly source: SplitSource;
    /** `source='tokens'` ⇒ 该块 token 边界数（＝该块意群数 − 1）；兜底层 ⇒ `0`。 */
    readonly evidenceCount: number;
    /** 该块内被词元证据压掉、记入 `rule-defer` 的规则候选条数。 */
    readonly deferredRuleCandidates: number;
}
/** 一个切出的字符区间（左闭右开；`text.slice(start,end)` 即意群原文）。 */
export interface SenseSpan {
    readonly text: string;
    readonly start: number;
    readonly end: number;
}
/** 如实申报的「没做成」记录种类。 */
export type SplitFlagKind = 
/**
 * 短于 `LEN_FLOOR` 且两侧都是标点／句界，无处可并 ⇒ 只能单独成块（**记录在案，不静默**）。
 * 注：规则 2–6 的切点本身要求两侧都 ≥ `LEN_FLOOR`，故**不会**切出更短的碎块；
 * 本标记只可能来自标点边界（规则 1）切出的原子块。
 */
'short-standalone'
/** 超 20 字且块内**无可用的规则 2–6 边界**，只能原样留成一意群（设计件 §一-7「超 20 字在下一可能边界强切」——无边界可强切）。 */
 | 'overlong'
/** 自检红：该意群内含两个以上主动词（设计件 §一 自检）。 */
 | 'two-verbs'
/**
 * 某条规则的候选切点**落在受保护词内部**（温和／参与／同意／而且……），已丢弃该候选。
 * 记录在案＝不静默：这一刀本来会被切在词内，现在不切（改走下一条规则或留原样）。
 */
 | 'word-cut'
/**
 * 七条规则的候选**让路**给词元序列给的切点（H100：`team/spec-token-groups.md:8` 词元库优先）。
 * 记录在案＝不静默：这一条规则的这一刀本来要切在这里，现在由词元边界决定（`start/end` 覆盖整块）。
 */
 | 'rule-defer';
export interface SplitFlag {
    readonly kind: SplitFlagKind;
    readonly start: number;
    readonly end: number;
    readonly text: string;
    readonly note: string;
}
/** 切分请求：意群的身份字段（`sentenceId`／`t`／`f`／`scopes`）由调用方给，切分器不造。 */
export interface SenseGroupSplitRequest {
    readonly text: string;
    readonly sentenceId: string;
    readonly t: number;
    /** 烂度 0–1（S1 `SenseGroup.f`；切分器不改写它，只透传）。 */
    readonly f: number;
    readonly scopes: readonly string[];
    /**
     * **调用方给的不可切词表**（可缺省＝空表＝只用内置表）。
     *
     * 为什么由调用方给而不内置：设计件 §一 只给七条规则，**没有给词表来源**（见报告 §7 未决第 1 条）；
     * 本件不自造词表（那等于自定口径）。缺表时的残留已在报告里量化（动词侧词内切点），
     * 给表后这些切点会被 `word-cut` 守门丢弃**并标记**（不静默）。
     * 缺省（`singleCharWords` 不为 true）时**只接受长度 ≥2 的词**，单字与空串忽略；
     * 打开 `singleCharWords` 后单字词也接受（见下一格）。
     */
    readonly lexicon?: readonly string[];
    /**
     * 〔H147·seg〕**单字词开关**（默认 `false`）。
     *
     * 为什么加：所有者判据①要求「开完会的时候朋友们都在等我」切分**无单字碎片**，而 H143 口径下
     * `wordOrder` 恒过滤 `<2` 字（`sense-group.ts` 文件头）：`会/的/们/都/在/等/我` 这类单字词永远
     * `known=false`，只换词表达不成判据①。
     * - `false`（缺省）⇒ **逐字节等价于 H143 行为**（既有夹具 100／142／143 不受扰动）；
     * - `true` ⇒ 单字词形也参与最长匹配；**只改「哪些词可命中」，不改切点/守门/成组规则**。
     * 上线与否属装配决策（本件不自定默认值）。
     */
    readonly singleCharWords?: boolean;
}
/** 切分结果：意群 ＋ 区间 ＋ 如实申报的未成项。 */
export interface SenseGroupSplit {
    readonly groups: readonly SenseGroup[];
    readonly spans: readonly SenseSpan[];
    readonly flags: readonly SplitFlag[];
    /** 自检结论：所有意群都至多 1 个主动词才为 true。 */
    readonly selfCheckOk: boolean;
}
/**
 * 切一句原文为意群（**纯函数**：同输入同输出，不取时钟、不读环境、不写盘）。
 *
 * 顺序（H142：**先词元库逐段落刀（一个 token 一个意群），块内不足两段才走规则**）：
 * 1 标点 →（逐块）**词元序列的段边界全部落刀**；块内 token 段不足 2 ⇒ 无内部边界，回落
 * 2 并列连词 → 3 状语独立 → 4 主谓之间 → 5 动宾之间 → 6「的」边界 →
 * 7 软约束（短块／超长无边界如实标记；只在兜底那一支记）。
 * 最后跑 §一 自检：每个意群都跑 `checkActiveVerbs`，不过则记 `two-verbs`。
 */
export declare function splitSenseGroups(request: SenseGroupSplitRequest): SenseGroupSplit;
/** 打点结果：主流程输出原样 ＋ 逐块裁决来历（**判定不变**，只多一份可核读数）。 */
export interface SenseGroupSplitTrace {
    /** 与 `splitSenseGroups(同一 request)` 逐字相同的切分结果（打点不参与判定）。 */
    readonly split: SenseGroupSplit;
    /** 逐块裁决记录，按块起点／递归顺序排列。 */
    readonly choices: readonly SenseGroupBoundaryChoice[];
    /** 由词元库给出切点的次数（判据①：>0 且 `ruleBoundaries=0` ⇒ 该句规则全程未参与裁决）。 */
    readonly tokenBoundaries: number;
    /** 走冷启动兜底层的次数（判据②：块内无词元证据时规则仍切得动）。 */
    readonly ruleBoundaries: number;
}
/**
 * **判据①打点入口**：与 `splitSenseGroups` 同一次切分，额外返回逐块 `source`／`evidenceCount`。
 * 为什么另开一口而不改主流程输出：主流程的 `groups`／`spans`／`flags` 形状被 S3／S4 依赖，
 * 打点属于仪器需求，不该混进产品输出（也不该因此改任何既有断言）。
 */
export declare function splitSenseGroupsTrace(request: SenseGroupSplitRequest): SenseGroupSplitTrace;
/**
 * 只要区间（供 S3 入库自行拼 `SenseGroup` 时复用同一份切分）：与 `splitSenseGroups` 的 `spans` 逐字相同。
 * `lexicon` 与 `SenseGroupSplitRequest.lexicon` 同一份（缺省＝只内置表）。
 */
export declare function splitSenseSpans(text: string, lexicon?: readonly string[]): readonly SenseSpan[];
/** 判据用的软约束读数（报告里打印用；不影响切分结论）。 */
export declare const SENSE_GROUP_LIMITS: Readonly<{
    lenTargetMin: 8;
    lenTargetMax: 20;
    lenFloor: 6;
    subjectLong: 6;
}>;
/**
 * 判定用词表（只读导出，供**外部仪器**独立复核——不必读私有实现）。
 * 全部为**团队构造·可调**；事件词表不在此导出（它是照抄件，见文件头出处）。
 * `complementRoleVerbs`／`auxRoleVerbs`／`chainGlueChars` 是**谓语链判据**的三张表：
 * 外部仪器可以据此独立复算「哪两个动词算同一条链」，不必依赖本件的私有函数。
 */
export declare const SENSE_GROUP_WORDS: Readonly<{
    conjunctions: readonly string[];
    nonConjunctionWords: readonly string[];
    nonVerbWords: readonly string[];
    deExcludes: readonly string[];
    protectedWords: readonly string[];
    complementRoleVerbs: readonly string[];
    auxRoleVerbs: readonly string[];
    chainGlueChars: "起上下出进到开回了着过得到";
    complementGap: 2;
    /** H2／T1：结果补语字（规则 5 落刀前吞掉的链尾）＋ 链尾尾串（体标记 ∪ 结果补语）。 */
    resultComplementChars: "完掉好光住成遍";
    chainTailChars: "了着过得到完掉好光住成遍";
    /** H2／T1：词序列用的**内置词表**（＝多字连词／多字状语引导词／多字事件词／三张排除词表的并集，不自造词）。 */
    builtinWords: readonly string[];
    /**
     * H3／U1：**仓内既有词表的两件原表**（逐字照抄，供外部仪器直接与 `app/data/*.json` 对账，
     * 不必读私有实现）。`builtinWords` ＝ 其余表 ∪ 这两件的并集（去重后按长度降序）。
     */
    sourceSynonymRoots: readonly string[];
    sourceWordClassWords: readonly string[];
}>;
export {};
