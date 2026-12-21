import { type Pole } from '../core/init/preset-gen.js';
export declare const PRESET_AXIS_FILE = "app/data/preset-axis.json";
/** `classId` 的位序（＝`preset-axis.json:axes[]` 的文件顺序：S1–S6 关系层、S7–S8 底色层）。 */
export declare const CLASS_ID_AXES: readonly string[];
/** 性格层轴 id（＝`personalityAxes[]`）；**只有端点表里有格的**才进 `applyPersonaEndpoints`，其余逐条点名。 */
export declare const PERSONALITY_FORM_AXES: readonly string[];
/** 表单 13 根轴的 id（顺序即报错时的点名顺序；＝8 位 `classId` 轴 ＋ 性格轴）。 */
export declare const PROFILE_AXIS_IDS: readonly string[];
/** 滑条值域（页面 `input[type=range]` 的 min／max，逐字）。 */
export declare const AXIS_SLIDER_MIN = -100;
export declare const AXIS_SLIDER_MAX = 100;
import { type LineFields, type SourceLine } from './source-lines.js';
/** 来源行号（对外仍是 `functionLineOf`）：解析在 `adapters/source-lines.ts`，本件只转一手。 */
export declare const functionLineOf: (file: string, needle: string) => SourceLine;
/** 一条读数的来源（函数 ＋ 文件 ＋ 行号；「链」两段＝基座谁给、修正谁做）。行号查不到 ⇒ `null`＋`lineWhy`（B-42）。 */
export interface ReadingSource extends LineFields {
    readonly fn: string;
    readonly file: string;
    readonly adjustFn?: string;
    readonly adjustFile?: string;
    readonly adjustLine?: number | null;
}
/** 一维读数：算出来的给值，算不出来的**给 `null` ＋ 为什么**（不拿 0 顶）。 */
export interface ProfileDim {
    readonly id: string;
    readonly label: string;
    readonly value: number | null;
    readonly status: 'ok' | 'pendingDriver' | 'no-base';
    readonly why?: string;
    /** 该维的值域（**取既有区间表**：`PARAM_RANGE_BANDS`；静息无符号维取产出带 `[rMin, r]`）——页面按它归一，
     *  不自己写区间（页面只做 `(v−low)/(high−low)` 这一步画图换算，不改任何读数）。 */
    readonly range: {
        readonly low: number;
        readonly high: number;
    };
    readonly source: ReadingSource | null;
}
/** `/init/profile` 的响应体（`ok:false` 时只有 `code`／`reason`／`required`）。 */
export interface ProfileResponse {
    readonly ok: boolean;
    readonly note: string;
    readonly profile: Record<string, unknown>;
    readonly classId: string;
    readonly resting: {
        readonly values: Record<string, number>;
        readonly dims: readonly ProfileDim[];
        readonly band: {
            readonly floor: number;
            readonly band: number;
        };
    };
    readonly affection: {
        readonly values: Record<string, number>;
        readonly dims: readonly ProfileDim[];
        readonly band: {
            readonly floor: number;
            readonly band: number;
        };
    };
    /**
     * 〔R56／R57〕称呼的入参 ＋ 当场渲出来的**三行**（v3：关系／候选＋可用别的／固定句）。
     * `fields.taIsWho` 进档案区块 `relation_anchor`；`fields.iAmWho` 进认知层（**不进档案**）。
     * `candidates` 是只存的两样（用户的名字＋「你怎么称呼TA」标签）在候选句里的原样。
     */
    readonly addressFrame: {
        readonly fields: {
            readonly taIsWho: readonly string[];
            readonly iAmWho: string | null;
        };
        readonly belongs: {
            readonly taIsWho: string;
            readonly iAmWho: string;
        };
        readonly candidates: {
            readonly userName: string;
            readonly desiredAddresses: readonly string[];
        };
        readonly rendered: {
            readonly relation: string;
            readonly candidates: string;
            readonly fixed: string;
            readonly bands: {
                readonly intimacy: string;
                readonly emotion: string;
            } | null;
            readonly text: string;
        };
    };
    readonly sources: Record<string, unknown>;
    readonly gaps: readonly string[];
}
/** 十维＝`PARAM_RANGE_BANDS` 的九个 `emo_` 维 ＋ 唯一缺矩阵行的 `emo_relief`（顺序照 `parameters.json` #10–#19）。 */
export declare function restingDimList(): readonly string[];
/** 六维＝`PARAM_RANGE_BANDS` 的六个 `aff_` 维（顺序照 `parameters.json` #1–#6）。 */
export declare function affectionDimList(): readonly string[];
/** 该维的值域：情绪维＝静息产出带 `[RESTING_FLOOR, RESTING_BAND]`（`resting-weights.json` 的 rMin／r）；
 *  其它维＝`PARAM_RANGE_BANDS` 的同名区间（`parameters.json` 编译侧同源件）。**页面只按它归一，不自己写区间。** */
export declare function rangeOfDim(id: string): {
    readonly low: number;
    readonly high: number;
};
/** 坏请求（**调用方给错参数**，不是服务端故障）——路由据此回 400 ＋ 点名缺什么。 */
export declare class ProfileBadRequest extends Error {
    readonly required: Readonly<Record<string, string>>;
    readonly code = "profile-bad-request";
    constructor(message: string, required: Readonly<Record<string, string>>);
}
/** 读 `axes`：13 根都在、都是 −100…+100 的有限数、且**不为 0**（页面硬规矩①「中线不可选」）。 */
export declare function readAxes(raw: unknown): Record<string, number>;
/**
 * 13 根轴里的 8 根 `classId` 轴 ⇒ 8 位极性串（**适配层转换**；算式在 core 里，本件只搬形状）。
 * - 键序＝`preset-axis.json:axes[]` 的文件顺序（S1–S8），滑条 >0 ⇒ 轴右极 `R`、<0 ⇒ 左极 `L`（0 已被 `readAxes` 拒）；
 * - `S7`／`S8`（底色层 `emo_joy`／`emo_sadness`）与 S1–S6 同一把尺，**不再是外挂开关**（R40）。
 */
export declare function bitsOfProfileAxes(axes: Readonly<Record<string, number>>): Pole[];
/** 性格层里**没有端点格**的轴（现应为空集：`resting-persona.json`／`affection-persona.json` 的 axes 与 `personalityAxes` 逐位相等）。 */
export declare function personaAxesWithoutCells(): readonly string[];
/** P 轴滑条 ⇒ 端点表轴位 `t`（`t=(v+100)/200`，与 `(x−min)/(max−min)` 同一把尺）；只保留表里有格的轴。 */
export declare function personaPositionsOf(axes: Readonly<Record<string, number>>): Record<string, number>;
/**
 * `/init/profile` 的全部读数：**只调既有函数**，把结果与来源摊平。
 * 入参是**已解析的请求体**（路由负责 HTTP 那层）；本函数对坏参抛 `ProfileBadRequest`。
 */
export declare function profileOf(raw: unknown): ProfileResponse;
