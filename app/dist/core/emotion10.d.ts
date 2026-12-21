/**
 * core/emotion10.ts —— **情绪十维**（九个持续维 ＋ 一个瞬时惊讶）
 *
 * 出处（所有者裁定，run「H206 · 第十维舒缓」）：
 * - 「加第十维『舒缓 emo_relief』」——理由：教师在我们 2,907 条里给 `joy` 非零的 59 条，
 *   绝大多数是「事成了／担子卸下」（「忙完了，今天顺」「第二版过了」「架子搭完了」），
 *   而不是「得到／被肯定」；两类混在一维里，模型学不纯（joy 非零命中只 0.46）。
 * - 十维＝喜／悲／接纳／厌恶／恐惧／怒／惊讶／**舒缓**／趋近／疏离（`emo_relief` 插在 `emo_surprise` 之后）。
 *
 * ## 与 `core/emotion9.ts` 的关系（九维**保留不动**，回退用）
 * 本件**从 `emotion9.ts` 复制改造**：只加一维（`emo_relief`）与一条推动配对（`d_relief → emo_relief`），
 * 其余算式（clamp／瞬时惊讶／唤醒／接纳／趋近／疏离／余量口径）**逐字照抄、一字不改**。
 * 九维件不删：调用点若回退，改回 `emotion9` 即可，无需改数据。
 *
 * ## 两条硬口径（与九维同）
 * 1. **拉动**：推动维按 `state += d × coeff` 更新并 clamp 0–1；`coeff` **由调用方给**（本件不自定系数）。
 * 2. **瞬时**：`surprise` 只写当轮字段 `instantSurprise`，**不进累积状态、不进 `pushes`、不进价性分组**；
 *    轮末 `clearInstant` 清空 ⇒ 「存在一轮」。
 *
 * ## 〔如实登记〕推动维是**六**个，不是派单文字里的「七」个
 * 派单写「`applyDelta`（七个推动维）」，而它的八数清单含 `d_acceptance`。仓内 **H192** 已定：
 * `d_acceptance` **不是句子推动维**，是关系向度（设计 `变量定义.md:463` 第五对「感情状态＋当前情绪→关系冲动」），
 * 并由 `parseAppraisalDelta`（`core/appraisal-delta.ts:31,85-89`）**对 `d_acceptance` 抛错点名**；
 * 接纳改由本件 `acceptanceOf` 算（派单也写「接纳/趋近/疏离仍由感情＋情绪算（不变）」）。
 * ⇒ 本件 `PULL_PAIRS` 是**六对**（`d_joy/d_sadness/d_disgust/d_fear/d_anger/d_relief`）。
 * 若所有者裁定恢复「接纳由句子推动」，只需在 `PULL_PAIRS` 加一行 `['d_acceptance','emo_acceptance']`
 * 并把 `d_acceptance` 加回评价层键集，本文件其余算式不动。
 */
import type { AppraisalDelta } from './appraisal-delta.js';
/** 第十维（舒缓）在评价层的键名。 */
export declare const RELIEF_KEY: "d_relief";
/** 十维 id（顺序即所有者口径的顺序；`emo_surprise` 是瞬时维）。 */
export declare const EMOTION10: readonly ["emo_joy", "emo_sadness", "emo_acceptance", "emo_disgust", "emo_fear", "emo_anger", "emo_surprise", "emo_relief", "emo_approach", "emo_distance"];
export type Emotion10Dim = (typeof EMOTION10)[number];
/** 瞬时维（只存在一轮；不累积）。 */
export declare const INSTANT_DIM = "emo_surprise";
/** 持续维（九个；累积、可衰减回基线）。 */
export type Emotion10Persistent = Exclude<Emotion10Dim, typeof INSTANT_DIM>;
export declare const EMOTION10_PERSISTENT: readonly Emotion10Persistent[];
/** 情绪维的闭区间（`app/data/parameters.json` 各 `emo_*` 的文档范围 0–1）。 */
export declare const LEVEL_RANGE: readonly [number, number];
/**
 * 评价推动维 → 情绪维的配对表（一一对应；`surprise` **不在此表**：它不拉动）。
 * 〔H192〕`d_acceptance → emo_acceptance` **仍不在此表**（接纳＝关系向度，由 `acceptanceOf` 算）。
 * 〔H206〕新增 `d_relief → emo_relief`：舒缓**可以**被句子推动（「事过去了」就是这句话里的事）。
 */
