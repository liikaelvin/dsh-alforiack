/**
 * core/act-feel.ts —— 〔H263〕**感受层：极性解读**（状态影响评价的**唯一**接入点）
 *
 * ## 分工（所有者裁定，逐字）：「不光是露，是所有行为都要按照状态进行解读。解读分为两个连续过程：
 * 1，拆，把一个句子拆成真实含义。2，感受，是角色在状态这个有色眼镜下看这件事。有色眼镜可以用极性代替数值。」
 *
 * ```
 * 拆（已有，不改）   `act-judge.ts`：行为／力度／确定性／表达情绪 ＋ `act-weights.json` 的客观推动量
 * 感受（本件）       用「极性」把**同一个客观含义**读成「她感到的推动」
 * ```
 * 本件只做第二段：**不吃句子**（同一状态对任何句子极性相同），只吃状态（情绪十维 ＋ 感情六维）。
 *
 * ## 一、极性 `p ∈ [−1, +1]`（连续，由状态算，**不出数给模型**）
 * - 正面量 `POSITIVE`：`emo_acceptance`＋`aff_trust`＋`emo_approach`＋`aff_intimacy`
 * - 负面量 `NEGATIVE`：`emo_disgust`＋`emo_distance`＋`emo_fear`＋`aff_attach_anx`
 * - 每个量先**归一化到 [0,1]**（`t = (x − min)/(max − min)`，区间读 `parameters.json` 的同一把尺；
 *   情绪维本就是 [0,1] ⇒ `t = x`；`aff_trust`／`aff_intimacy` 是 [−1,1] ⇒ `t = (x+1)/2`），再取均值：
 *   `pos = mean(正面量 t)`、`neg = mean(负面量 t)`；
 *   `p = clamp((pos − neg) / (pos + neg + ε), −1, +1)`，`ε = 1e-9`（只防 0/0，不参与量级）。
 * - `|p| ≤ 0.1` ⇒ 读数里标 `neutral: true`。**这只是读数标记**：推动量仍按下面的连续式算，
 *   不按档位硬切（切档会制造台阶，状态一变她就变一个人）。
 * - **极性只由状态算**：`polarityOf` 的入参里没有句子、没有行为、没有时间。
 *
 * ## 二、端点单值（数据件 `app/data/act-readings.json`）
 * 每个行为给**一个**读法：`zero`（端点 `e`，**逐位等于** `act-weights.json` 现对应行）。同格的 `intent` 是这一格的
 * **客观含义**，`zero.name` 是它的读法名，`basis` 是一句人话依据。
 *
 * ```
 * push_d = e_d × (2p_d − 1) × 力度 × 确定性      // p_d 由当前情感算，见 §三′
 * ```
 *
 * ⚠️ 沿革：H263 起每格曾是三档（`neg`／`zero`／`pos`，按 `p` 连续插值，`p === 0` 取 `zero`）；R90 把推动量换成
 * 「端点 × 当前情感的位移」后，`neg`／`pos` 两档只剩叙述读数、没有消费者；R91 依所有者裁定「好。删掉就行」把两档
 * **整档删除**（删前原件归档 `_tmp/r91/attic/act-readings.json`），`zero` 的数值一个没动。原三档结构与删除依据
 * 记在数据件 `_meta.history` 里。
 *
 * `平` 的端点七维全 0 ⇒ 极性对它无效（读数里原话点名「端点全 0」）。
 *
 * ## 三、缺状态
 * `missingStateOf(state)` **不抛**，只列缺哪些键；调用方据此让这一段**不发生**并在读数点名
 * （不按 0 顶、不默认中性）。`polarityOf`／`readingOf`／`feelOfAct` 缺项则抛错点名（纯函数没有读数可写）。
 *
 * ## 三′、〔R90〕**推动量＝矩阵在当前情感上的位移**（取代「读法表插值 ＋ R85 调制」）
 *
 * 所有者裁定（逐字）：「把行为转化成推动的几个向量矩阵，是可以变的。是一套实时根据角色状态判断行为推动的系统。」
 * 「是情感没错。而且是当前情感。」「这就是我说的不该出现可调手感的参数的原因。」
 *
 * ```
 * 端点 e      ＝ 这一格的客观位移：读法表 `zero` 档（＝`act-weights.json` 同格，装载时逐位校验）——端点一格没改
 * 相关维集合 S ＝ 读这一格要看哪几维当前情感（数据件 `app/data/act-matrix.json`，分类信息）
 * 读法位置 p  ＝ mean( 当前情感[f] for f in S )     ← [0,1]（运行期 S 只用断面 `character.affection` 的五维；
 *               `aff_longing` 的当前值由期待链逐轮给、不落断面 ⇒ 不入 S，见数据件 `_meta`）
 * push_d      ＝ e_d × (2p_d − 1) × 力度 × 确定性
 * ```
 *
 * - **翻转点由结构给在 1/2**：位置的定义域是 [0,1]，`2p − 1` 的零点就在其中点；代码里没有「阈值」这个量，
 *   更没有 weight／floor／curve 一类的数值旋钮（`core/matrix-fn.ts` 只许数据件出现「读哪几维」）。
 * - **极性与读法**（上面 §一／§二）仍在，但自 R90 起**只作读数与叙述**（`polarity`／`reading.label`／`reading.name`／`intent`），
 *   不决定推动量；〔R91〕原先并列的 `neg`／`pos` 两档已整档删除，数据件里只剩端点 `zero` 一档。
 * - **缺就报缺**：数据件未载／缺格（缺 S）／缺端点／读法维缺值 ⇒ 本段不作用（`push` 退回客观位移
 *   `e × 力度 × 确定性`，即改前的客观那一份），读数里原话点名（`matrixWhy`），**不按常数顶、不默认 p=0.5**。
 * - 同一份状态两次调用逐位相同（纯函数、无 I/O、无时钟、无随机）。
 *
 * ## 与其他件的关系
 * - `emotion10.ts`／`act-weights.json` **一个字没改**（端点原样取自它们）。
 * - 力度／确定性仍属**拆**：`feelOfAct` 把位移再乘 `forceFactor × certaintyFactor`（与 `pushOfAct` 同一口径）。
 * - 本件无 I/O、无时钟、无随机：数据件由初始化侧装载成 `ActData.readings`／`ActData.matrix` 后传进来。
 */
