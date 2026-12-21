/**
 * core/subconscious/recall.ts —— U3「点亮 ＋ 二部图扩散 ＋ 注意力窗口 ＋ 交叉确认 ＋ §8.5 交付文本」
 * （纯函数·零模型·零魔数·只读·不落盘）
 *
 * ## 口径出处（不新造）
 * - `team/memory-v2-structure.md` §六「联想＝二部图扩散，由注意力窗口收口」：
 *   ①线索碰触点⇒点亮；②把它绑着的细节拉出来；③这些细节也被别的点绑着⇒那些点顺带点亮；④继续扩散直到窗口铺满。
 *   「**只有一种边**：细节—记忆点（绑定）。点与点之间不存边，关联算出来（共用细节即桥）。」
 * - §六「注意力逐层分配」＋「**注意力窗口没有“容量常数”**：总注意力＝1（无量纲）；每个被点亮者占的份额
 *   ＝**其强度占比**（按命中率）」＋「唤醒高⇒排序截断的位置上移（只有最强的那条能进），平静⇒截断位置下移」。
 * - §六「交叉确认」：多个点同时激活 ⇒ 取它们各自绑定细节的**交集** ⇒ 交集上「支撑度＝参与点数×各自强度」
 *   ⇒ 支撑度最高的一片＝注意力重心。
 * - §五：强度＝`hitCount ÷ seenCount`（比例，不存字段）；比较强弱**先看最近有没有亮过（序），再看强度**。
 * - §8.5「交给表达层的格式（定稿）」：纯文本、分条、不标层级、**顺序＝注意力份额顺序**、不给数字、
 *   除乱码图例外不给任何解释。
 * - 批任务 U3 简报：扩散「**只走一跳到两跳**，由窗口收口决定何时停」；「输出时把交集内容排在最前」。
 * - **E4（本批改动）**：§八-2「交出：被点亮的点、**还读得出的细节**、情绪标签、以及『哪里空了』」
 *   ＋ §8.5 规矩 3「空位不另写说明：烂的是 `▓`，涂黑是 `▩`，**读不出就不列**」
 *   ＋ §七.1／§七.3（可读度＝两个计数之比；侵蚀比例＝`1 − 可读度`，按意群内顺序换 `▓`）
 *   ⇒ 读出时**按字过滤**（H4-D 订正，取代此前的「按可读度过滤」）：意群内**已无可读字（全 `▓`／空白）**
 *   ＝读不出 ⇒ **不列**；**只要还剩一个可读字**（哪怕可读度极低）⇒ 半烂 ⇒ 用 `▓` 文本**照列**。
 *   **可读度只驱动侵蚀比例，不兼作「读不出」的判据**；判据的唯一实现在 `./read-state.ts`。
 *   本件**不复算**可读度（只用 E1 `readability.ts`），**不复算**替换（只用 E2 `erode.ts`）。
 *
 * ## 纪律（逐条对应本轮硬纪律）
 * - **零模型**：不 import 任何 model／adapter／网络；本件不调模型。
 * - **零魔数**：本件**没有**阈值、权重、容量常数、相似度分数。出现的数只有三类：
 *   ① `1`＝总注意力（§六原文）；② `2`＝扩散跳数上限（简报原文「一拍到两跳」）；③ 计数与比例（n／⌈n·(1−唤醒)⌉）。
 *   **唤醒度由调用方给**（0–1 比例，来自情绪层；本件不发明默认值——缺它本件不下结论，抛）。
 * - **纯函数**：不读时钟／环境／随机／网络；同输入**逐字**同输出；排序键全序（含并列定序键），不用 `localeCompare`。
 * - **只读**：不改 `hitCount`／`seenCount`／`touchpoints`／`lastLitAt`／`bindings`（强化写回归 T2 `point.ts`）；
 *   传入的 `Store` 一个字段都不动，返回的每个对象都是新冻结对象。
 *
 * ## 本批**未接**（如实申报，不假装有依据）
 * - **`▩`（涂掉了／读不出）不产生**：`▩` 属日记机制（`team/mechanism-diary.md`），本件只产生 `▓`；
 *   原文自带 `▩` 时原样透传。日记分支不在本单。
 * - **日记分支**（§8.5 第二段）不在本单（U4／`deliver.ts` 的事）；本件只产出**常态段**。
 * - **层的匹配序**（C1 改动，口径＝`team/memory-v2-structure.md` §六「**匹配顺序＝由抽象到具体（认知惯性）**」）：
 *   线索**先碰概念层，再整句层，最后意群层**（序常量取自 `./layers.ts` 的 `LAYER_ORDER`，本件不另立一份）。
 *   每一层各自跑一遍 T3（`matchTouchpoints`）——层内仍是**字面包含**，未放宽、未加同义词表；
 *   某层查完后**窗口已填到不能再放**（`windowSlots ≥ 候选数`，见 `RecallLayerReading.windowFilled`）
 *   ⇒ **短路**：不再往下层查（上层命中即可用，不强求下层）。
 *   短路只停**层的探查**，不停 §六 的**二部图扩散**（扩散走的是细节桥，与线索匹配是两回事）。
 *   份额仍在**同一窗口内**按强度占比分配（不按层再分一份窗口；§六「总注意力＝1」）。
 * - **没有切出意群的句子**（`senseGroups` 里查不到它的意群）**无从计量**：既不判「读不出」也不判「读得出」，
 *   本件按**原样列出**并标 `measured=false`（团队构造·可调，见报告未决节；不发明可读度）。
 * - **激活时机**不在本件：可读度=0（未登记／从未激活）的意群一律「读不出」⇒ 不列；
 *   新入库的意群何时被激活（`readability.activateSenseGroup`）由入库／点亮路径决定，本件不代激活。
 */
