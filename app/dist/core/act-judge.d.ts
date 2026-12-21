/**
 * core/act-judge.ts —— 句行为的**本地判定**（不联网、不调模型服务）
 *
 * 口径：`team/spec-act-standard.md` v1（七行为 ＋ 力度 ＋ 确定性 ＋ 表达情绪）。
 * 模型：`app/data/act-judge-model.json`（char 1–3gram 哈希到 4096 桶 ＋ 多项逻辑回归；
 *       由 `_tmp/bench/export-judge.py` 从 29,789 条标注训出，~0.4 MB）。
 * 推动量：`app/data/act-weights.json`（差值口径，「平」对全维为 0）。
 *
 * ⚠️ 本件**只做算术**：特征哈希、线性打分、argmax、查表乘力度系数。
 *   任何一项缺 ⇒ **抛错点名**（不按 0 顶、不静默回退）。
 *
 * 〔H242〕**模块顶层零 I/O**：数据件改由**初始化一侧**一次性装载（`core/init/act-data.ts:loadActData`），
 *   本件的每个入口多收一份 `ActData`。`import` 本件不再读任何文件（cwd 无 `app/data/**` 也能导入）。
 *   缺 `ActData` ⇒ 抛错点名（点名缺的是哪两个数据件），不静默回退、不内置默认值。
 */
import type { ActData } from './init/act-data.js';
export declare const ACT_IDS: readonly ["露", "给", "要", "挡", "攻", "退", "平"];
export type ActId = (typeof ACT_IDS)[number];
export declare const FORCE_IDS: readonly ["轻", "中", "重"];
export type ForceId = (typeof FORCE_IDS)[number];
export declare const CERTAINTY_IDS: readonly ["确定", "试探"];
export type CertaintyId = (typeof CERTAINTY_IDS)[number];
/**
 * 〔H262〕**表达情绪**（`team/spec-act-standard.md` §四，七类）。
 * 与七行为是两件事：「我生气了」＝攻／怒，「我怕你不来」＝退／惧。
 * 本单只**判出来、输出到读数**，**不进任何推动量公式**（推动量仍只看行为／力度／确定性）。
 */
export declare const EMOTION_IDS: readonly ["无", "喜", "悲", "怒", "惧", "厌", "惊"];
export type EmotionId = (typeof EMOTION_IDS)[number];
/** 客观判断的四项输出：七行为／力度／确定性／表达情绪（〔H262〕加第四项）。 */
export interface ActJudgement {
    readonly act: ActId;
    readonly force: ForceId;
    readonly certainty: CertaintyId;
    readonly emotion: EmotionId;
}
/** 句子 ⇒ 稀疏特征（桶下标 ⇒ 值；tf＝符号·(1+log|count|)，逐字同口径）。 */
export declare function featuresOf(text: string, data: ActData): Map<number, number>;
/** 判定的置信读数：`act` 的第一名与第二名分差（越大越确定；小于阈值就该问模型）。 */
export interface ActVerdict extends ActJudgement {
    readonly actMargin: number;
}
/** 判这句话在做什么 ＋ 置信读数（`actMargin`）：给「低置信 ⇒ 走模型」的级联用。 */
export declare function judgeActWithMargin(sentence: string, data: ActData): ActVerdict;
/** 判这句话在做什么（七行为 ＋ 力度 ＋ 确定性 ＋ 〔H262〕表达情绪）。 */
export declare function judgeAct(sentence: string, data: ActData): ActJudgement;
/** 〔H264〕「有没有言外之意」二分类的两个类名（数据件 `models.implicature.classes` 必须是这两个、这个顺序）。 */
export declare const IMPLICATURE_IDS: readonly ["无", "有"];
export type ImplicatureId = (typeof IMPLICATURE_IDS)[number];
/**
 * 〔H264→H265〕**带上下文的判定结果**：字面一份 ＋「这一句有没有言外之意」。
 *
 * 〔H265 所有者裁定（逐字）〕「好。」——即**只用第一级**：**不猜具体行为**，命中后交给感受层用极性去读。
 * - `literal`：与 `judgeAct` **逐位相同**（七行为／力度／确定性／表达情绪）；
 * - `act`：**仍用字面行为**（本单不做第二级，`models.trueAct` 不参与任何计算）；
 * - `implicature`：模型 A（`models.implicature`）的输出（真＝有言外之意）；
 * - `resolvedBy`：这次**「有没有言外之意」是谁定的**——判「有」记 `'implicature'`；判「无」／没跑记 `'literal'`
 *   （只说明「底下是什么没猜」，不再是「真意行为」的意思）；
 * - `note`：**为什么没走第一级**（缺上下文／缺模型格）：只在字面路径出现，点名，不静默。
 *
 * ⚠️ 与 H264 的差别：**`resolved` 那一格已删**（它装的是模型 B 的真意行为，本单不再算），
 *   行为只剩一个 `act`（＝`literal.act`）。下游用 `literal` 查矩阵 ⇒ 与改前逐位相同。
 */
