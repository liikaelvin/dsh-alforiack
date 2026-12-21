/**
 * core/memory/expectation-window.ts —— 〔R60〕**期待链（纯函数，零 I/O）**：识别 → 兑现判定 → 渴望两阶段
 *
 * ## 出处（逐条对上）
 * - `team/spec-longing-origin.md` §二「驱动源 ＝ 情绪滑动窗口统计……『窗口里亲近被满足的比例』」；
 *   §四「渴望 持续被满足 ⇒ 承诺感 ↑，渴望 ↑」「持续未被满足 ⇒ 渴望 ↓（习得性无助）」；
 *   §四注「**抗议 → 绝望的两阶段反应**：短期未被满足 ⇒ 渴望升高（她还想要）；长期未被满足 ⇒ 渴望崩溃
 *   （她不再要了）。**这个形状必须在实现里保留，不能写成单调递增**。」
 * - 本单 ①「定义一次期待：她表达了想让他做什么／等他回什么 ⇒ 记一条期待（含到期时刻）」；
 *   ②「兑现判定：到期前他做了 ⇒ 满足；没做 ⇒ 未满足（写进窗口样本）」；
 *   ③「渴望＝窗口里『被满足比例』的函数（两阶段，不许写成单调）」
 * - `team/spec-forgetting-ddl.md` §二（时间分档 1 小时／一个时段／5 天／30 天）——到期窗口的档位取自这里。
 *
 * ## 三段（各自是纯函数）
 * ```
 * detectExpectations(text, at, config, source)   一段文本 ⇒ 零到多条期待 {what, at, dueAt, kind, weight}
 * detectPromises(sentence, at, config)          他那句话里的承诺性措辞 ⇒ 零到多条**明示**期待（〔R87〕）
 * judgeFulfillment(record, acts, now, config)    一条期待 ＋ 他之后的话 ⇒ pending｜fulfilled｜missed
 * trustSettlementOf(before, after, config)      结账：兑现 ⇒ 信任微升；失约 ⇒ 按分量降（〔R87〕）
 * longingOf(records, config, now)                窗口里「被满足比例／悬着比例」＋ 连续未兑现次数 ⇒ 渴望（两阶段）
 * ```
 *
 * ## 两阶段形状（**本件唯一的形状，写死为算式；参数全部来自数据件**）
 * ```
 * s ＝ 最近连续兑现次数      m ＝ 最近连续未兑现次数（二者至多一个非零）
 * satRamp(s)  ＝ s / (s + 2)                     （饱和：1→0.333、2→0.5、3→0.6 …）
 * ratio       ＝ 窗口内被满足比例（spec-longing-origin §二 的那个量）
 * satTerm     ＝ gainSatisfied × (half·satRamp(s) + (1−half)·ratio)
 * protestArg  ＝ max(m / protestSpan, 悬着比例)   〔R87〕悬着的也算「还在等」＝渴望的来源
 * protest     ＝ min(1, protestArg)               （1..protestSpan 次：越等越想要 ⇒ 升）
 * despair(m)  ＝ clamp((m − protestSpan) / despairSpan, 0, 1)（protestSpan 之后：崩溃 ⇒ 降）
 * value       ＝ clamp(floor, ceil, base ＋ satTerm ＋ gainProtest·protest − lossDespair·despair)
 * ```
 * 顶点落在 `m = protestSpan`；`m > protestSpan` 起 `lossDespair > gainProtest` 使曲线**转降** ⇒ 非单调。
 * 三态读数 `phase`：`satisfied`（m=0 且 s>0）／`protest`（1 ≤ m ≤ protestSpan）／`despair`（m > protestSpan）。
 *
 * ## 〔B-38〕这九个参数（＋另外十个）**不再是人人都一样**（`docs/proposal/expectation.md`）
 *
 * 所有者标准：「绝不能让一个人固化成某个固定的样子；凡是涉及因人而异的，都要换成函数，变成派生量。」
 * 于是 19 个数改成 **锚 × 「中点＝1」的乘子**（`derivedParamsOf`；锚只在 `app/data/expectation.json` 的
 * `base`／`shape` 段，**代码里一格默认值都没有**）：
 * ```
 * 判   fulfillOverlap  ← 信任／焦虑（两股反向把门槛往下压）
 * 曲线 base           ← 关系位置（亲密／承诺／回避）＝静息值；gainSatisfied ← 反应性（易感度／恢复／焦虑）＝边际效应
 *      （DECISIONS #71：两者自变量集合不同，拆开「底噪高增益低」与「增益高底噪低」两类人）
 *      gainProtest ← 焦虑；lossDespair ＝ gainProtest × despairGain（倍率，因子 ≥1.5）⇒ 恒 > gainProtest
 *      protestSpan／despairSpan／floor／ceil／satisfiedHalfWeight 按方案（中点逐位＝改前的值）
 * 量   habitCount／explicitBase／WordStep／RepeatStep／implicitFloor／Ceil ← 承诺／信任／尽责／焦虑
 * 价   σ＝missedLossImplicit ← 易感度；missedLossExplicit＝σ·ρ（ρ←承诺／尽责／焦虑）；fulfillGain＝σ·锚比值
 * ```
 * 八根人格轴由 `ExpectationAxes` 注入（**缺一根 ⇒ 抛并点名**，不按 0.5 顶）；
 * 中位人（`i=c=t=0.5、anx=avo=v=r=k=0.5`）下 19 个数**逐个等于改前的值**（`_tmp/b38/mid.md` 两列＋sha）。
 * 三道闸（装载时对常量比一次）改成**逐点断言**（`derivedParamsOf` 末尾；报错带这个人的轴值）；
 * `lossDespair` 是**倍率语义**（最大值 1.21875），在 `longingOf` 里钳到 [0,1] 再乘绝望段。
 *
 * ## 〔R87〕**期待链两种**（明示承诺／隐形惯例）＋ 兑现/失约 ⇒ 信任
 *
 * 所有者裁定（`team/DECISIONS-xinyun.md` #42，逐字见该处）：「信任应是长期的。渴望是哪里来的？」
 * 「信任渴望的基线仍然走原通道，但是波动方式和另外四维度不一样：这两个维度的波动被期待链影响。
 * 渴望就是没被收的期待。但是信任要看结果：哪些是被满足的，哪些是属于失约，食言的。」
 * 「答案是丙。她默认想要不是无厘头的，来自于隐形的承诺。承诺不止表面的一层，这就是所谓承诺的分量。所以期待链两种。」
 *
 * 两型（`kind`）与分量（`weight`，0..1；曲线全在 `app/data/expectation.json:params.kind`）：
 * ```
 * explicit  说出口的：他那句话带承诺性措辞（`params.promiseWords`）⇒ 分量按措辞强度（命中词数）＋同一承诺第几次
 * implicit  不必再说的：她自己的期待重复到第 `habitCount` 次 ⇒ 升格成惯例，分量随次数长（地板 `implicitFloor`、顶 `implicitCeil`）
 * ```
 * 结账（`trustSettlementOf`；系数在 `params.trust`）：
 * ```
 * pending→fulfilled  ⇒ 信任 += weight × fulfillGain                 （微升）
 * pending→missed     ⇒ 信任 −= weight × missedLoss[kind]            （明示重、隐形轻）
 * 仍 pending（悬着） ⇒ 信任 Δ = 0（只动渴望）
 * ```
 * 渴望（`longingOf`）：形状**一个字不改**（仍是抗议→绝望两阶段），只把输入补齐成
 * 「悬着比例 ＋ 连续未兑现次数」（本单 ④）：`protest = min(1, max(m／protestSpan, pendingRatio))`。
 * 于是「只悬着（未到期）」⇒ 渴望升、信任不动（验收③）。
 *
 * ## 纪律
 * - 纯函数：不读文件／环境／时钟／随机；`now`／`at` 一律由调用方给；入参不动，返回冻结新对象。
 * - 不兜底：config 缺项／坏形状 ⇒ 抛并点名（不静默当「没有期待」）。
 * - **没有样本 ⇒ 报「无可算输入」，不是 0**（`longingOf` 返回 `{status:'missing', reason}`；
 *   〔R87〕悬着的记录也算样本 ⇒ 只悬着时**有值**，不再报 missing）。
 * - **信任的基线不在这里动**：本件只交**位移量**（一条染色），基座仍只由升核改（验收⑦）。
 * - **两条路不许重复计入同一现象**：单次行为对信任的推动已由乙方案从 `#39 表`清空（只留「退」）；
 *   期待结论（兑现／失约）只走本件 ⇒ 同一件事不会既算「行为推动」又算「期待结账」。
 * - 不判「他为什么没做」、不改感情别的维：本件只出**渴望**这一维的输入值。
 */
