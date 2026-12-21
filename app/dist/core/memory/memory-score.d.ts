/**
 * core/memory/memory-score.ts —— 〔memory-v2·R5-part1〕**词元评分（纯函数，零 I/O）**
 *
 * ## 它是什么
 * 所有者 2026-11-30 定稿（`docs/memory-v2.md`）：
 * - §五：「整理（tidy）**不再抽摘要**，只做两件事：给条目挂桩 + 算分排序」，
 *   算式逐字为 `score = w1·桩权重(peg 面/桩的分量) + w2·情绪强度(|arousal|, 冲击) + w3·词元重要性(档位/清晰度)`；
 * - §10.10：「**按词元分数精确排序往里丢**（低分先丢），丢到预算为止」；
 * - §七-4（验收）：「按词元分数压缩可复现（**同一输入同一排序**）」——这是一条**性质**，不是数值。
 *
 * ## 这一支为什么现在就能写（而 R2／R5 还得等）
 * 三个权重 `w1/w2/w3` 所有者**还没给**（`docs/memory-v2-open-questions.md` ①）。本件因此：
 * - 把公式实现成**必须由调用方注入权重**的纯函数——**本件里没有任何默认权重**；
 * - 权重从 `app/data/memory-score.json` 读（`loadScoreWeights`），那份件里 `weights: null` ⇒ 加载器**直接抛**
 *   （「所有者还没定权重」），产品路径**不可能悄悄用一组我编的数**；
 * - 于是现在能做完、且能验证的，正是验收 §七-4 那条**性质**：同一输入同一排序、与权重**刻度无关**
 *   （只看相对大小）、每个分量单调。
 *
 * ## 算式口径（本件的实现选择，逐条写清，便于将来对照）
 * ```
 * x = (w1·peg + w2·arousal + w3·token) / (w1 + w2 + w3)
 * ```
 * - 三个分量都先归一到 `[0,1]`（`assertUnit`：越界即抛，不夹取——夹取会把「喂错了」藏起来）；
 * - **除以权重和** ⇒ 权重只表达**相对重要性**，把三个数同时乘 10 不改变任何条目的分与顺序；
 * - 结果落在 `[0,1]`，与块里 `entries[].score` 的取值范围一致（`core/memory/blockchain.ts` 的 `memoryBlockEntryOf` 也要求 0..1）。
 *
 * ## 纪律
 * - **不读盘、不读钟**（权重由调用方注入；读数据件的是 `loadScoreWeights`，它自己只读一个文件）；
 * - **不造值**：分量缺一个就抛（不按 0 顶）；权重非正、非有限、和为零都抛；
 * - **可复现**：排序的并列处理全用确定的比较键（先分、再 ref），同一输入同一输出。
 */
/** 权重数据件（缺省路径；内容由所有者填，本件不写它）。 */
export declare const SCORE_WEIGHTS_FILE = "app/data/memory-score.json";
/** 三个权重（`w1`＝挂桩、`w2`＝情绪强度、`w3`＝词元重要性；§五 逐字）。 */
export interface ScoreWeights {
    readonly w1: number;
    readonly w2: number;
    readonly w3: number;
}
/** 一条条目的三个分量（都已归一到 `[0,1]`；`null` 表示「这个分量这轮没有」⇒ 抛）。 */
export interface ScoreParts {
    /** 桩权重（`peg 面/桩的分量`）。 */
    readonly peg: number;
    /** 情绪强度（`|arousal|`，冲击）。 */
    readonly arousal: number;
    /** 词元重要性（`档位/清晰度`）。 */
    readonly token: number;
}
/** 权重校验：三个都是有限数、≥0、且和 > 0（全零＝排序无意义，直接抛）。 */
export declare function scoreWeightsOf(raw: unknown, where?: string): ScoreWeights;
/** **一条条目的分**（§五 的算式；权重必须外部给）。 */
export declare function scoreOf(parts: ScoreParts, weights: ScoreWeights): number;
/** 可排序的一条（`ref` ＝块里的引用键，并列时做最终定序，保证可复现）。 */
export interface Scorable {
    readonly ref: string;
    readonly parts: ScoreParts;
}
/**
 * 〔memory-v2·①〕**两个精度口径**（所有者 2026-12-01 只定了「挂桩／不挂桩最重要」「情绪是加分项」，
 * 这两处细分他没说 ⇒ 本件把**两种都实现**，选哪个是数据件里的一个值，不是代码分支）：
 *
 * - `pegGranularity`：
 *   - `'binary'`（现选）：挂了桩＝1.0，没挂＝0.0 —— 对应他的原话「挂桩和不挂桩是最重要的」；
 *   - `'face'`：挂桩的分量再按**桩的面/桩**细分（由调用方给 `faceWeight ∈ (0,1]`，来源候选
 *     `core/memory/association-rank.ts` 的关联级或 `motifs.json` 的面权重）—— 细分之后同一面内的条目
 *     才拉得开，F01 与 F12 不再同分。
 * - `emotionCap`：情绪分量的**上限**（`null` ＝ 不封顶，现选）。`|arousal|` 先与它取小再进算式。
 *   ⇒ 想「情绪只在平手时裁决」就把上限压到很小（例如 0.05），不用改代码。
 */