import { type ReadState } from './erode.js';
import { type DetailMReading } from './detail-m-erosion.js';
import { type Detail, type MemoryLevel, type MemoryPoint, type SenseGroup, type Store } from './model.js';
import { type RetentionParams } from '../numeric/retention-curve.js';
import { type ReadabilityLedger } from './readability.js';
/**
 * 一次联想的**判据序**（逐条对应 §六 的判据；导出只为可对账，不改判据）。
 * ① `clue-hit`：线索→触点字面匹配（T3 `matchTouchpoints`，长的触点优先）；命中的点被点亮，`hop=0`；
 *    **按 `RECALL_LAYER_ORDER` 逐层跑**（概念→整句→意群；每层内部只与本层点比）；
 * ② `layer-short-circuit`：每查完一层就判一次「窗口是否已填到不能再放」（`windowSlots ≥ 候选数`）；
 *    填满 ⇒ **不再往下层查**（C1 新增；只停层的探查，不停扩散）；
 * ③ `bind-diffuse`：点→它绑定的细节→**也被别的点绑着**的那些点⇒顺带点亮（`hop+1`，**只走 1–2 跳**）；
 * ④ `window-close`：窗口容量＝`⌈n·(1−唤醒)⌉`（n＝当前候选点数，**比例＋计数，无容量常数**）；
 *    新一跳的候选**一个都进不了窗口** ⇒ **收口即停**（不再往下跳）；
 * ⑤ `share`：份额＝该点强度 ÷ 窗口内强度之和（**Σ份额＝1**；一个点都没点亮 ⇒ 无可分配，Σ＝0）；
 *    强度全为 0 ⇒ 按点数均分（比例，非魔数）；
 * ⑥ `cross-confirm`：窗口内 ≥2 点共同绑定的细节＝交集，支撑度＝参与点数×各自强度之和；
 * ⑦ `emit`：交集内容排最前，其余按**份额序**；分条、不标层级、不给数字（§8.5）。
 */
export declare const RECALL_ORDER: readonly ["clue-hit", "layer-short-circuit", "bind-diffuse", "window-close", "share", "cross-confirm", "emit"];
/**
 * 层的匹配序：**由抽象到具体**（§六「线索先碰概念层，再整句层，最后意群层」）。
 * 常量**直接引用** `./layers.ts` 的 `LAYER_ORDER`（三层只有一处定义，本件不另立一份）；
 * 导出只为让外部仪器按同一份序对账。
 */