/** 期待的来源（从哪儿识别出来的：摘要／她那句话的原文）。 */
export declare const EXPECTATION_SOURCES: readonly ["摘要", "原话"];
export type ExpectationSource = (typeof EXPECTATION_SOURCES)[number];
/** 一条期待的兑现状态（三态；`pending` 是还没到期也没兑现）。 */
export declare const EXPECTATION_STATES: readonly ["pending", "fulfilled", "missed"];
export type ExpectationState = (typeof EXPECTATION_STATES)[number];
/** 〔R87〕期待的两型（说出口的／不必再说的惯例）。 */
export declare const EXPECTATION_KINDS: readonly ["explicit", "implicit"];
export type ExpectationKind = (typeof EXPECTATION_KINDS)[number];
/** 一条期待（落库形状；`id` 由 `at` ＋ 段内序号派生，同一批文本重算得同一个 id）。 */
export interface ExpectationRecord {
    readonly id: string;
    /** 她想要的那件事（原文片段；≤ `maxWhatChars` 字）。 */
    readonly what: string;
    /** 说出这件事的时刻（epoch 毫秒）。 */
    readonly at: number;
    /** 到期时刻（epoch 毫秒；`at + 窗口秒 × 1000`）。 */
    readonly dueAt: number;
    readonly state: ExpectationState;
    /** 兑现时刻（`fulfilled` 才有）。 */
    readonly fulfilledAt: number | null;
    /** 兑现时命中的他那一句（留档用；`pending`／`missed` 为 `null`）。 */
    readonly matchedBy: string | null;
    readonly source: ExpectationSource;
    /**
     * 〔R87〕**两型**：`explicit`＝说出口的（他那句话带承诺性措辞；或她自己的期待还没成惯例）；
     * `implicit`＝不必再说的惯例（同一期待第 `habitCount` 次起，升格后不再回落）。
     */
    readonly kind: ExpectationKind;
    /** 〔R87〕**分量** 0..1：结账时乘在这个数上（明示按措辞强度，隐形按惯例次数；曲线在 `params.kind`）。 */
    readonly weight: number;
    /** 〔R87〕惯例计数的**归一化键**（同一件事的期待落同一个 key：去空白／标点后的原文）。 */
    readonly family: string;
    /** 〔R87〕同类期待第几次出现（1 起；`habitCount` 是升格门槛）。 */
    readonly hits: number;
}
/** 他这一轮说的话（兑现判定的输入；`at`＝epoch 毫秒）。 */
export interface ActLine {
    readonly at: number;
    readonly text: string;
}
/** 到期窗口词（词 → 秒）。 */
export interface DueWord {
    readonly word: string;
    readonly seconds: number;
}
/** 渴望的两阶段参数（`app/data/expectation.json:params.longing`）。 */
export interface LongingParams {
    readonly base: number;
    readonly gainSatisfied: number;
    readonly gainProtest: number;
    readonly lossDespair: number;
    readonly protestSpan: number;
    readonly despairSpan: number;
    readonly floor: number;
    readonly ceil: number;
    readonly windowSamples: number;
    readonly satisfiedHalfWeight: number;
}
/** 〔R87〕两型的分量曲线（`app/data/expectation.json:params.kind`；团队构造·待确认）。 */
export interface ExpectationKindParams {
    /** 同一期待第几次出现起算「惯例」（升 `implicit`）。 */
    readonly habitCount: number;
    /** 明示分量的基座。 */
    readonly explicitBase: number;
    /** 每多命中一个承诺词，分量加多少。 */
    readonly explicitWordStep: number;
    /** 同一条明示期待第 n 次，分量加多少。 */
    readonly explicitRepeatStep: number;
    /** 升格那一刻（第 N 次）的隐形分量地板。 */
    readonly implicitFloor: number;
    /** 隐形分量天花板。 */
    readonly implicitCeil: number;
}
/** 〔R87〕结账曲线（`app/data/expectation.json:params.trust`；团队构造·待确认）。 */
export interface TrustParams {
    /** 兑现 ⇒ 信任 += weight × 本系数（微升）。 */
    readonly fulfillGain: number;
    /** 明示失约 ⇒ 信任 −= weight × 本系数（重）。 */
    readonly missedLossExplicit: number;
    /** 隐形失约 ⇒ 信任 −= weight × 本系数（轻）。 */
    readonly missedLossImplicit: number;
}
/**
 * 〔B-38〕**19 个派生量的形状说明书**（数据件里每一格的 `shape` 段 ＋ 兄弟 `bounds`）。
 *
 * 每个数都拆成两半：
 * - `base`＝**锚**（中点值；＝改前那个数，中位人逐位不动 ⇒ 有可核性）。算式里它作乘数出现；
 * - `formula`／`derivedFrom`／`bounds`＝**由哪条人格轴派生、界在哪**（人读＋机验）。
 * 缺这一段 ⇒ 装载口抛并点名（不许代码里留默认值、不许拿 0.5 顶）。
 */