import type { ActMatrixFile, MatrixLegReading } from './matrix-fn.js';
/** 七行为（与 `act-judge.ts`／`act-modulate.ts` 同序同名）。 */
export declare const FEEL_ACTS: readonly ["露", "给", "要", "挡", "攻", "退", "平"];
export type FeelActId = (typeof FEEL_ACTS)[number];
/** 八推动维（键名与 `act-weights.json` 行键、`ACT_DIMS` 逐字相同）。 */
/**
 * 读法的推动维（**七维，不含 `d_acceptance`**）。
 * 所有者裁定（2026-11-14）：「接纳不是句子能推动的。」⇒ H192 的口径在本层同样成立：
 * 接纳是关系向度，由 `emotion10.ts:acceptanceOf(感情＋情绪)` 派生，任何读法都不得给它推动量。
 * 「心软」在这一层通过 厌↓／舒缓↑／喜↑ 体现，不通过接纳↑。
 */
export declare const FEEL_DIMS: readonly ["d_joy", "d_sadness", "d_disgust", "d_fear", "d_anger", "d_relief", "surprise"];
export type FeelDim = (typeof FEEL_DIMS)[number];
/** 正面量（四个；顺序即读数顺序）。 */
export declare const FEEL_POSITIVE: readonly ["emo_acceptance", "aff_trust", "emo_approach", "aff_intimacy"];
/** 负面量（四个；顺序即读数顺序）。 */
export declare const FEEL_NEGATIVE: readonly ["emo_disgust", "emo_distance", "emo_fear", "aff_attach_anx"];
/** 中性标记带（**只影响读数标记**，不影响推动量）。 */
export declare const NEUTRAL_BAND = 0.1;
/** 分母防零（只防 `pos + neg = 0` 的 0/0，不参与量级）。 */
export declare const FEEL_EPSILON = 1e-9;
/** 一档读法：读法名 ＋ 七维推动量（不含接纳）。〔R91〕数据件里只剩 `zero` 这一档（端点）。 */
export interface FeelTier {
    readonly name: string;
    readonly push: Readonly<Record<string, number>>;
}
/** 一个行为的读法（**端点单值**：只有 `zero` 这一档 ＋ 一句依据）。 */
export interface FeelActReadings {
    /** 这句话的**客观含义**（与状态无关；状态只决定这一份位移的方向与大小）。 */
    readonly intent: string;
    /** 端点 `e`：这一格的客观位移（＝`act-weights.json` 同格，装载时逐位校验）。〔R91〕原先并列的 `neg`／`pos` 已删。 */
    readonly zero: FeelTier;
    /** 一句人话依据（为什么这一格的端点是这些数）。 */
    readonly basis: string;
    /** 只有 `_implicature` 那一格带的说明（`_note`）；七行没有。 */
    readonly _note?: string;
}
export interface ActReadingsFile {
    readonly version: string;
    readonly _formula: string;
    readonly acts: Readonly<Record<string, FeelActReadings>>;
    /**
     * 〔H265〕**「说不清」那一类的读法**（`_implicature`；与七行并列、**不是第八个行为**）。
     *
     * 前置条件＝拆那一侧第一级命中（`act-judge.ts:judgeActWithContext` 判 `implicature === true`）。
     * 命中后**不猜真意行为**（`models.trueAct` 不参与任何计算）：行为类别仍是字面那个，只把读法换成这一格。
     * 没有 `act-weights.json` 的基线行可对 ⇒ 这一格的 `zero` 不核「逐位等于基线」（它不对应任何字面行为的矩阵行）。
     * 〔R91〕这一格原先的 `neg`／`pos`（`zero` 曾是两者逐维中点）已删，只剩 `zero`——**数没动**。
     */
    readonly _implicature?: FeelActReadings;
}
/** 〔H265〕命中「有言外之意」时用的读法键（与七行为的键并列，不占用它们）。 */
export declare const IMPLICATURE_READING_KEY = "_implicature";
/** 感受层的输入状态：情绪十维水平 ＋ 感情六维当前值（**没有句子**）。 */
export interface FeelState {
    /** 情绪维（至少含 `emo_acceptance`／`emo_approach`／`emo_disgust`／`emo_distance`／`emo_fear`；其余维不读）。 */
    readonly levels: Readonly<Record<string, number>>;
    /** 感情维（至少含 `aff_trust`／`aff_intimacy`／`aff_attach_anx`；`aff_commitment`／`aff_longing`／`aff_attach_avo` 本轮不读）。 */
    readonly affection: Readonly<Record<string, number>>;
}
/** 一个量在归一化前后的读数（复算用）。 */
export interface PolarityTerm {
    readonly dim: string;
    readonly group: 'positive' | 'negative';
    readonly raw: number;
    /** 归一化到 [0,1]（区间读 `parameters.json`；越界按归一化定义截到 0／1，`raw` 同时留在读数里）。 */
    readonly norm: number;
}
export interface Polarity {
    /** `p ∈ [−1, +1]`。 */
    readonly value: number;
    /** `|p| ≤ NEUTRAL_BAND`（**只是读数标记**）。 */
    readonly neutral: boolean;
    readonly positiveMean: number;
    readonly negativeMean: number;
    readonly terms: readonly PolarityTerm[];
}
/** 缺哪些键（不抛；给调用方点名用）。 */
export declare function missingStateOf(state: FeelState | undefined): readonly string[];
/**
 * **极性**：`p = clamp((pos − neg)/(pos + neg + ε), −1, +1)`，`pos`／`neg`＝两组量归一化后的均值。
 *
 * @param state 状态（情绪十维 ＋ 感情六维）；缺项 ⇒ 抛错点名（不按 0 顶、不默认中性）
 * @param ranges 参数区间（`ActData.ranges`）
 */
