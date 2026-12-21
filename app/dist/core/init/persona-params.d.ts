/** 轴 id → 参数 id 的对照（装载一次；来源 `preset-axis.json:personalityAxes[]`）。 */
export declare const PERSONALITY_AXIS_PARAMS: readonly {
    readonly axis: string;
    readonly param: string;
}[];
/** 一个没有供上的轴（写清为什么，不静默跳过）。 */
export interface PersonaParamMissing {
    readonly axis: string;
    readonly param: string;
    readonly why: string;
}
/** 供给读数：供上了几项、哪几项缺（缺项**不出现**在 `params` 里，不拿 0.5 顶）。 */
export interface PersonaParamsSupply {
    readonly params: Readonly<Record<string, number>>;
    readonly missing: readonly PersonaParamMissing[];
    /** 这一份是从哪儿来的（读数用）。 */
    readonly source: string;
}
/**
 * **轴位 ⇒ `personaParams`**（纯函数）。
 * @param personaAxes 断面 `initParams.personaAxes`（`P1`…`P5` → t）；`null` ⇒ 一项都不供、逐轴记缺。
 */
export declare function personaParamsOfInitAxes(personaAxes: Readonly<Record<string, number>> | null, source?: string): PersonaParamsSupply;
