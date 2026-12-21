import { type Pole, type PresetValue } from './preset-gen.js';
import type { DynamicsParamsInput } from '../numeric/emotion-dynamics.js';
/** 本件版本（初始化产出与注入的产出口径标识）。 */
export declare const INIT_PARAMS_VERSION = "runtime-params/v2";
/** 性格参数前缀（`per_*`：H259 起 P1–P5 五项；与 `parameters.json` 的「性格参数」组逐字一致）。 */
export declare const PERSONA_PREFIX = "per_";
/** 〔H259〕表达参数前缀（`exp_*`：E1–E4 四项；只决定「显示多少」，不进 `personaParams`／动力学）。 */
export declare const EXPRESSION_PREFIX = "exp_";
/** `app/data/parameters.json` 一行（本件只取用得到的字段；其余原样忽略、不复制）。 */
export interface InitParamRow {
    readonly index: number;
    readonly id: string;
    /** `null` ⇒ 该行无标定区间（`aff_drift_band`／`appr_asem_weight`／`appr_bias`／世界两维）。 */
    readonly range: readonly [number, number] | null;
    /** 枚举行的取值逐字（现只有世界两维）。 */
    readonly values?: readonly string[];
    readonly kind?: string;
}
/** 一根性格轴（`preset-axis.json:personalityAxes[]` 的本件取用面）。〔H259〕`expressionAxes[]`（E1–E4）同形，
 *  用同一套装载口（`axisRowsOf`）——表达层的轴位同样由**档案里的极性**给端点值，只是不进 act／动力学。 */
export interface PersonalityAxisRow {
    readonly id: string;
    readonly paramId: string;
    readonly poles: {
        readonly left: {
            readonly endpoint: 'min' | 'max';
        };
        readonly right: {
            readonly endpoint: 'min' | 'max';
        };
    };
}
/** 表达层的一根轴（形状与 `PersonalityAxisRow` 逐字相同；分开命名只为读数时能分栏）。 */
export type ExpressionAxisRow = PersonalityAxisRow;
/** **初始化装载产物**（一次性读盘的结果）。 */
export interface InitParamsData {
    readonly root: string;
    /** `parameters.json` 全表，顺序＝`index` 1..N（逐位同名同序，与两张矩阵的 `columns` 同口径）。 */
    readonly rows: readonly InitParamRow[];
    /** P1–P5 性格轴（H259 起 5 根），顺序＝数据件顺序。 */
    readonly personalityAxes: readonly PersonalityAxisRow[];
    /** 〔H259〕E1–E4 表达轴，顺序＝数据件顺序（只决定「显示多少」；不进 act／动力学）。 */
    readonly expressionAxes: readonly ExpressionAxisRow[];
    /** `preset-axis.pending`（待裁名，原样带出；本件不据此造值也不删名）。 */
    readonly presetPending: readonly string[];
}
/** **档案**（本件入参）：十轴极性 ＋ 性格轴极性 ＋ 〔H259〕表达轴极性 ＋ 世界两维选择。
 *  ⚠️ 现仓内**没有**载 P 轴极性的持久化档案 schema（断面 `preset` 只有 `classId`）⇒ 本形状是**本单定义的入参契约**，
 *  由初始化侧给定；缺项一律登记待定、不按 0.5 顶。 */
