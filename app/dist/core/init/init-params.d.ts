/** 断面顶层的新增格（与 `classId`／`preset` 并排）。 */
export declare const INIT_PARAMS_KEY = "initParams";
/** 本块自己的版本号（断面 schema 仍是 `snapshot/1`：这是**新增的可选块**，不是升版）。 */
export declare const INIT_PARAMS_VERSION = "init-params/v1";
/** 落盘那一刻的来路（读数里回显，免得日后分不清「哪一次算的」）。 */
export declare const INIT_PARAMS_SOURCE = "POST /init/profile \u2192 profileOf\uFF08adapters/init-profile.ts\uFF09";
/** 落盘的那一份参数（逐字段都是 `profileOf` 当次的返回值；本件只搬不算）。 */
export interface InitParams {
    readonly version: string;
    /** 落盘时刻（＝确认那一刻的时刻读数，由调用方给；本件不取时钟）。 */
    readonly at: number;
    readonly classId: string;
    /** 13 根产品滑条的原样值（S1–S8、P1–P5；−100…+100 的有限数）。**初始值，永不改。** */
    readonly axes: Readonly<Record<string, number>>;
    /**
     * 〔R109〕13 轴的**当前值**（`team/DECISIONS-xinyun.md` #52：`轴值 = 初始值 ＋ Σ 有效核心记忆在该轴的增量`）。
     * - 初始化那一刻＝`axes` 的逐位拷贝（此时还没有任何核心记忆 ⇒ 增量为 0）；
     * - 之后只在「升核／换核」时由 `core/memory/creed-growth.ts:rebaseAxes` 改写（`adapters/axis-writeback.ts` 落盘）；
     * - **旧断面没有这一格**（R109 之前的断面）⇒ 读回来是 `undefined`，轴值由 `recomputeAxes` 现算，
     *   **不拿 0 顶、也不拿 `axes` 冒充当前值**。
     */
    readonly axisValues?: Readonly<Record<string, number>>;
    /** P1–P5 的轴位 t∈[0,1]（`profileOf` 的 `profile.personaAxes`，逐位抄）。 */
    readonly personaAxes: Readonly<Record<string, number>>;
    /** 十维静息（`profileOf` 的 `resting.values`，逐位抄）。 */
    readonly resting: Readonly<Record<string, number>>;
    /** 六维感情基线（`profileOf` 的 `affection.values`，逐位抄）。 */
    readonly affectionBase: Readonly<Record<string, number>>;
    /** 这一份是「哪一次调用算的」。 */
    readonly source: string;
}
/** 读结果：没有这一块（旧断面）⇒ `params:null` ＋ 原因；有且合法 ⇒ `params`。 */
export interface InitParamsRead {
    readonly params: InitParams | null;
    readonly reason: string | null;
}
/**
 * `POST /init/profile` 的返回体 ⇒ 落盘形状（**逐位搬，不算**）。
 *
 * 入参用**结构类型**（不 import adapters：`core/**` 不许反向依赖 `adapters/**`，见 `app/scripts/check-layers.mjs`）。
 * 缺块／形状不符 ⇒ **抛并点名**（`ok:false` 的响应不接受：那说明这次没算出参数）。
 */
export declare function initParamsOfProfile(profile: {
    readonly ok: boolean;
    readonly classId: string;
    readonly profile: Readonly<Record<string, unknown>>;
    readonly resting: {
        readonly values: Readonly<Record<string, number>>;
    };
    readonly affection: {
        readonly values: Readonly<Record<string, number>>;
    };
}, at: number): InitParams;
/** 一块读回来的 `initParams`：**只认自己认识的键**，多出来的忽略（新→旧兼容），缺的按形状硬校验。 */
export declare function readInitParams(raw: Record<string, unknown> | null): InitParamsRead;
/** 写后读数（落到哪个文件／写了几个键／回读是否逐位相等）。 */
export interface InitParamsWrite {
    readonly path: string;
    readonly key: string;
    readonly chars: number;
    readonly verified: true;
    readonly dims: {
        readonly personaAxes: number;
        readonly resting: number;
        readonly affectionBase: number;
        readonly axes: number;
    };
}
/**
 * **落盘**：把这一份参数合并写进断面，并**从盘上读回逐位核对**（不一致即抛）。
 * 写口＝`core/snapshot.ts:mergeSnapshot`（既有原子写；不新增写入口）。
 */
export declare function writeInitParams(snapshotPath: string, params: InitParams): InitParamsWrite;
/** 从断面文件读（缺文件 ⇒ `params:null` ＋ 原因；有块但坏 ⇒ 抛）。 */
export declare function initParamsOfSnapshot(snapshotPath: string): InitParamsRead;
