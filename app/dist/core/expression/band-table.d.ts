/**
 * core/expression/band-table.ts —— **表达层 9 档文案表（原型：只做 4 维）**
 *
 * 出处：`team/spec-expression-banding.md` §三（9 档切点，左闭右开）。本件逐字照抄切点，
 * **不新造档位**；「怒」一档一句在 spec 里已给（L52–64），逐字用；喜／厌／怕三表本件按同一条纪律补：
 * 每档一句、8 字以内、直说状态、不写「她感到」、不用比喻成语书面词。
 *
 * ## 原型范围（如实登记）
 * 十维里**只做 4 维**（喜 `emo_joy`／怒 `emo_anger`／厌 `emo_disgust`／怕 `emo_fear`），够验效果。
 * 其余六维（悲／接纳／惊讶／舒缓／趋近／疏离）在本件**无文案** ⇒ `render-state.ts` 跳过它们，
 * 不补词、不猜档（`_tmp/r06/render.md` 里逐条点名哪些状态因此少句）。
 *
 * ## 切点：**已迁出本件**（run R22）
 * 改前本件带一份手写切点 `BAND_CUTS = [0.15,0.35,0.41,0.47,0.53,0.59,0.65,0.85]`（旧 0.5 等宽版），
 * 与第二族读的 `app/data/expression.json:cuts.dims`（R16 拟合版）不是同一把尺 ⇒「同一档位两套切点」。
 * R22 起**切点只有一份**：`core/expression/cuts.ts`（数据件装载 ＋ `bandOfDim(dim, value)`），
 * 第一族（`state-matrix.ts`）、第二族（`family2.ts:cutBandOf`）、本原型件（`render-state.ts`）都走它。
 * 本件只留**档数／档名／文案表／阈**，不再留任何切点数组。
 */
/** 档数（9）。 */
export declare const BAND_COUNT: 9;
/** 档号 1–9。 */
export type Band = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
/** 档名（与 spec §三 的括注逐字相同；只作读数用，不进文案）。 */
export declare const BAND_LABELS: Readonly<Record<Band, string>>;
/** 中档（档 5）：`|值−0.5| < FILTER_EPS` 的「贴中性」判据就是围着它说的。 */
export declare const NEUTRAL_BAND: Band;
/** 过滤阈（规则①）：`|值−0.5| < 0.05` 视为贴中性，不渲染。 */
export declare const FILTER_EPS = 0.05;
/** 合成门（规则④）：相邻两维都「高」＝档 ≥ 6。 */
export declare const SYNTH_MIN_BAND: Band;
/** 变化阈（涌动的门，规则⑤）：`|Δ| ≥ 0.2` 这一维要报（用涌动版）。**报的时候加不加词看 `IMPACT_THRESHOLD`**。 */
export declare const DELTA_THRESHOLD = 0.2;
/**
 * 数值 → 档：**已迁到 `cuts.ts:bandOfDim(dim, value)`**（逐维切点来自 `app/data/expression.json`）。
 * 本件不再提供 `bandOf(value)`——那会是一个没有维度、只能写死切点的第二把尺。
 */
/** 原型做的四维（顺序即并列时的稳定次序）。 */
export declare const RENDER_DIMS: readonly ["emo_joy", "emo_anger", "emo_disgust", "emo_fear"];
export type RenderDim = (typeof RENDER_DIMS)[number];
/** 维的价性（规则②的「负面维优先」与规则④的「一正一负」都读它）。 */
export type Valence = 'positive' | 'negative';
/** 价性表：喜＝正；怒／厌／怕＝负。 */
export declare const VALENCE: Readonly<Record<RenderDim, Valence>>;
/**
 * 文案表：`BAND_TABLE[dim][band-1]`，一档一句，8 字以内，直说状态。
 * 「怒」九句逐字取自 spec §三 L52–64；档 5 已贴中性会被过滤，仍按 spec 留一句（「压着火」/「没什么」）。
 */
export declare const BAND_TABLE: Readonly<Record<RenderDim, readonly string[]>>;
/** 取某维某档的那一句（档号越界抛错，不返回空串）。 */
export declare function sentenceOf(dim: RenderDim, band: Band): string;
/**
 * **冲击阈（R11 所有者裁定）**：`|Δ| ≥ 0.5` 才算「情绪冲击力」。
 *
 * ```
 * 冲击（|Δ| ≥ 0.5）      涌动用词，前加「突然」      突然非常生气。
 * 普通变化（0.2 ≤ |Δ| < 0.5）  什么词都不加            非常生气。
 * 稳定（同档延续）        「还是」＋梯度词            还是非常生气。
 * ```
 *
 * 与 `DELTA_THRESHOLD`（0.2，涌动门）的关系：涌动门只管"报不报这一维"，
 * 冲击阈只管"报的时候加不加『突然』"。两个数都要留着，别合成一个。
 */
export declare const IMPACT_THRESHOLD = 0.5;
/**
 * **冲击的唯一用词**（R11）：只有冲击才说「突然」，普通变化一律不加。
 * 〔已作废〕R10 及更早的「一下子」（`CHANGE_WORD.up`）与「已经」：所有者判"非冲击也加"是错的，删除。
 */
export declare const IMPACT_WORD = "\u7A81\u7136";