export interface ShapeSpec {
    /** 键名（`longing.base` 这种点号路径；报错与读数都用它点名）。 */
    readonly key: string;
    /** 锚＝中点值（＝改前数据件里的那个数）。 */
    readonly base: number;
    /** 界（由算式在全域上扫出，不是手写；两端极值）。 */
    readonly bounds: readonly [number, number];
    /** 人读式子（与代码同形）。 */
    readonly formula: string;
    /** 由哪些**人格轴**派生（数据件的参数 id，不是自造名字）。 */
    readonly derivedFrom: readonly string[];
    /** 这个数的来路（本单全为「团队构造值」）。 */
    readonly constructor: string;
    /** 中点值（须与 `base` 逐位相同；装载口比对，不一致即抛）。 */
    readonly midpointValue: number;
}
/** 〔B-38〕19 个派生量的键（组 A 清单；缺一个 ⇒ 装载口抛并点名）。 */
export declare const EXPECTATION_SHAPE_KEYS: readonly ["fulfillOverlap", "longing.base", "longing.gainSatisfied", "longing.gainProtest", "longing.lossDespair", "longing.protestSpan", "longing.despairSpan", "longing.floor", "longing.ceil", "longing.satisfiedHalfWeight", "kind.habitCount", "kind.explicitBase", "kind.explicitWordStep", "kind.explicitRepeatStep", "kind.implicitFloor", "kind.implicitCeil", "trust.fulfillGain", "trust.missedLossExplicit", "trust.missedLossImplicit"];
/** 〔B-38〕形状键的类型。 */
export type ExpectationShapeKey = (typeof EXPECTATION_SHAPE_KEYS)[number];
/**
 * 〔B-38〕**人格轴输入**（八项；全部来自既有人格参数，本件不发明轴）。
 *
 * | 字段 | 数据件 id | 量程 | 从哪儿读 |
 * |---|---|---|---|
 * | `intimacy` | `aff_intimacy` | [-1,1] | 断面 `character.affection` |
 * | `commitment` | `aff_commitment` | [-1,1] | 同上 |
 * | `trust` | `aff_trust` | [-1,1] | 同上 |
 * | `attachmentAnxiety`(`anx`) | `aff_attach_anx` | [0,1] | 同上 |
 * | `attachmentAvoidance`(`avo`) | `aff_attach_avo` | [0,1] | 同上 |
 * | `volatility`(`v`) | `per_volatility`（P1） | [0,1] | 断面 `initParams.personaAxes.P1` |
 * | `recovery`(`r`) | `per_recovery`（P2） | [0,1] | 同上 `P2` |
 * | `conscientiousness`(`k`) | `per_conscientiousness`（P4） | [0,1] | 同上 `P4` |
 *
 * **缺一项 ⇒ 抛并点名**（`requireExpectationAxes`）：不按 0.5 顶、不退回池化值。
 */