export declare const RECALL_LAYER_ORDER: readonly MemoryLevel[];
/** 扩散跳数上限＝**2**（U3 简报「只走一跳到两跳」；不是可调参数）。 */
export declare const MAX_DIFFUSE_HOPS = 2;
/** §8.5 的标题行与**唯一**说明行（逐字照抄定稿，不重写、不改标点）。 */
export declare const RECALL_HEADER = "\u8BB0\u5FC6\u4E2D\u6D8C\u73B0\u51FA\uFF1A";
export declare const RECALL_LEGEND = "\uFF08\u2593\uFF1D\u8BB0\u4E0D\u6E05\u4E86\uFF1B\u25A9\uFF1D\u6D82\u6389\u4E86\uFF0C\u8BFB\u4E0D\u51FA\uFF09";
/** 一次联想的输入（全部由调用方给；本件不取默认值、不读时钟）。 */
export interface RecallRequest {
    /** 线索＝**一句话**（§六「① 线索碰到某个记忆点的触点」）。 */
    readonly clue: string;
    /**
     * 当前**唤醒度**，0–1 **比例**（§六「唤醒高⇒截断位置上移」）。**无默认值**：
     * 仓内没有「默认唤醒度」的依据 ⇒ 不给就抛（不发明数值）。
     */
    readonly arousal: number;
    /**
     * E1 的可读度台账（E4 起**必填**）：读出按它**按可读度过滤**。
     * **无默认值**——不传就抛；「没有台账」不等于「全都读得出」，本件不发明一档「默认全可读」。
     * 空台账 ⇒ 每个意群 `readable=0`（E1 的 `readabilityOf(0,0)`）⇒ 全部意群「读不出」⇒ 不列。
     */
    readonly readability: ReadabilityLedger;
    /**
     * **层的匹配序**（可选；缺省＝`RECALL_LAYER_ORDER`＝概念→整句→意群）。
     *
     * 存在只为**核验负控制**（V⑥：「把顺序改成先意群后概念 ⇒ 点亮数应变少」）能一次跑出对照，
     * **产品路径不传**（`shadow-read.ts` 等调用点均不传 ⇒ 恒走认知惯性序）。
     * 收严校验：必须是三层的**排列**（`LAYER_LEVELS` 全在、不重、不增不减）——
     * 不许用它「只查某一层」来冒充命中。
     */
    readonly levelOrder?: readonly MemoryLevel[];
    /**
     * 〔H91·fw〕读侧 **`m` 支路**的注入（**默认关**：不给 ⇒ 原路 `erodeByReadable` ＋ 台账 `f`，
     * 逐字不变）。给了 ⇒ `detailViewOf` 把**这一条细节**交给 `./detail-m-erosion.ts`。
     * 三个字段都无默认值：曲线四参数产品链**一个数都没有**（`RETENTION_PARAM_PENDING`）、
     * 龄期与丢序也不许本件自己造 ⇒ 缺即抛。
     */
    readonly mErosion?: RecallMErosion;
}
/**
 * 〔H91·fw〕`m` 支路的注入面（`team/spec-forgetting.md:13-16`）：
 * - `params`：曲线四参数（`requireRetentionParams` 校验，缺哪项点名哪项）；
 * - `elapsedSecondsOf`：某条细节的**龄期**（秒，由调用方给时钟；本件不读时钟）；
 * - `orderOf`：该细节意群**丢序**（`sentenceId@start` 的**全序**，升序＝最不重要在前；
 *   意群重要度全仓无来源，故只能注入，见 `./erode-by-m.ts` 头注）。
 */
