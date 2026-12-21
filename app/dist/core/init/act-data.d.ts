import { type ActReadingsFile } from '../act-feel.js';
import { type ActMatrixFile } from '../matrix-fn.js';
/** 〔R90〕矩阵数据件的路径（相对工作区根；与 `affection-impulse-wire.ts` 的 `app/data/…` 同一口径）。 */
export declare const ACT_MATRIX_FILE = "app/data/act-matrix.json";
export interface ActLinearModel {
    readonly classes: readonly string[];
    readonly weights: readonly (readonly number[])[];
    readonly biases: readonly number[];
}
/**
 * `app/data/act-judge-model.json`（char 1–3gram 哈希到 4096 桶 ＋ 多项逻辑回归）。
 *
 * 〔H262〕第四轴 **表达情绪**：`models.emotion`（七类：无／喜／悲／怒／惧／厌／惊）与前三格**同一套特征**、
 * 同一份桶表，所以仍在这一个文件里（同一份 `buckets`／`ngrams` 才保证四个头喂的是同一串特征）。
 * 缺这一格 ⇒ 装载即抛错点名（不按「无」顶、不跳过判定）。
 */
export interface ActJudgeModel {
    readonly version: string;
    readonly buckets: number;
    readonly ngrams: readonly number[];
    readonly models: Readonly<Record<'act' | 'force' | 'certainty' | 'emotion', ActLinearModel>> & {
        /**
         * 〔H264〕**有无言外之意**（二分类：`无`／`有`；输入＝上一轮她的话＋换行＋他这句）。
         * **可选**：旧数据件没有这一格 ⇒ 装载不报错，`act-judge.ts:judgeActWithContext` 按「无」处理
         * （＝与改前逐字相同；本件不替它编默认权重）。
         */
        readonly implicature?: ActLinearModel;
        /**
         * 〔H264〕**真意行为**（七分类，同一串特征、同一份桶表；只用 `has='有'` 的标注训）。
         *
         * 〔H265〕**本单不使用**（所有者裁定「只用第一级」：命中后交给感受层用极性去读，不猜具体行为）。
         * 数据保留以便将来第二级，代码侧**不再有任何读者**（`act-judge.ts:judgeActWithContext` 不查它）；
         * 数据件已标 `_unused.trueAct`。仍照旧校验形状：有则逐键校验、坏形状真抛。
         */
        readonly trueAct?: ActLinearModel;
    };
}
/** `app/data/act-weights.json`（推动量矩阵 ＋ 力度／确定性系数）。 */
export interface ActWeightsFile {
    readonly version: string;
    readonly forceFactor: Readonly<Record<string, number>>;
    readonly certaintyFactor: Readonly<Record<string, number>>;
    readonly acts: Readonly<Record<string, Readonly<Record<string, number>>>>;
}
/** D／E 矩阵的一根轴（逐维端值）。 */
export interface ActAxis {
    readonly id: string;
    readonly name: string;
    readonly param: string;
    readonly neutralAt?: number;
    readonly composition?: 'additive' | 'multiplicative';
    readonly lowEnd: Readonly<Record<string, Readonly<Record<string, number>>>>;
    readonly highEnd: Readonly<Record<string, Readonly<Record<string, number>>>>;
}
/**
 * `app/data/act-persona.json`／`act-relation.json`（同一形状）。
 *
 * 〔H262〕`rehashModifier`（旧 P7 宽恕的翻旧账加成表）随`rehash` 旁路一并**从形状里删掉**：
 * 数据件里已无此块（H259 移除），代码侧也不再有读者 ⇒ 装载时多出这一键会被忽略（不报错），
 * 但**没有任何代码会用它**——翻旧账由模型自己检索，软件不负责（所有者裁定）。
 */
export interface ActAxisFile {
    readonly version: string;
    readonly kind: string;
    readonly axes: readonly ActAxis[];
}
/** `app/data/parameters.json` 的一行（本件只取 `id`／`range` 两键）。 */
export interface ActParameterRow {
    readonly id: string;
    readonly range: readonly [number, number];
}
/**
 * **初始化产出物**：五个数据件读成的**一份不可变数据对象**。
 * 唯一构造口＝`loadActData(rootDir)`；`core/act-judge.ts`／`core/act-modulate.ts` 只收它、不自己读盘。
 */
