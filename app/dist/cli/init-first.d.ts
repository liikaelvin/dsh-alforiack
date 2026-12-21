import { type DraftPromotion } from '../adapters/draft-store.js';
import { type SeedSource } from '../core/init/world-seed.js';
import type { Pole } from '../core/init/preset-gen.js';
export interface FirstInitInput {
    readonly form: unknown;
    readonly prose: string;
    readonly bits: readonly Pole[];
    readonly gains?: Readonly<Record<string, number>>;
    readonly world: {
        readonly nature: string;
        readonly civ: string;
        readonly seed: string;
        readonly seedSource: SeedSource;
    };
    readonly atEpochSeconds: number;
    readonly snapshotPath: string;
    readonly memoryPath: string;
    readonly draftPath: string;
    readonly archivePath: string;
    /** 回合缓存目录（缺 ⇒ 默认 `app/runtime/turns`，锚定仓根、与 cwd／`--out` 无关；目录自动创建）。 */
    readonly turnsDir?: string;
    /** 〔H72〕一个预设的**产物**（区域／景观／天气三件，形状见 `core/init/world-preset-products.ts`）。
     *  **缺 ⇒ 草稿不塞该键**（产品默认路径逐字不变）；给了 ⇒ 原样进草稿，由 `confirmDraft` 在任何写之前校验。
     *  本件**不产生**取值：调用方给什么就搬什么，不补默认、不兜底。 */
    readonly presetProducts?: unknown;
}
export interface FirstInitRun {
    readonly snapshotPath: string;
    readonly memoryPath: string;
    readonly archivePath: string;
    readonly promotion: DraftPromotion;
    readonly turnZeroPath: string;
    readonly emotionDims: number;
    readonly emotionPending: readonly string[];
    readonly values: number;
    readonly presetPending: readonly string[];
    readonly memories: number;
    readonly leftovers: number;
    readonly pending: readonly string[];
    readonly checks: readonly string[];
    readonly world: {
        readonly nature: string;
        readonly civ: string;
        readonly seed: string;
        readonly seedSource: string;
        readonly weather: string;
        readonly daypart: string;
    };
    /** `C1` 读数：派生视图叶子条数（现算，断面里不落）；盘上断面**残留的派生块**（应为空数组）。 */
    readonly derivedLeaves: number;
    readonly onDiskDerived: readonly string[];
    /** `C1` 幂等保护：开跑时三件不可逆物的读数（`exists` 全为 `false`，否则本函数早已抛）。 */
    readonly idempotency: readonly string[];
}
/** 装配并落盘（唯一写路径：`confirmDraft` → `mergeSnapshot`），返回读数。 */
export declare function runFirstInit(input: FirstInitInput): FirstInitRun;
/**
 * 断面自检（**只读盘重算**，不看写路径的中间变量）：任一条不过 ⇒ 抛（不静默）。
 * `C1` 口径：盘上只有**输入与状态** ⇒ 先把盘上断面喂给 `deriveSnapshotView` 现算 53 条派生，再逐条比对；
 * 另加两条写侧判据：盘上**不得**残留派生块（`slimSnapshotOf(raw).removed` 为空）、输入与状态路径**逐条在盘**。
 * `gaps`／`pending` 的期望值在**本件就地另组一份**（不与视图共用同一段拼装）⇒ 两侧模板若漂移，这条会红。
 */
export declare function selfcheckFirst(input: FirstInitInput, pending: readonly string[]): readonly string[];