export declare function polarityOf(state: FeelState, ranges: ReadonlyMap<string, readonly [number, number] | null>): Polarity;
/** 选中的读法（读数用：读法名 ＋ 端点）。〔R91〕原先的「各档权重」与插值推动量随 `neg`／`pos` 一起删除。 */
export interface ReadingSelection {
    /** 行为类别（**永远是字面那个**：命中言外之意也不换行为）。 */
    readonly act: string;
    /**
     * 〔H265〕这份读法是从哪一格取的：`'_implicature'`（命中有言外之意，改读法）或 `act` 那七行之一。
     * 与 `act` 分开记：行为仍是 `act`，只有读法换了 —— 读法名对不上行为时必须一眼看得出。
     */
    readonly readingKey: string;
    /** 客观含义：取的是**这一格**的 `intent`。 */
    readonly intent: string;
    /** 一句人话读数：偏善／偏恶，或端点七维全 0（极性对它无效）。 */
    readonly label: string;
    /** 端点那一档的读法名（数据件里的 `zero.name`）。 */
    readonly name: string;
    /** 端点 e（这一格的客观位移）：正常行＝`zero.push`（＝`act-weights.json` 同格）；命中言外之意那一格＝`_implicature.zero.push`。**原样带出，不改数。** */
    readonly endpoint: Readonly<Record<string, number>>;
}
/**
 * **读法**：由「哪个行为」＋「极性」给出这一轮该落的那份端点（＝推动量的端点 `e`）。
 *
 * `readingOf` 不知道任何状态——它只把 `polarityOf` 的数当**读数位置**用（两个过程因此可分开验）。
 * 〔R91〕数据件只剩端点一档：本函数**不再插值**，`push`（插值量）／`weights`／`t`／`names` 四个读数随之删除。
 *
 * 〔H265〕`options.implicature === true` ⇒ 改从 `_implicature` 取那一格（**行为类别仍是 `act`**，只读法换了）。
 * 没给 `_implicature` 那一格却要求走它 ⇒ 抛错点名（不悄悄退回行为行）。
 */