export interface ActData {
    /** 装载时用的工作区根（读数用；不是相对路径的解析依据——解析已在装载时做完）。 */
    readonly root: string;
    readonly judge: ActJudgeModel;
    readonly weights: ActWeightsFile;
    readonly persona: ActAxisFile;
    readonly relation: ActAxisFile;
    /**
     * 〔H263〕**感受层的读法表**（`app/data/act-readings.json`：七行为 × **端点单值** `zero`）。
     *
     * 〔R91〕原先与 `zero` 并列的 `neg`／`pos` 两档已整档删除（依据所有者裁定「好。删掉就行」；删前原件
     * 归档 `_tmp/r91/attic/act-readings.json`，沿革写在数据件 `_meta.history` 里）。
     *
     * 装载时跑 `core/act-feel.ts:assertActReadings`：七行齐全、`zero` 七维齐全且在口径界内、
     * **`zero` 逐位等于 `weights.acts[act]`**（基线不许重估）、每行都有一句 `basis`；
     * 出现已删的 `neg`／`pos` 档键 ⇒ 装载即抛（死数据不许回潮）。
     * 不合格 ⇒ 装载即抛错点名（不等读数对不上才发现）。
     */
    readonly readings: ActReadingsFile;
    /**
     * 参数区间：`parameters[].id ⇒ range`。
     * **原样带出**：`parameters.json` 里有 5 行 `range: null`（未标定区间：`aff_drift_band`／`appr_asem_weight`／
     * `appr_bias`／`env_nature`／`env_civ`）；本件不把它们筛掉、也不补 0 区间——改前 `RANGE_OF` 同样原样放进去，
     * 由 `act-modulate.ts:axisPosition` 的既有口径处理（`!(hi > lo)` 登记「区间非法」／null 解构即抛）。
     * 这样「谁在什么时候读」变了，读数口径一字未改。
     */
    readonly ranges: ReadonlyMap<string, readonly [number, number] | null>;
    /**
     * 〔R90〕**矩阵数据件**（`app/data/act-matrix.json`：两条腿每一格读哪几维当前情感）。
     *
     * **可选**：文件不在 ⇒ 这一格**不出现**（`undefined`）⇒ 两条腿都不作用（感受层退回端点位 × 力度 × 确定性；
     * 感情步退回 #39 表值），s5／s7 读数各写明「未载」，`/turn` 不因缺件 500（沿 R81 对 #39 幅度表的同一口径）。
     * **文件在而形状坏 ⇒ 装载即抛**（`core/matrix-fn.ts:assertActMatrix` 点名，坏件不许冒充「未载」；
     * 出现 `threshold`／`weight`／`floor`／`curve` 一类键也在这里抛——不许加手感旋钮）。
     */
    readonly matrix?: ActMatrixFile;
}
/**
 * 装载数据件 ⇒ 一份冻结的 `ActData`。
 *
 * 六件：`act-judge-model.json`／`act-weights.json`／`act-persona.json`／`act-relation.json`／`parameters.json`
 * ＋〔H263〕`act-readings.json`（感受层读法表；每格只有一个 `zero` 端点，逐位等于 `act-weights.json` 对应行，装载时校验）。
 * 〔R90〕另有**第七件（可选）**`act-matrix.json`（矩阵＝当前情感的函数）：不在 ⇒ `matrix` 一格不出现
 * （两条腿都不作用、读数写「未载」，不抛）。
 *
 * @param rootDir 工作区根（数据件按 `<rootDir>/app/data/<file>` 解析；不读 cwd、不读环境变量）
 * @throws 读不到／JSON 坏／缺键／形状不符 ⇒ 抛错点名（文件＋键），绝不回退默认值。
 */
export declare function loadActData(rootDir: string): ActData;
