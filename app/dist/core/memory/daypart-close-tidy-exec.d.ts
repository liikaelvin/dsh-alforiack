/**
 * core/memory/daypart-close-tidy-exec.ts —— **整理执行·主流程**：时段收尾整理（排队 → 逐段跑 N 次 → 落桩／太泛池 → 读数）。
 *
 * 拆前 `tidyDaypartSegments` 297 行；现在它只按**原顺序**调用具名子函数（校验／DDL／逐段落库／合计／读数），
 * 分支、判据、错误文案、落库顺序与读数形状一字未改（落库子函数见 `daypart-close-tidy-land.ts`）。
 */
import type { DaypartName } from '../subconscious/daypart.js';
import type { PosTable } from './fact-check.js';
import { type TidyParams } from './tidy-params.js';
import type { TidyAskModelV19, TidyDaypartSegmentsRequest, TidyDaypartSegmentsResult, TidyPegTableV19 } from './daypart-close-tidy-segments-types.js';
type TopicAgentModule = typeof import('./topic-agent.js');
type TidyRunModule = typeof import('./tidy-run.js');
type ExpiryModule = typeof import('./unpegged-expiry.js');
/** 一次整理的已校验入参（校验顺序＝拆前的 775–820 行）。 */
export interface TidyRunInit {
    readonly dayKey: string;
    readonly daypart: DaypartName;
    readonly now: number;
    readonly askModel: TidyAskModelV19;
    readonly posOf: PosTable;
    readonly promptBody: string;
    readonly pegs: TidyPegTableV19;
    readonly mod: TopicAgentModule;
    readonly singleRun: TidyRunModule;
    readonly expiryMod: ExpiryModule;
    readonly params: TidyParams;
    readonly runsPerSegment: number;
    readonly retriesPerRun: number;
    readonly attemptsPerRun: number;
    readonly segmentParams: {
        readonly summaryMaxChars: number;
        readonly maxTokens: number;
        readonly reasoningEffort: string;
        readonly temperature: number;
    };
}
/** 入参校验（缺注入／形状不对一律抛，文案照拆前）；顺带取用 `import()` 的三个模块与参数。 */
export declare function prepareTidyRun(request: TidyDaypartSegmentsRequest): Promise<TidyRunInit>;
/**
 * **v19 时段收尾整理（H308 起＝多跑取多数；H312 起判不了＝太泛）**：排队（`buildTidyQueue`）→
 * 逐段跑 N 次 `tidySegment` → 按句群区间 `voteTidy` → 落桩／未成条池／**太泛池**。
 *
 * 拆前本函数 297 行；现在只按原顺序串：校验 → 排队 → 库／DDL → 逐段落库 → 合计 → 读数。
 * 各段的判据与落库顺序见 `runSegmentAttempts`／`landSegmentSummaries`／`landTooGeneric`（`-land.ts`）。
 */
export declare function tidyDaypartSegments(request: TidyDaypartSegmentsRequest): Promise<TidyDaypartSegmentsResult>;
export {};