export interface ExpectationAxes {
    readonly intimacy: number;
    readonly commitment: number;
    readonly trust: number;
    readonly attachmentAnxiety: number;
    readonly attachmentAvoidance: number;
    readonly volatility: number;
    readonly recovery: number;
    readonly conscientiousness: number;
}
/** 〔B-38〕八根轴的规范名＋量程（校验与报错共用一份）。 */
export declare const EXPECTATION_AXIS_SPECS: readonly [{
    readonly key: "intimacy";
    readonly source: "aff_intimacy";
    readonly low: -1;
    readonly high: 1;
}, {
    readonly key: "commitment";
    readonly source: "aff_commitment";
    readonly low: -1;
    readonly high: 1;
}, {
    readonly key: "trust";
    readonly source: "aff_trust";
    readonly low: -1;
    readonly high: 1;
}, {
    readonly key: "attachmentAnxiety";
    readonly source: "aff_attach_anx";
    readonly low: 0;
    readonly high: 1;
}, {
    readonly key: "attachmentAvoidance";
    readonly source: "aff_attach_avo";
    readonly low: 0;
    readonly high: 1;
}, {
    readonly key: "volatility";
    readonly source: "per_volatility";
    readonly low: 0;
    readonly high: 1;
}, {
    readonly key: "recovery";
    readonly source: "per_recovery";
    readonly low: 0;
    readonly high: 1;
}, {
    readonly key: "conscientiousness";
    readonly source: "per_conscientiousness";
    readonly low: 0;
    readonly high: 1;
}];
/** 期待链的全部参数（`app/data/expectation.json` 的 params 段）。 */
export interface ExpectationConfig {
    readonly wantWords: readonly string[];
    readonly dueWords: readonly DueWord[];
    readonly defaultDueSeconds: number;
    readonly maxWhatChars: number;
    /** 〔B-38〕锚（中点值）；真正参与判定的数由 `fulfillOverlapOf(axes, config)` 现算。 */
    readonly fulfillOverlap: number;
    /** 〔B-38〕锚（中点值）；真正参与判定的九个形状参数由 `longingParamsOf(axes, config)` 现算。 */
    readonly longing: LongingParams;
    /** 〔R87〕他那句话的承诺性措辞。 */
    readonly promiseWords: readonly string[];
    /** 〔R87〕两型的分量曲线（〔B-38〕起是**锚**，实际值由 `kindParamsOf` 现算）。 */
    readonly kind: ExpectationKindParams;
    /** 〔R87〕结账曲线（〔B-38〕起是**锚**，实际值由 `trustParamsOf` 现算）。 */
    readonly trust: TrustParams;
    /** 〔B-38〕19 个派生量的形状说明书（缺键 ⇒ 抛并点名；锚与它逐位比对）。 */
    readonly shapes: Readonly<Record<ExpectationShapeKey, ShapeSpec>>;
}
/** 校验并按值冻结一份 config（`longing` 走同一套；坏值不静默当默认值）。 */
export declare function requireExpectationConfig(raw: ExpectationConfig): ExpectationConfig;
/**
 * **校验八根人格轴**：缺一项／非数／越界 ⇒ 抛并点名（不按 0.5 顶、不退回池化值）。
 * @throws 任何一项不合格 —— 报错里点名**哪一根轴、对应哪个人格参数 id**。
 */