export interface ScoreConfig {
    readonly pegGranularity: 'binary' | 'face';
    /** `null` ＝ 情绪不封顶。 */
    readonly emotionCap: number | null;
}
/** 配置校验（写错即抛，不兜底）。 */
export declare function scoreConfigOf(raw: unknown, where?: string): ScoreConfig;
/** 一条条目的原始料（还没归一到分量）。 */
export interface RawScoreInput {
    /** 挂没挂桩。 */
    readonly pegged: boolean;
    /** `pegGranularity === 'face'` 时的桩分量（`(0,1]`；`binary` 模式忽略）。 */
    readonly faceWeight?: number;
    /** 情绪强度（`|arousal|`；缺 ⇒ 视为没有情绪加成，并在读数里记 degraded）。 */
    readonly arousal?: number;
    /** 次元重要度（已归一 `[0,1]`）。 */
    readonly token: number;
}
/** `componentsOf` 的读数：分量＋哪些是缺的（缺就如实报，不按 0 顶成"有值"）。 */
export interface ScoreComponentsReading {
    readonly parts: ScoreParts;
    /** 缺了哪几样（`arousal`／`faceWeight`）。 */
    readonly degraded: readonly string[];
}
/**
 * **原始料 → 三个分量**（本件把两个精度口径落进这一支；算式仍是 `scoreOf`）。
 * - 缺 `arousal` ⇒ 情绪分量取 0（＝**没有情绪加成**，不是"猜一个"，并记 `degraded:'arousal'`）；
 * - `pegGranularity === 'face'` 但没给 `faceWeight` ⇒ 抛（细分模式下必须给分量，不许退化成 1.0 冒充）。
 */
export declare function componentsOf(input: RawScoreInput, config: ScoreConfig): ScoreComponentsReading;
/**
 * **按分数排序**（§10.10「低分先丢」的取料）：从高到低；同分按 `ref` 码点升序定序。
 * 返回冻结数组，不改入参；同一输入永远同一输出（验收 §七-4）。
 */
export declare function orderByScore<T extends Scorable>(items: readonly T[], weights: ScoreWeights): readonly (T & {
    readonly score: number;
})[];
/**
 * **按分数往下丢到预算**（§10.10「丢到预算为止」；§七-2 的 12 条／120 字是取料上限，本件只按条数裁）。
 * `keep` 从高分往下取到 `maxEntries`；返回保留的与丢掉的（都带上分，便于读数）。
 */
export declare function compressByScore<T extends Scorable>(items: readonly T[], weights: ScoreWeights, maxEntries: number): {
    readonly kept: readonly (T & {
        readonly score: number;
    })[];
    readonly dropped: readonly (T & {
        readonly score: number;
    })[];
};
/** 权重数据件的读数（`weights: null` ⇒ 所有者还没定 ⇒ 产品路径不许往下走）。 */
export interface ScoreWeightsReading {
    readonly file: string;
    readonly weights: ScoreWeights | null;
    /** 所有者是否还没填（`true` ⇒ 本件所有需要分的路径都必须停）。 */
    readonly pending: boolean;
    readonly note: string;
    /** 两个精度口径（数据件缺 `config` ⇒ 取 `binary`／不封顶，与默认一致）。 */
    readonly config: ScoreConfig;
}
/**
 * 读 `app/data/memory-score.json`。
 *
 * - `weights: null`（现在就是）⇒ 返回 `pending:true`、`weights:null`，**不抛**——
 *   因为「还没定」是一个正常状态，调用方据此停手并如实报读数，而不是崩；
 * - `weights` 有值但形状不对 ⇒ **抛**（写错了不能当没写）；
 * - 文件不存在 ⇒ **抛**（缺件＝配置错，不是「没定」）。
 */
export declare function loadScoreWeights(file?: string): ScoreWeightsReading;
/** 自检用：清缓存（产品路径不需要）。 */
export declare function resetScoreWeightsCache(): void;
