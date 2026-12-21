export declare const EVOLUTION_PARAMS_FILE = "app/data/evolution-params.json";
export interface Who {
    readonly speaker: string;
    readonly kind: string;
}
export interface Where {
    readonly weather: string;
    readonly daypart: string;
}
export type Tier = 'long' | 'creed';
export interface RecallEntry {
    readonly id: string;
    readonly at: number;
    readonly who: Who;
    readonly where: Where;
    readonly shock: boolean;
    readonly event: string;
    readonly feeling: readonly string[];
    readonly quote: string;
    readonly weight: number;
    readonly tag: readonly string[];
    readonly arousal: number;
    readonly tokens: readonly string[];
    readonly forgetting?: number;
    readonly activation?: number;
    readonly recallCount?: number;
    readonly tier?: Tier;
    readonly firstAt?: number;
    readonly lastAt?: number;
    readonly occurrences?: number;
}
/** 读参数件（形状不符即抛；不补键、不补默认）。返回形状即 `EvolutionParams` 的唯一权威。 */
export declare function loadEvolutionParams(file?: string): {
    daySeconds: number;
    forgetting: {
        baseDays: number;
        weightCoeff: number;
        arousalCoeff: number;
        recallCountCoeff: number;
        scale: number;
        archiveAt: number;
    };
    activation: {
        tauADays: number;
        weightCoeff: number;
        initialNormal: number;
        initialShock: number;
        initialWeightCoeff: number;
        rankCap: number;
    };
    recall: {
        activationBase: number;
        activationWeightCoeff: number;
        recallCountGain: number;
    };
    duplicate: {
        tokenOverlap: number;
    };
    merge: {
        singleOccurrences: number;
        creedOverlap: number;
    };
    creed: {
        spanDays: number;
        minRecallCount: number;
        maxFuzz: number;
        cap: number;
        occurrenceDivisor: number;
        occurrenceCap: number;
    };
    rearrange: {
        creedFallbackTier: Tier;
    };
};
/** 参数件形状（读件的 `ReturnType`）：消费方 import 本别名。 */
export type EvolutionParams = ReturnType<typeof loadEvolutionParams>;
/** `S` 式（M-05）要读的那三格；**本式在库内只有这一处实现**——检索侧（`recall.ts`）与读侧总装（`inject.ts`）都调本函数取 `S`，
 *  不另写式子、不另存系数（系数只从 `app/data/evolution-params.json` 的 `forgetting.*` 取）。 */
export interface ForgettingTerms {
    readonly id: string;
    readonly weight: number;
    readonly arousal: number;
    readonly recallCount?: number;
}
/** S（秒）＝baseDays·天×(1+0.5·weight+0.4·arousal)×(1+0.6·想起次数)（M-05）。 */
export declare function sOf(entry: ForgettingTerms, params?: EvolutionParams): number;
/** 模糊度（0–1）＝1−exp(−Δt/S)，Δt 自 lastAt；**信条恒 0**（M-04 不模糊）。 */
export declare function fuzzOf(entry: RecallEntry, nowSeconds: number, params?: EvolutionParams): number;
/** ① 遗忘推进（投影）：落盘 `forgetting`＝当前模糊度×scale；只读时间，不改 lastAt。 */
export declare function tickForget(entry: RecallEntry, nowSeconds: number, params?: EvolutionParams): RecallEntry;
/** 模糊度 ≥ archiveAt ⇒ 归档：不删，退出检索／合并／信条排名（M-05）；信条永不归档（M-04）。 */
export declare function isArchived(entry: RecallEntry, nowSeconds: number, params?: EvolutionParams): boolean;
/** 激活初值（M-08）＝基础（普通 initialNormal／冲击 initialShock）＋ initialWeightCoeff×weight。 */
export declare function initialActivation(shock: boolean, weight: number, params?: EvolutionParams): number;
/** 排序用激活＝min(activation, rankCap)（M-08「排序用封顶 5.0」），供检索配分取用。 */
export declare function activationForRank(entry: RecallEntry, params?: EvolutionParams): number;
/** ② 加固（M-07）：激活 += 0.5+0.5·weight；想起次数 += 1；**计时归零**（lastAt=now ⇒ 模糊度归 0、曲线随次数变缓）。 */
export declare function onRecall(entry: RecallEntry, nowSeconds: number, params?: EvolutionParams): RecallEntry;
/** ③ 巩固（M-06）：写日记时当天被取进材料的那批各再加固一次；「取过」由注入侧判 ⇒ 入参即那批（重复调用会重复加固）。 */
export declare function consolidateOnDiary(entries: readonly RecallEntry[], dayKey: string | number, params?: EvolutionParams): RecallEntry[];