export declare function requireExpectationAxes(raw: ExpectationAxes): ExpectationAxes;
/** 〔B-38〕一次求值给出的**全部派生量**（19 个数 ＋ 中间量 `despairGain`／`rho`）。 */
export interface ExpectationDerived {
    readonly fulfillOverlap: number;
    readonly longing: LongingParams;
    readonly kind: ExpectationKindParams;
    readonly trust: TrustParams;
    /** 绝望倍率（无量纲，∈[1.5, 2.7857]）：`lossDespair / gainProtest`。 */
    readonly despairGain: number;
    /** 明示/隐形比（ρ，∈[1.125, 5.2083]）：`missedLossExplicit / missedLossImplicit`。 */
    readonly rho: number;
    /** 消费点用的绝望系数（`lossDespair` 钳到 [0,1]；`§4.3` 取舍 3）。 */
    readonly lossDespairEffective: number;
}
/**
 * **19 个派生量一次算出来**（纯函数；锚全在 `config.shapes`／数值格，代码里没有默认值）。
 *
 * @throws 轴缺一项／越界，或某个人的三道闸不成立 —— 抛并点名，**报错带上这个人的轴值**（`§6.2`）。
 */
export declare function derivedParamsOf(axesRaw: ExpectationAxes, config: ExpectationConfig): ExpectationDerived;
/** 〔B-38〕#1：这个人要求「多实的证据才算他做到了」。 */
export declare function fulfillOverlapOf(axes: ExpectationAxes, config: ExpectationConfig): number;
/** 〔B-38〕#2–#10：这个人的渴望两阶段九参数（含不派生的 `windowSamples`）。 */
export declare function longingParamsOf(axes: ExpectationAxes, config: ExpectationConfig): LongingParams;
/** 〔B-38〕#11–#16：这个人的两型分量曲线六参数。 */
export declare function kindParamsOf(axes: ExpectationAxes, config: ExpectationConfig): ExpectationKindParams;
/** 〔B-38〕#17–#19：这个人的结账三系数。 */
export declare function trustParamsOf(axes: ExpectationAxes, config: ExpectationConfig): TrustParams;
/** 把一段文本切成分句（句号／问号／叹号／分号／换行；逗号不切：一条期待常带逗号）。 */
export declare function clausesOf(text: string): readonly string[];
/** 一条分句里命中的到期词里**最晚**那个（＝这条期待最晚该兑现的时点）；一个都没命中 ⇒ `null`。 */
export declare function dueSecondsOf(text: string, config: ExpectationConfig): {
    readonly seconds: number;
    readonly word: string | null;
};
/** 惯例计数的归一化键：去空白与标点后的原文（同一件事的两种说法只有一字不差才归一类——不猜近义）。 */
export declare function familyOf(what: string): string;
/** 明示分量：措辞强度（命中承诺词数）＋ 同一条明示第几次。封顶 1。（〔B-38〕六参数由 `axes` 现算） */
export declare function explicitWeightOf(matchedWords: number, hits: number, config: ExpectationConfig, axes: ExpectationAxes): number;
/**
 * 隐形分量：惯例次数 `hits`（≥ `habitCount`）⇒ 地板 ＋ (顶−地板)·(1 − 1/(hits−N+2))。
 * 单调递增：`hits=N` 是 地板＋半边，之后逐次逼近天花板（永不到顶 ⇒ 惯例不是铁律）。
 */
