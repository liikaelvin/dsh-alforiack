/**
 * core/expression-prompt.ts —— 〔H266〕**表达层渲染器**：状态 → 提示词（**只渲染，不调用任何模型**）
 *
 * ## 出处（所有者已审的模板）
 * `prompts/expression.v1.md`：「把『她此刻的状态』翻译成人话，交给说话模型去演；
 * 给模型的是人话，不是数字；数字只用于选择档位」。
 * 文案与五档切点全在 `core/expression-phrasebook.ts`（**逐字**取自模板的表；本件一句都不改写）。
 *
 * ## 纯函数契约
 * 零 I/O、无时钟、无随机、无全局可变态 ⇒ **同一份输入两次渲染逐字相同**
 * （`_tmp/h266/gen-samples.mjs` C1 用三份 demo 验过）。不读写 `parameters.json`／`emotion10.ts`／
 * `act-weights.json`／`act-readings.json`；`emotion10.js` 只 `import type`。
 *
 * ## 段与模板的对应
 * ```
 * 【她的心情】           情绪段：最高两维 ＋ 最低一维，最多三句（同档位同一句只写一次）
 * 【她和他之间】         关系段：感情六维，只在超出中档时写；中档不写
 * 【她此刻愿意表露多少】  外显段：E1 三档（≤0.3／(0.3,0.7)／≥0.7），文案逐字取模板
 * 【她记得的事】         记忆段：认知命中 ＋ 记忆命中；两者都没有 ⇒ 整段不出现
 * 【说话方式】           称呼段：**候选清单**（不作判定；〔R54·G9 作废〕DECISIONS #39）
 * ```
 *
 * ## 缺项纪律
 * **缺项不写「无」**：整段省略，并在 `gaps` 里点名（派单「缺维 ⇒ 该维不参与，进 gaps」）。
 * - 情绪维缺 ⇒ 该维不参与情绪段（其余维照常）；
 * - 感情**整份**缺 ⇒ 关系段整段不出现；单维缺 ⇒ 该维不写（与情绪维同口径，见报告「判断」一节）；
 * - 记忆／认知都没命中 ⇒ 记忆段整段不出现。
 *
 * ## 纪律写成断言（`assertExpressionPrompt`，渲染出口必跑）
 * 渲染结果里**不得出现**：`emo_`／`d_`／任何数字（`0.63` 之类）／情绪维中文名（「喜悦」「厌恶」…作为标签时）
 * ／未替换的 `{{…}}` 占位。违例**抛错**（fail-closed：宁可不出提示词，也不把数字或维度名漏给模型）。
 * 同样的判据也落在**注入值**上（`form`／`read`／`text`／`emotionWord` 里带数字或维度名 ⇒ 抛错点名）——
 * 记忆文本是外部来的，不能靠「模板干净」假设它干净。
 *
 * ## 本单**不写**的三句（所有者：先不写，免得留错）
 * 「他这句话表面是…」「但话里有别的东西」「你还不确定是什么」——报告 `app/reports/h266-expression-prompt.md` 记为**待接**。
 */
import type { Emotion10Dim } from './emotion10.js';
import { type AffectionDim } from './expression-phrasebook.js';
/** 认知层命中：`form`＝他说的那个说法，`read`＝她当时理解成什么（**原样带上，不重新解释**）。 */
export interface CognitionHit {
    readonly form: string;
    readonly read: string;
}
/** 记忆命中：只给事件与人话情绪词，**不给数值**。 */
export interface MemoryHit {
    readonly text: string;
    readonly emotionWord: string;
}
export interface ExpressionPromptInput {
    /** 十维当前值（缺维 ⇒ 该维不参与，进 `gaps`）。 */
    readonly levels?: Readonly<Partial<Record<Emotion10Dim, number>>>;
    /** 感情六维（整份缺 ⇒ 关系段整段不出现；单维缺 ⇒ 该维不写）。 */
    readonly affection?: Readonly<Partial<Record<AffectionDim, number>>>;
    /** E1 外显度 ∈ [0,1]。 */
    readonly expressivity: number;
    /**
     * 称呼**候选**（〔R54·G9 作废〕`team/DECISIONS-xinyun.md` #39）：档案称呼词表／她给的外号。
     * **没有阈值入参**——软件不判「叫不叫得出」；候选清单交给模型，用哪个由模型按语义决定。
     * 不给 ⇒ 只有默认档那一路（{@link addressCandidatesLineOf}）。
     */
    readonly addressCandidates?: {
        readonly archiveTerms?: readonly string[];
        readonly nicknames?: readonly string[];
    };
    /** 认知层命中（可选）。 */
    readonly cognitionHit?: CognitionHit;
    /** 记忆命中（可选；只给事件与人话情绪词）。 */
    readonly memoryHits?: readonly MemoryHit[];
}
/** 五个段（**不出现的段＝空串**，不是「无」；原因在 `gaps`）。 */
export interface ExpressionPromptSections {
    readonly emotion: string;
    readonly relation: string;
    readonly display: string;
    readonly memory: string;
    readonly address: string;
}
export interface ExpressionPrompt {
    readonly prompt: string;
    readonly sections: ExpressionPromptSections;
    readonly gaps: readonly string[];
}
/** 情绪维中文名（**作为标签**不得出现在提示词里；人话句子里也不会出现它们）。 */
export declare const FORBIDDEN_DIMENSION_NAMES: readonly ["喜悦", "悲伤", "接纳", "厌恶", "恐惧", "愤怒", "惊讶", "舒缓", "趋近", "疏离"];
/** 一句话里出现不该出现的字（数字／维度名／维度 id）⇒ 抛错点名（注入值是外来的，不能假设干净）。 */
export declare function assertInjectedText(where: string, text: unknown): string;
/**
 * **纪律断言**（渲染出口必跑）：提示词里不得出现 `emo_`／`d_`／数字／情绪维中文名／残留占位。
 * 另核：情绪段最多三句。
 */
export declare function assertExpressionPrompt(prompt: string, sections?: ExpressionPromptSections): void;
/**
 * **渲染**：状态 ⇒ 提示词。纯函数；不调用模型、不读盘、不看时间。
 *
 * 段序＝模板段序；空段（缺项）**整段省略**（连标题一起不写），原因在 `gaps`。
 */
export declare function renderExpressionPrompt(input: ExpressionPromptInput): ExpressionPrompt;