export interface RecallMErosion {
    readonly params: RetentionParams;
    readonly elapsedSecondsOf: (detailId: string) => number;
    readonly orderOf: (detail: Detail, senseGroups: readonly SenseGroup[]) => readonly string[];
    /** 〔H137〕情绪强度（0–1；喂曲线第 2 项「情绪调制」）。由调用方注入，缺了算不出 m。 */
    readonly emotionStrengthOf: (detailId: string) => number;
    /**
     * 〔H170〕**该细节是否被覆盖**（被 ≥1 个记忆点绑定）——喂遗忘下界二分 `L = covered ? coveredFloor : uncoveredFloor`。
     * 由装配点按 `Store` **现算**（`activation-stack.ts:coveredDetailIdsOf`），每次现算、不缓存；
     * 本件不读 `Store`、不缓存，缺注入 ⇒ 抛（`detailMViewOf` 的覆盖事实必填）。
     */
    readonly coveredOf: (detailId: string) => boolean;
}
/**
 * 一个意群在**这次读出**里的样子（逐字来自 E1 的可读度 ＋ E2 的侵蚀结果，本件不复算）：
 * - `readable`：可读度（E1 `readabilityOfSense`；未登记 ⇒ `0`）。
 *   〔H91·fw〕`m` 支路下**不读台账**：按整组丢 ⇒ 只取 `0`（无一个可读字）或 `1`，由文本判（`hasReadableChar`）；
 * - `state`：E2 的三态（`readable`／`half`／`unreadable`，按**字**判）；
 * - `text`：该意群被侵蚀后的文本（半烂／读不出时含 `▓`；`readable=1` 时逐字＝原文）；
 * - `replacedCount`／`replaceableCount`：E2 的读数，供核验方对账（不参与判断）。
 */
export interface RecallSenseView {
    readonly sentenceId: string;
    readonly start: number;
    readonly end: number;
    readonly readable: number;
    readonly erosionRatio: number;
    readonly state: ReadState;
    readonly text: string;
    readonly replacedCount: number;
    readonly replaceableCount: number;
}
/**
 * 一条细节（一句原文）在**这次读出**里的样子：
 * - `listed`：**列不列**（§8.5 规矩 3「读不出就不列」）。`measured=false` 的句子按原样列出；
 * - `measured`：这句话有没有意群可计量（`false`＝查不到它的意群，无从判可读度 ⇒ 不判、不改）；
 * - `text`：拼好的整句——各意群段换成侵蚀后的文本，**意群以外的字原样保留**（不改写、不重排）；
 * - `readableSenseCount`／`unreadableSenseCount`：**还有一个可读字**／**已无可读字（全 `▓`／空白）**的意群数
 *   （H4-D：以字为准，与三态互校；不是按可读度比例切）。
 */