export interface ProfileInput {
    /** 关系／底色轴极性（S1–S8；`preset-gen:presetOf(bits)` 的既有入参形态，如 `'LRLLRRLR'`）。 */
    readonly classId: string;
    /** P1–P5 极性（键＝轴 id）；缺 ⇒ 该轴登记待定。 */
    readonly persona?: Readonly<Record<string, Pole>>;
    /** 〔H259〕E1–E4 极性（键＝轴 id）；缺 ⇒ 该参数登记待定（表达层现无消费侧，见报告「本单没做的事」）。 */
    readonly expression?: Readonly<Record<string, Pole>>;
    /** 世界两维选择（键＝`env_nature`／`env_civ`，值须逐字∈该行 `values`）；缺 ⇒ 登记待定（无出厂默认值）。 */
    readonly world?: Readonly<Record<string, string>>;
}
/** 编译产出的**一项**：`value:null` ⇒ 无产出依据（原因在 `why`）。 */
export interface CompiledItem {
    readonly index: number;
    readonly id: string;
    readonly value: PresetValue | null;
    readonly source: 'preset-axis' | 'personality-axis' | 'expression-axis' | 'world-enum' | 'none';
    readonly why?: string;
}
/** **`compile` 的产出**：38 项逐项（顺序同 `parameters.json`）＋有值表＋待定表＋这回用的是哪份档案（`classId`）。 */
export interface CompiledProfile {
    readonly items: readonly CompiledItem[];
    readonly values: Readonly<Record<string, PresetValue>>;
    readonly pending: readonly {
        readonly id: string;
        readonly why: string;
    }[];
    readonly count: number;
    /** 生成这 38 项用的十轴极性（`restingOf(bits)` 要它；不重读档案）。 */
    readonly classId: string;
    readonly version: string;
}
/** 组装出的两份注入物（逐字对应 `PipelineDeps.personaParams` / `PipelineDeps.dynamicsParams`）。 */
export interface InitRuntimeParams {
    /** 性格层 `per_*`（`PipelineDeps.personaParams`：act 档的人格调制取这一份；H259 起 5 项）。 */
    readonly personaParams: Readonly<Record<string, number>>;
    /** 〔H259〕表达层 `exp_*`（E1–E4）：**只装不消费**（现无表达层消费腿，见报告「本单没做的事」）。
     *  不进 `personaParams`／`dynamicsParams`：表达层只决定「显示多少」，不改内部十维。 */
    readonly expressionParams: Readonly<Record<string, number>>;
    /** 动力学入参：`persona`（5 项 `per_*`）＋ `axes`（P1–P5 轴位）＋ `resting`（静息十维，**含人格端点修正**）。 */
    readonly dynamicsParams: DynamicsParamsInput;
    /** P1–P5 的轴位 `t`（与 `restingOf` 同一把尺：`(x−min)/(max−min)`；档案只给端点 ⇒ 现为 0／1）。 */
    readonly personaAxes: Readonly<Record<string, number>>;
    /** **该角色的静息值（含人格端点修正）**：`restingOf` 的基座 × `(1 + Σ a·(2t−1))`（a 逐格独立，见 `persona-endpoints.ts`）。 */
    readonly resting: Readonly<Record<string, number>>;
    /** **感情基础值（含人格端点修正）**：`affectionBaseOf` 的基座 ＋ 同一式插值；无基座的维不出现（逐条记 `gaps`）。 */
    readonly affectionBase: Readonly<Record<string, number>>;
    /** 逐条如实登记：给不出的项、以及给出来但下游会判缺的项（不静默）。 */
    readonly gaps: readonly string[];
    readonly version: string;
}
/**
 * 装载初始化数据件（**一次性**，main 之前）。
 * @param rootDir 工作区根（数据件按 `<rootDir>/app/data/<file>` 解析；不读 cwd、不读环境变量）
 * @throws 读不到／JSON 坏／形状不符（index 非逐位、重复 id、P 轴参数无区间…）⇒ 抛错点名，绝不回退默认值。
 */
export declare function loadInitParams(rootDir: string): InitParamsData;
/**
 * **`compile(档案)`：产出全部 38 项**（顺序＝`parameters.json` 的 `index` 1..N）。
 *
 * 有值来源三档（见文件头）：`preset-axis`（既有 `presetOf`）／`personality-axis`（P1–P7 端点）／
 * `world-enum`（档案里用户选的枚举串）。**其余项 `value:null` ＋ `why`**（不编数）。
 * 形状硬闸：产出的 id 集与顺序须与数据件清单**逐位一致**（少一项／多一项／错序都抛）。
 */
export declare function compileProfile(data: InitParamsData, profile: ProfileInput): CompiledProfile;
/**
 * 组装注入物：`deps.personaParams`（7 项 `per_*`）与 `deps.dynamicsParams`
 * （`persona`＝同一份 7 项、`axes`＝P1–P7 轴位〔本件变量名 `personaAxes`〕、`resting`＝静息值）。
 *
 * 缺项口径：7 项 `per_*` **缺一即抛**（act 档与动力学都要它们，缺了不按 0.5 顶）；
 * 静息值由 `preset-gen:restingOf(bits)` 给（**本件不重写算式**），它与动力学维集的差异（如 `emo_relief` 无静息行）
 * 如实写进 `gaps`，由下游 `pipeline` 记 `status='missing'` 并点名，不在本件补齐。
 */
export declare function runtimeParamsOf(data: InitParamsData, compiled: CompiledProfile): InitRuntimeParams;