export type Emotion10PullKey = Exclude<keyof AppraisalDelta, 'surprise'> | typeof RELIEF_KEY;
export declare const PULL_PAIRS: readonly (readonly [Emotion10PullKey, Emotion10Persistent])[];
/** 评价推动维 → 情绪维。 */
export declare const PULL_MAP: Readonly<Record<Emotion10PullKey, Emotion10Persistent>>;
export type PulledDim = (typeof PULL_PAIRS)[number][1];
/** 六个拉动维 id（顺序照 `PULL_PAIRS`）。〔H192 五维 ＋ H206 舒缓〕 */
export declare const PULLED: readonly PulledDim[];
/** 九个持续维的水平（0–1）。 */
export type Emotion10Levels = Readonly<Record<Emotion10Persistent, number>>;
/** 一轮的情绪状态：累积水平 ＋ **当轮**瞬时惊讶。 */
export interface Emotion10State {
    readonly levels: Emotion10Levels;
    /** 瞬时惊讶 0…1；`null` ＝ 判不了或已清理（**不按 0 顶**）。 */
    readonly instantSurprise: number | null;
}
/** 每维拉动系数（**由调用方给**：本件不设默认值、不设门槛）。只覆盖六个拉动维。 */
export type Emotion10Coeffs = Readonly<Record<PulledDim, number>>;
/**
 * 评价层入参：六数（`AppraisalDelta`）＋ `d_relief`。
 *
 * 〔H207〕`d_relief` **是可选键**：键不在＝**未判**（本机编码器 `_models/emotion-delta-v2` 现在只出 6 个数、
 * 没有 `d_relief`）⇒ `applyDelta` / `pushesOf` **不推进该维**（`levels.emo_relief` 原样保留）、也不算推动量。
 * **绝不补 0**：补 0 会把「没判」说成「没有舒缓」，这一维就永远是 0，等于假上线。
 */
export interface Emotion10Delta extends AppraisalDelta {
    /** 见上：可选 ＝ 未判。 */
    readonly [RELIEF_KEY]?: number;
}
/**
 * 接纳系数（**团队保底·待所有者裁**）：`acceptance = 0.5·aff_intimacy + 0.3·aff_trust + 0.2·(emo_joy − emo_anger)`
 * 依据设计 `变量定义.md:463`「第五对：感情状态＋当前情绪→关系冲动」——"此刻愿不愿不设防"取决于感情，
 * 不取决于他刚说哪句。系数是团队保底值：**要改就只改这一处**。与 `emotion9.ts` 逐字相同。
 */
export declare const ACCEPTANCE_COEFFS: Readonly<{
    intimacy: 0.5;
    trust: 0.3;
    joy: 0.2;
    anger: -0.2;
}>;
/** `acceptanceOf` 的取值面：感情层既有键＋当前情绪两键（**缺键 ⇒ 抛错点名，不按 0 顶**）。 */
export interface AcceptanceInputs {
    readonly affection: Readonly<Record<string, number>>;
    readonly levels: Readonly<Record<string, number>>;
}
/**
 * **接纳（关系向度）**＝`clamp01(0.5·aff_intimacy + 0.3·aff_trust + 0.2·(emo_joy − emo_anger))`。
 * 与 `emotion9.ts:121-128` 逐字相同（舒缓**不进**这条算式：松了口气不改变"愿不愿不设防"）。
 */
export declare function acceptanceOf({ affection, levels }: AcceptanceInputs): number;
/**
 * 趋近／疏离系数（**团队保底·待所有者裁**）——与 `emotion9.ts:139-149` 逐字相同。
 * 趋近＝想靠近的冲动；疏离＝想退开的倾向；两者各自独立（不做 1 − x）。
 * 舒缓**不进**这两条算式（与接纳同理：卸下担子不改变想靠近／想退开）。
 */