export interface RecallDetailView {
    readonly detailId: string;
    readonly listed: boolean;
    readonly measured: boolean;
    readonly text: string;
    readonly senseGroups: readonly RecallSenseView[];
    readonly readableSenseCount: number;
    readonly unreadableSenseCount: number;
    /**
     * 〔H91·fw〕这次读出走的**哪条支路**：`'ledger'`＝原路（按可读度台账 `f` 按字侵蚀，缺省不下发）；
     * `'m-erosion'`＝注入 `mErosion` 时的按 `m` 意群侵蚀（见 `./detail-m-erosion.ts`）。
     */
    readonly path?: 'ledger' | 'm-erosion';
    /** 〔H91·fw〕`m` 支路的读数（`m`／`τ`／保留率／替换字数）；原路无此键。 */
    readonly mReading?: DetailMReading;
}
/** 没被列出的绑定（**如实记账**，不静默丢）：`dangling`＝`Store.details` 里没这条句；`unreadable`＝全部意群读不出。 */
export declare const RECALL_OMISSION_REASONS: readonly ["dangling", "unreadable"];
export type RecallOmissionReason = (typeof RECALL_OMISSION_REASONS)[number];
/** 一条「没列出来」的记账（挂在**窗口内**的某点上）。 */
export interface RecallOmission {
    readonly pointId: string;
    readonly detailId: string;
    readonly reason: RecallOmissionReason;
}
/** 逐条读数的形状（外部仪器可独立复算）。 */
export interface RecallEntry {
    readonly pointId: string;
    /** 点的文本（原样，不改写）。 */
    readonly pointText: string;
    readonly level: MemoryPoint['level'];
    /** 强度＝`hitCount ÷ seenCount`（0–1 比例；`seenCount===0` 时按 `0` 计入，见 `strengthOf`）。 */
    readonly strength: number;
    /** 份额＝强度 ÷ 窗口内强度之和（Σ＝1；强度全 0 时＝1/点数）。 */
    readonly share: number;
    /** 点亮跳数：`0`＝线索直接点亮，`1`／`2`＝扩散顺带点亮。 */
    readonly hop: number;
    readonly lastLitAt: number | null;
    /** 它绑定的句 id（顺序＝绑定序，去重）。 */
    readonly boundDetailIds: readonly string[];
    /**
     * 它绑定、**还读得出**且**在 `Store.details` 里读得到**的细节文本（顺序＝绑定序）。
     * E4 起：文本是**按可读度侵蚀之后**的（半烂含 `▓`）；**读不出的意群所在句若整句都读不出 ⇒ 不在这里出现**。
     */
    readonly detailTexts: readonly string[];
    /** 它绑定的每条细节的**读出视图**（含未列出的；顺序＝绑定序，与 `boundDetailIds` 对齐）。 */
    readonly detailViews: readonly RecallDetailView[];
}
/** 窗口外的候选（如实列出；不是错误）。 */
export interface RecallDropped {
    readonly pointId: string;
    readonly hop: number;
    /** `window-full`＝窗口容量已满；本批只有这一个原因（不设别的剔除口径）。 */
    readonly reason: 'window-full';
}
/** 交叉确认的一条：≥2 个被点亮（且在窗口内）的点共同绑定的**同一块细节**。 */
export interface RecallIntersection {
    readonly detailIds: readonly string[];
    /** 交集细节的原文（顺序＝`detailIds` 序）。 */
    readonly detailTexts: readonly string[];
    /** 参与的点 id（顺序＝份额序）。 */
    readonly pointIds: readonly string[];
    /** 支撑度＝**参与点数 × 各自强度之和**（§六「支撑度＝参与的点数×各自强度」；比例·计数，无阈值）。 */
    readonly support: number;
}
/** 一层查完后的读数（C1：层的匹配序与短路的**唯一**证据；外部仪器可独立复算）。 */
export interface RecallLayerReading {
    readonly level: MemoryLevel;
    /** 本层被线索**直接**点亮的点（T3 命中序；不含扩散点、不含上层已点亮的点）。 */
    readonly hitPointIds: readonly string[];
    /** 本层查完后累计的候选点数（含之前各层）。 */
    readonly candidateCount: number;
    /** 本层查完后的窗口容量＝`⌈候选数·(1−唤醒)⌉`（下限 1、上限候选数；0 个候选 ⇒ 0）。 */
    readonly windowSlots: number;
    /** 窗口是否已**填到不能再放**（`候选数 > 0` 且 `windowSlots ≥ 候选数`）⇒ 短路判据。 */
    readonly windowFilled: boolean;
}
/** 一次联想的完整结果（全是新冻结对象；输入 `Store` 不动）。 */
export interface RecallResult {
    readonly clue: string;
    readonly arousal: number;
    /** 实际使用的**层匹配序**（缺省＝`RECALL_LAYER_ORDER`；核验负控制可传另一排列）。 */
    readonly levelOrder: readonly MemoryLevel[];
    /** **真查过**的层（按序；被短路截断时是 `levelOrder` 的前缀）。 */
    readonly levelsProbed: readonly MemoryLevel[];
    /** 每查过一层的读数（与 `levelsProbed` 一一对齐、同序）。 */
    readonly layerReadings: readonly RecallLayerReading[];
    /** 是否因「窗口已填满」而**没往下层查**。 */
    readonly shortCircuited: boolean;
    /** 触发短路的层（未短路 ⇒ `null`）。 */
    readonly shortCircuitLevel: MemoryLevel | null;
    /** 窗口内被点亮的点，**按份额降序**（并列 → `lastLitAt` 降序 → `id` 码位升序）。 */
    readonly lit: readonly RecallEntry[];
    /** 候选里有、窗口里没有的点（按同一比较器排序）。 */
    readonly dropped: readonly RecallDropped[];
    /** 交叉确认（按支撑度降序；并列 → 首条细节 id 码位升序）。 */
    readonly intersections: readonly RecallIntersection[];
    /** §8.5 条目文本（**交集内容在最前**，其余按份额序；不带 `- ` 前缀、不带数字、不标层级）。 */
    readonly items: readonly string[];
    /** §8.5 常态段**整段文本**（`renderRecallText` 的输出，逐字相同）。 */
    readonly text: string;
    /** 实际走了几跳（0＝线索命中后窗口即收口／无扩散；上限 `MAX_DIFFUSE_HOPS`）。 */
    readonly hopsRun: number;
    /** 窗口容量（＝`⌈候选数·(1−唤醒)⌉`，下限 1、上限候选数）。 */
    readonly windowSlots: number;
    /** 候选点数（窗口前）。 */
    readonly candidateCount: number;
    /** 窗口内强度之和（份额的分母；＝0 时走均分）。 */
    readonly strengthSum: number;
    /** 窗口是否**由一次新跳全部落选**而收口（§六「直到注意力窗口铺满」）。 */
    readonly closedByWindow: boolean;
    /** E4：「没列出来」的绑定记账（只记**窗口内**的点；悬空绑定与整句读不出各一条）。 */
    readonly omitted: readonly RecallOmission[];
    /** E4：本次实际**列出来**的细节条数（＝`items` 的来源条数，去重前）。 */
    readonly listedDetailCount: number;
    /** E4：全部意群都读不出的句数（＝被过滤掉的句数，不含悬空）。 */
    readonly unreadableDetailCount: number;
}
/**
 * **一条细节的读出视图**（本件唯一的过滤判据；纯函数，入参一个字段都不改）。
 *
 * - 每个意群：可读度问 E1 的台账（`readabilityOfSense`），三态与 `▓` 文本问 E2（`erodeByReadable`）；
 * - 意群以外的字**原样保留**（不改写、不重排、不补字）；
 * - **列不列**（H4-D：**以字为准**）：`senseGroups` 非空时，**至少一个意群还有一个可读字** ⇒ 列；
 *   每一个意群都**已无可读字**（全 `▓`／空白）⇒ **不列**（§8.5 规矩 3「读不出就不列」）。
 *   判据是 `read-state.ts` 的 `hasReadableChar`，**不是**比例、**不是**可读度阈值；
 *   同时与 E2 的三态**互校**（不一致即抛，不静默——那是两处判据又不同源的信号）。
 *   `senseGroups` 为空 ⇒ **无从计量**：`measured=false`、**原样列出**（不发明可读度）。
 *
 * 不变量（坏了就抛，不静默）：意群必须属于这句、偏移在句内、`text.slice(start,end)` 逐字＝意群原文、
 * 彼此不重叠。
 */