export declare function implicitWeightOf(hits: number, config: ExpectationConfig, axes: ExpectationAxes): number;
/** 一条期待该用哪一型、多重的分量（`hits`＝同类第几次；明示还看命中词数）。 */
export declare function kindAndWeightOf(input: {
    /** 是否由「他那句话的承诺性措辞」而来（⇒ 明示；承诺每次都说出口，不因重复改型）。 */
    readonly promise: boolean;
    /** 命中承诺词数（`promise:false` 时传 1：她那一句话本身就是「说出口」）。 */
    readonly matchedWords: number;
    readonly hits: number;
}, config: ExpectationConfig, axes: ExpectationAxes): {
    readonly kind: ExpectationKind;
    readonly weight: number;
};
/**
 * **识别期待**（纯函数）：一段文本（她那句话的原文／整理出来的摘要）⇒ 零到多条期待。
 *
 * 判据（可核）：分句里**至少命中一个 `wantWords` 词** ⇒ 算一条期待；`what` ＝该分句去掉首尾空白、截到
 * `maxWhatChars` 字；到期时刻 ＝ `at` ＋「命中的最晚时间词」的秒数（一个都没命中 ⇒ `defaultDueSeconds`）。
 * `id` ＝ `${at}-${序号}`（同一段文本、同一个 `at` 重算得同一批 id ⇒ 落库可幂等）。
 *
 * 〔R87〕`kind`／`weight`／`hits`：她自己的期待先按**明示**记（说出口了），同类累计到 `habitCount` 次
 * ⇒ 升 `implicit`（不必再说出口的惯例），之后每次再长一点分量。`history` ＝台账里同类已有次数
 * （由装载层从台账现算；纯函数不读盘）。**同一批文本内部的重复也计数**（一条一条往上加）。
 * 〔B-38〕`axes`＝八根人格轴（必填；六参数由它现算，缺轴抛并点名）。
 */