export declare function readingOf(act: string, polarity: number, readings: ActReadingsFile, options?: {
    readonly implicature?: boolean;
}): ReadingSelection;
export interface FeelInput {
    readonly act: string;
    readonly state: FeelState;
    /** 参数区间（`ActData.ranges`）。 */
    readonly ranges: ReadonlyMap<string, readonly [number, number] | null>;
    /** 读法表（端点单值；`ActData.readings`）。 */
    readonly readings: ActReadingsFile;
    /** 力度系数（`act-weights.json:forceFactor`；属「拆」，本件只乘上去）。 */
    readonly forceFactor: number;
    /** 确定性系数（属「拆」）。 */
    readonly certaintyFactor: number;
    /**
     * 〔H265〕拆那一侧第一级的结果：`true` ⇒ 读法改从 `_implicature` 取（行为类别仍是 `act`）。
     * **不给／假 ⇒ 与改前逐位相同**（走行为行的端点）。
     */
    readonly implicature?: boolean;
    /**
     * 〔R90〕**矩阵数据件**（`app/data/act-matrix.json`：每一格读哪几维当前情感）。
     * **不给 ⇒ 本段不作用**：`push` 退回客观位移（`e × 力度 × 确定性`，＝改前的客观那一份），读数点名「未载」；
     * 给了而缺格／缺端点／读法维缺值 ⇒ 同样不作用并点名（`matrixWhy`），**不按常数顶**。
     */
    readonly matrix?: ActMatrixFile;
}
export interface FeelResult {
    readonly polarity: Polarity;
    readonly reading: ReadingSelection;
    /**
     * 本段最终推动量〔R90〕：`push_d ＝ e_d × (2p_d − 1) × 力度 × 确定性`。
     * 矩阵不可用（未载／缺格／缺端点／读法维缺值）时退回客观位移 `e_d × 力度 × 确定性`（＝改前的客观那一份）。
     */
    readonly push: Readonly<Record<string, number>>;
    /**
     * 〔R90〕矩阵位移读数（逐格：S／p／端点／位移／缺格原因）；**没给数据件 ⇒ 这一格不出现**。
     */
    readonly matrix?: MatrixLegReading;
    /** 〔R90〕这一段为什么没作用（未载／缺格／缺端点／读法维缺值）；作用了 ⇒ 不出现。 */
    readonly matrixWhy?: string;
}
/**
 * 感受两件事一次做完：状态 ⇒ 极性／读法（叙述）⇒ 矩阵位移（× 力度 × 确定性）。缺状态 ⇒ 抛错点名。
 *
 * 〔R90〕**推动量＝矩阵在当前情感上的位移**：`push_d = e_d × (2p_d − 1) × 力度 × 确定性`，
 * `p_d = mean(当前情感[f] for f in S_d)`，`e_d` 取读法表 `zero` 档（＝`act-weights.json` 同格）。
 * 矩阵不可用 ⇒ `push` 退回 `e × 力度 × 确定性` 并点名（不按常数顶、不默认 p=0.5）。
 */
export declare function feelOfAct(input: FeelInput): FeelResult;
/**
 * **装载校验**（由 `core/init/act-data.ts:loadActData` 在装载口调用；判据不合格 ⇒ 抛错点名，不留到读数对不上才发现）。
 *
 * 判据〔R91 收紧后〕：七行齐全；每行只有 `intent`＋`zero` 一档（名／七维齐全／在口径界内）＋一句 `basis`；
 * `zero` **逐位等于** `act-weights.json` 对应行；出现已删的 `neg`／`pos` 档键 ⇒ 抛。
 */
export declare function assertActReadings(readings: ActReadingsFile, weightsRows: Readonly<Record<string, Readonly<Record<string, number>>>>): void;
/**
 * 〔H265〕`_implicature` 那一格的判据（与七行的判据**分开**：它没有 `act-weights.json` 基线行）。
 *
 * 〔R91 收紧后〕：
 * - `intent`／`_note`／`basis` 各一句非空（`_note` 是这一格的来历）；
 * - `zero` 一档：名非空、七维齐全、有限、在 [−1,1]；
 * - 出现已删的 `neg`／`pos` 档键 ⇒ 抛。
 *
 * 原判据「`zero` ＝ `neg`／`pos` 逐维中点」「两侧方向相反」「`surprise` 三档逐位相同」随 `neg`／`pos` 一起删除：
 * 它们描述的是被删掉的那两档，已无对象可核（`zero` 的数一个没动，归档件可复核）。
 */
export declare function assertImplicatureReadings(row: FeelActReadings): void;
