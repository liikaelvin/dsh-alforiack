import type { ModelTier, PromptMaterialsSource, PromptRecordWriter } from '../prompt/index.js';
import type { Llm } from '../../ports/llm.js';
import type { Timestamp } from '../../types/time.js';
import type { MillisecondSource } from '../../types/model-wiring.js';
export declare const CREED_PARAMS_FILE = "app/data/creed-params.json";
export type CreedTier = 'long' | 'creed';
/** 矛盾的一边（一条信条／记忆）：`text` 是命题原文，反义判定读它。 */
export interface CreedSide {
    readonly id: string;
    readonly text: string;
    readonly tier: CreedTier;
}
/** 留痕一条：`init` 建状态／`takeover` 取代／`resolve` 解除（§8.2「必须留痕：何时、因何」）。 */
export interface ConflictTrace {
    readonly at: number;
    readonly kind: 'init' | 'takeover' | 'resolve';
    readonly why: string;
}
/** §8.2 结构；`tension` 不存（派生量，由 `tensionAt` 现算，避免两份事实）。 */
export interface CreedConflict {
    readonly topic: string;
    readonly active: CreedSide;
    readonly standby: CreedSide;
    readonly score: {
        readonly active: number;
        readonly standby: number;
    };
    readonly since: number;
    readonly history: readonly ConflictTrace[];
    readonly heldSince: number | null;
    readonly resolved: boolean;
    readonly loserId?: string;
}
/** 参数件形状（出处写在 JSON 里，代码只读不解释）。 */
export interface CreedParams {
    readonly daySeconds: number;
    readonly conflict: {
        readonly takeoverLead: number;
        readonly resolveLead: number;
        readonly resolveHoldDays: number;
        readonly hitScoreGain: number;
        readonly initialScore: number;
        readonly tierOnResolve: CreedTier;
    };
    readonly tension: {
        readonly tauBaseDays: number;
        readonly onResolveTension: number;
    };
    readonly stateFilter: {
        readonly emo_fear: number;
        readonly aff_trust: number;
        readonly emo_ambivalence_baseline: number;
        readonly emo_distance: number;
    };
    readonly antonym: {
        readonly pairs: ReadonlyArray<readonly [string, string]>;
    };
}
/** 读参数件（形状不符即抛；不补键、不补默认）。 */
export declare function loadCreedParams(file?: string): CreedParams;
/** ① 建矛盾状态：反之 ⇒ 状态（active＝a、standby＝b，分数取计数零元）；不反 ⇒ `null`（自然共存，§8.1）。 */
export declare function newConflict(topic: string, a: CreedSide, b: CreedSide, now: number, params?: CreedParams): CreedConflict | null;
/** ② 一次命中：命中的那条 +1；反超 ≥3 取代（互换＋留痕）；分差 ≥5 且持续 14 天 ⇒ 解除（输家降 long、张力归零）。 */
export declare function conflictTick(state: CreedConflict, hitEntryId: string, now: number, params?: CreedParams): CreedConflict;
/** ③ 张力：`τ = 21天×stability`，`t = 1 − exp(−距今/τ)`；无阈值、无软门（§8.3）。已解除 ⇒ 张力归零。 */
export declare function tensionAt(state: CreedConflict, now: number, stability: number, params?: CreedParams): number;
/** ④ 状态滤镜：返回**偏移量**（四个系数 × 张力）。纯函数、不改任何基线；有效基线＝实际底色 ⊕ 本偏移（§8.4）。 */
export declare function creedFilter(tension: number, params?: CreedParams): Record<keyof CreedParams['stateFilter'], number>;
/** 统一调用层接线（六处迁移点各写一份等价形状）：`model` 判档、`clock` 计时、`writer` 落记录。 */
export interface CreedPromptEnv {
    readonly llm: Llm;
    readonly model: string;
    readonly tier?: ModelTier;
    readonly replyCapChars?: number;
    readonly clock: MillisecondSource;
    readonly writer: PromptRecordWriter;
    readonly deadline: Timestamp;
    /** 材料来源口（§3.6 hard 1「只给 cache 与 kind」）：给了 ⇒ 材料由它供（`cache.materials(kind, ctx)`）；
     *  不给 ⇒ 用本件的 `creedJudgeMaterials` 兜（装配侧接线前唯一可用来源）。 */
    readonly cache?: PromptMaterialsSource;
}
/** 一条既有信条（顺序＝入参顺序，本件不重排）。 */
export interface CreedJudgeSide {
    readonly id: string;
    readonly text: string;
}