export declare function detectExpectations(text: string, at: number, config: ExpectationConfig, axes: ExpectationAxes, options?: {
    readonly source?: ExpectationSource;
    readonly idPrefix?: string;
    /** 同类已有次数（`familyOf(what)` ⇒ 次数）；缺省＝空表（全新台账）。 */
    readonly history?: Readonly<Record<string, number>>;
}): readonly ExpectationRecord[];
/**
 * 〔R87〕**识别明示承诺**（纯函数）：**他那句话**里带承诺性措辞的分句 ⇒ 零到多条 `kind:'explicit'` 期待。
 *
 * 判据：分句命中至少一个 `promiseWords` 词 ⇒ 一条明示期待；分量按命中词数（措辞越明确越重）＋同类第几次。
 * 到期时刻与 `detectExpectations` 同一口径（命中的最晚时间词；没有 ⇒ `defaultDueSeconds`）。
 * 与她的期待分开记（`family` 前缀 `承诺:`）：一件事「他说会做」与「她想让他做」是两条账，不互相顶。
 */
export declare function detectPromises(sentence: string, at: number, config: ExpectationConfig, axes: ExpectationAxes, options?: {
    readonly idPrefix?: string;
    readonly history?: Readonly<Record<string, number>>;
}): readonly ExpectationRecord[];
/** 包含度：`what` 的二元组里有多大比例出现在 `act` 里（0..1）。 */
export declare function overlapOf(what: string, act: string): number;
/**
 * **兑现判定**（纯函数）：一条期待 ＋ 他这一轮之后说的话 ＋ now ⇒ 新状态。
 *
 * ```
 * ① 已有定论（fulfilled／missed）⇒ 原样回（不翻旧账）
 * ② 在 [at, dueAt] 里的一句话与 what 的字二元组包含度 ≥ fulfillOverlap ⇒ fulfilled（记 fulfilledAt／matchedBy）
 * ③ now > dueAt 且没有命中 ⇒ missed
 * ④ 其余 ⇒ pending
 * ```
 * 「他做了」的判定**只在本件**：不改 `core/expectation-relapse.ts`（那是「落空 ⇒ 关系向度推动量」的另一条链）。
 */
export declare function judgeFulfillment(record: ExpectationRecord, acts: readonly ActLine[], now: number, config: ExpectationConfig, axes: ExpectationAxes): ExpectationRecord;
/** 渴望读数（三态；`missing` ⇒ 没有可算输入，**不是 0**）。 */
export interface LongingReading {
    readonly status: 'resolved' | 'missing';
    /** 渴望值（0..1）；`missing` ⇒ `null`（不按 0 顶）。 */
    readonly value: number | null;
    readonly phase: 'satisfied' | 'protest' | 'despair' | null;
    /** 最近连续兑现次数。 */
    readonly satisfiedStreak: number;
    /** 最近连续未兑现次数（顶点段与绝望段都靠它）。 */
    readonly missedStreak: number;
    /** 窗口内被满足比例；`missing` ⇒ `null`。 */
    readonly satisfiedRatio: number | null;
    /** 〔R87〕窗口内**悬着**（`pending`）的比例：没被收的期待 ＝ 渴望的另一个输入。`missing` ⇒ `null`。 */
    readonly pendingRatio: number | null;
    /** 窗口里参与计算的样本条数（〔R87〕起含悬着的）。 */
    readonly samples: number;
    /** 一句话理由（含算式各项的读数，便于手工复算）。 */
    readonly why: string;
    /** 〔B-38〕这个人手上实际生效的九参数（派生量的读数；便于逐人复算与对照）。`missing` ⇒ `null`。 */
    readonly shape: {
        readonly base: number;
        readonly gainSatisfied: number;
        readonly gainProtest: number;
        readonly lossDespair: number;
        readonly lossDespairEffective: number;
        readonly despairGain: number;
        readonly protestSpan: number;
        readonly despairSpan: number;
        readonly floor: number;
        readonly ceil: number;
        readonly satisfiedHalfWeight: number;
    } | null;
}
/** 窗口取最近 `windowSamples` 条**已有定论**的期待（按 `at` 升序）。 */
export declare function windowSamplesOf(records: readonly ExpectationRecord[], config: ExpectationConfig): readonly ExpectationRecord[];
/**
 * 〔R87〕**渴望的窗口**：最近 `windowSamples` 条期待，**含悬着的**（`pending` 也算样本）。
 * 由来：所有者「渴望就是没被收的期待」⇒ 悬着本身就在抬渴望；只悬着时不再报 `missing`。
 */