export declare function detailViewOf(detail: Detail, groups: readonly SenseGroup[], ledger: ReadabilityLedger, mErosion?: RecallMErosion): RecallDetailView;
/**
 * 按 §8.5 把一次结果渲染成**纯文本**：
 *
 * ```
 * 记忆中涌现出：
 * - ……
 * （▓＝记不清了；▩＝涂掉了，读不出）
 * ```
 *
 * 规矩：分条、**不标层级**、顺序＝份额顺序（交集内容在最前）、**不给数字**、除乱码图例外**不给任何解释**。
 * **无条目**时只给标题与图例（§8.5 未规定空段写法 ⇒ 不发明"什么都没想起来"之类的解释句）。
 * 同一结果两次渲染**逐字相同**（无时间、无随机、无 locale 依赖）。
 */
export declare function renderRecallText(result: RecallResult): string;
/**
 * **一次联想**：线索 → 点亮 → 一到两跳扩散 → 注意力窗口收口 → 交叉确认 → §8.5 条目与文本。
 *
 * 只读：不改 `Store`、不改任何点字段（强化写回归 T2）；返回全新冻结对象。
 * 判据序＝`RECALL_ORDER`；扩散上限＝`MAX_DIFFUSE_HOPS`；窗口容量＝`⌈n·(1−唤醒)⌉`（比例＋计数）。
 */
export declare function recall(store: Store, request: RecallRequest): RecallResult;
/**
 * 断言一个值是**合法的联想结果**：份额之和＝1、份额与强度占比一致、窗口内按份额序、
 * 被点亮集合＝窗口内集合（互不重叠）、文本逐字等于按 §8.5 重渲染的结果。
 *
 * 负控制思路：把任一 `share` 改大／把 `lit` 打乱顺序／把 `text` 里的图例删掉 ⇒ 必抛。
 */
export declare function assertRecallResult(value: unknown): asserts value is RecallResult;