export interface ActContextJudgement {
    readonly literal: ActJudgement;
    /** 行为类别：**永远是字面那个**（命中也不换；底下是什么交给感受层的极性去读）。 */
    readonly act: ActId;
    readonly implicature: boolean;
    readonly resolvedBy: 'implicature' | 'literal';
    readonly note?: string;
}
/**
 * 〔H264→H265〕**第一级入口**：判「他这句话有没有言外之意」——**只判这一件事，不猜是什么**。
 *
 * 口径（H265，所有者裁定「只用第一级」）：
 * - 模型 A（`models.implicature`，二分类 无／有）先判；输入＝`上一轮她的话 + '\n' + 本句`
 *   （`chars()` 去空白 ⇒ 换行不进特征，边界按训练侧同一口径合并）；
 * - 判「无」⇒ `implicature:false`、`resolvedBy:'literal'`、`act` ＝ 字面行为（与改前逐位相同）；
 * - 判「有」⇒ `implicature:true`、`resolvedBy:'implicature'`，**`act` 仍是字面行为**：
 *   真意行为**不猜**（`models.trueAct` 不参与任何计算，`_unused`），底下是什么交给感受层用极性去读
 *   （`core/act-feel.ts:readingOf(…, { implicature:true })` 取 `act-readings.json:_implicature`）；
 * - **不给上下文（`undefined`／空串）或缺 A 那一格模型 ⇒ 按「无」处理**（负控制：与改前逐字相同；`note` 点名原因）。
 *
 * 抛错口径与 `judgeAct` 一致：空句／数据件缺项／模型类名不符 ⇒ 真抛（不按「平」顶、不静默回退）。
 */
export declare function judgeActWithContext(sentence: string, prevHerWords: string | undefined | null, data: ActData): ActContextJudgement;
export interface ActPush {
    readonly act: ActJudgement;
    /** 六推动维 ＋ 瞬时惊讶（surprise 恒为 0..1）；「平」全 0。 */
    readonly push: Readonly<Record<string, number>>;
}
/**
 * **矩阵行原样**（`act-weights.json:acts[act]`；**未乘**力度／确定性系数）。
 * 〔H233·单 A〕s5 读数要「行为三元组＋矩阵行＋推动量」写在同一处；行与推动量必须同一个来源，
 * 故把查表单独开口，`pushOfAct` 也走同一出口（不另算第二份）。
 */
export declare function matrixRowOf(act: ActId, data: ActData): Readonly<Record<string, number>>;
/** 两条系数（读数用；与 `pushOfAct` 同一出口取数，缺项同样抛错点名）。 */
export declare function factorsOf(act: ActJudgement, data: ActData): {
    readonly forceFactor: number;
    readonly certaintyFactor: number;
};
/** 行为 ⇒ 推动量（矩阵查表 × 力度系数 × 确定性系数）。 */
export declare function pushOfAct(act: ActJudgement, data: ActData): ActPush;
/** 一步到位：句子 ⇒ 行为 ＋ 推动量。 */
export declare function actDeltaOf(sentence: string, data: ActData): ActPush;