export declare function longingWindowOf(records: readonly ExpectationRecord[], config: ExpectationConfig): readonly ExpectationRecord[];
/**
 * **渴望**（纯函数）：窗口里「被满足比例」＋「悬着比例」＋ 连续未兑现次数 ⇒ 两阶段值。
 *
 * 〔R87〕形状一字未改（仍是抗议 → 绝望）；只把输入按本单 ④ 补齐：
 * `protest = min(1, max(m / protestSpan, pendingRatio))` —— 悬着的期待越多，越「还在等」（渴望 ↑），
 * 但 `m > protestSpan` 之后 `lossDespair` 照旧把曲线压下去（长期未兑现 ⇒ 渴望降，验收⑤）。
 *
 * @returns `status:'missing'` 时 `value:null`（窗口里一条期待都没有 ⇒ **无可算输入，不是 0**）。
 * @throws 入参形状不对／config 缺项 —— 抛并点名。
 */
export declare function longingOf(records: readonly ExpectationRecord[], config: ExpectationConfig, axes: ExpectationAxes): LongingReading;
/** 一条结账（哪条期待、什么结果、分量多少、贡献了多少信任位移）。 */
export interface TrustSettlementItem {
    readonly id: string;
    readonly what: string;
    readonly kind: ExpectationKind;
    readonly weight: number;
    readonly state: 'fulfilled' | 'missed';
    /** 这一条对信任的贡献（有符号；兑现为正、失约为负）。 */
    readonly contribution: number;
    /** 一句话依据（系数从参数件来，便于手工复算）。 */
    readonly why: string;
}
/** 一次结账的读数（`delta` 是**位移**，不是基线：基线只由升核改）。 */
export interface TrustSettlementReading {
    readonly applied: boolean;
    /** 有符号的信任位移（感情维单位）；没有新的定论 ⇒ `0` 且 `applied:false`。 */
    readonly delta: number;
    readonly items: readonly TrustSettlementItem[];
    /** 账本自留统计（兑现比例；不依赖记忆）。 */
    readonly stats: {
        readonly fulfilled: number;
        readonly missed: number;
        readonly settled: number;
        readonly pending: number;
        readonly fulfilledRatio: number | null;
    };
    readonly why: string;
}
/**
 * 〔R87〕**结账 ⇒ 信任位移**（纯函数）：比对「判之前／判之后」两份台账，只看**这一轮新定论**的记录。
 *
 * ```
 * pending → fulfilled  ⇒ delta += weight × trust.fulfillGain          （微升）
 * pending → missed     ⇒ delta -= weight × trust.missedLoss[kind]     （明示重、隐形轻）
 * 仍 pending（悬着）   ⇒ 不计（信任 Δ=0：只动渴望）
 * ```
 * **为什么这样分**：所有者「信任要看结果：哪些是被满足的，哪些是属于失约，食言的」＋
 * 「两个维度的波动被期待链影响」⇒ 信任只在**结账**时动；悬着时不动（验收③）。
 * 单次行为对信任的推动已由乙方案从 `#39 表`清空（只留「退」）⇒ 同一现象不重复计入。
 *
 * @returns `applied:false` ＝ 这一轮没有新定论（`delta:0`，不是「失约没降」）。
 */
export declare function trustSettlementOf(before: readonly ExpectationRecord[], after: readonly ExpectationRecord[], config: ExpectationConfig, axes: ExpectationAxes): TrustSettlementReading;