export declare const APPROACH_COEFFS: Readonly<{
    intimacy: 0.5;
    joy: 0.3;
    attachAnx: 0.2;
}>;
export declare const DISTANCE_COEFFS: Readonly<{
    anger: 0.4;
    disgust: 0.35;
    fear: 0.15;
    intimacy: -0.1;
}>;
/** `approachOf`／`distanceOf` 的取值面（缺键 ⇒ 抛错点名，不按 0 顶）。 */
export interface RelationImpulseInputs {
    readonly affection: Readonly<Record<string, number>>;
    readonly levels: Readonly<Record<string, number>>;
}
/** **趋近** `emo_approach`——此刻想靠近的冲动（0…1）。 */
export declare function approachOf({ affection, levels }: RelationImpulseInputs): number;
/** **疏离** `emo_distance`——此刻想退开的倾向（0…1）。与趋近**独立**，可同时高。 */
export declare function distanceOf({ affection, levels }: RelationImpulseInputs): number;
/** 形状对齐 `core/turn-context.ts` 的 `pushes`／`headrooms`（`Record<string, number>`）。 */
export type Emotion10Vector = Readonly<Record<string, number>>;
/** 建一份水平（只交给定值，不补默认：缺维由类型挡在编译期）。 */
export declare function levelsOf(values: Record<Emotion10Persistent, number>): Emotion10Levels;
/**
 * **一步拉动**：六个推动维 `levels += d × coeff` 并 clamp 0–1；
 * 惊讶**只写当轮字段**（`null` ⇒ 当轮记为判不了），**累积水平里没有它**。
 *
 * 〔H207〕**缺 `d_relief`（`undefined`）⇒ 该维不推进**（保持原值，既不补 0 也不猜）；
 * 其它五个推动维**缺键是类型违例** ⇒ 抛错点名（不静默跳过）。
 */
export declare function applyDelta(state: Emotion10State, delta: Emotion10Delta, coeffs: Emotion10Coeffs): Emotion10State;
/** **轮末**：清空瞬时惊讶（「存在一轮」——下一轮不残留）。累积水平一字不动。
 *
 *  **例外（所有者 2026-12-05）**：「舒缓值是单轮次生效，下一句重判，不保留状态」
 *  ⇒ `emo_relief` 在轮末**归零**，下一轮从 0 起算当轮推动（与「舒缓是担子卸下的瞬间」相符，
 *  不跨轮累积成长期情绪）。其余九维照旧累积。 */
export declare function clearInstant(state: Emotion10State): Emotion10State;
/**
 * **唤醒 `emo_arousal = max(恐惧, 怒, 惊讶)`**（2026-11-10 所有者修正原「max(九维)」，H206 不改）：
 * - **舒缓 `emo_relief` 不进唤醒**：松了口气是**降下来**，不是被激活；
 * - 只取高激活子集：恐惧／愤怒／当轮惊讶（接纳／趋近／疏离／舒缓高都**不代表被激活**）；
 * - 惊讶用**当轮**值（`instantSurprise !== null` 时计入；`null`＝判不了，**不按 0 顶**）；
 * - 各维已 clamp 0–1 ⇒ 结果自动落在 [0,1]。
 */
export declare const AROUSAL_DIMENSIONS: readonly string[];
export declare function arousalOf(state: Emotion10State): number;
/** 本轮**推动量**（`d × coeff`）：形状对齐 `turn-context.ts` 的 `pushes`。
 *  **惊讶不在此列**（瞬时维不拉动 ⇒ 不进 pushes）。
 *  〔H207〕**未判的 `d_relief` 不在此列**（没判就没有推动量，不记 0）。 */
export declare function pushesOf(delta: Emotion10Delta, coeffs: Emotion10Coeffs): Emotion10Vector;
/**
 * 本轮**剩余余量**（形状对齐 `turn-context.ts` 的 `headrooms`；**只给九个持续维，不给瞬时维**）。
 *
 * ⚠️ **口径未定（照 `emotion9.ts:246-254` 原样登记，不新增口径）**：`headroom_d` 的定义在仓内**无出处**
 * （`core/numeric/push-capture.ts:7,21-22,45-46` 与 `core/numeric/emotion-round.ts:14` 都写「由调用方给」）。
 * 本件只提供同一种**自洽的**口径 —— **朝背离基线那一侧到边界的余量**：
 * `v ≥ baseline ⇒ 1 − v`；`v < baseline ⇒ v`。调用方若要别的口径，应替换本函数而不是在此叠加默认值。
 */
export declare function headroomsOf(state: Emotion10State, baseline: Emotion10Levels): Emotion10Vector;
