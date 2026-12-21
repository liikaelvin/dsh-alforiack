/**
 * `ui-api-turn-prep.ts` —— **回合准备**（阶段 1–2：入参、时间快照、状态文件、断面输入）。
 *
 * 从 `runTurnRound` 按阶段搬出（判据与调用顺序一字未改）。
 */
import type { TurnRoundInput } from './ui-api-turn-types.js';
import type { UiWriteApiConfig } from './ui-api-config.js';
/** 阶段 1／8：过场：入参解包 → 时间快照一行 → 状态文件 → 编辑／重生成备份闸 → 本轮的模型口与两路喂入。 */
export declare function turnRoundPrelude(args: {
    readonly config: UiWriteApiConfig;
    readonly input: TurnRoundInput;
}): Promise<{
    config: UiWriteApiConfig;
    input: TurnRoundInput;
    sentence: string;
    deadlineEpochSeconds: number;
    body: import("./ui-api-turn-types.js").TurnBodyInput;
    roundAt: number;
    fromTeacher: boolean;
    sentenceForModel: string;
    turnReminder: string;
    markPhase: (name: string) => void;
    state: import("../types/injection.js").StateInput;
    turnLlm: import("../ports/llm.js").Llm & {
        takeUsage?(): {
            readonly inputTokens: number;
            readonly outputTokens: number;
            readonly cacheReadInputTokens?: number;
        } | null;
    };
    windowFeed: import("./turn-feed.js").TurnWindowFeedInput | undefined;
    feed: import("./turn-feed.js").TurnFeed;
    turnInput: {
        window?: import("../core/turn.js").TurnWindowInput | undefined;
        archive: never;
        state: import("../types/injection.js").StateInput;
        sentence: string;
        constraint: string;
        deadline: {
            __kind: "timestamp";
            epochSeconds: number;
        };
    };
}>;
export type TurnRoundState1 = Awaited<ReturnType<typeof turnRoundPrelude>>;
/** 阶段 2／8：断面输入：初始化参数（人格半边／基线）＋窗口样本与四根线 —— 都在回合开始前读一次。 */
export declare function turnRoundSnapshotInputs(args: {
    readonly state: TurnRoundState1;
}): Promise<{
    snapshotFile: string;
    initParamsRead: import("../core/init/init-params.js").InitParamsRead;
    personaSupply: import("../core/init/persona-params.js").PersonaParamsSupply;
    personaWire: {
        personaParams?: undefined;
    } | {
        personaParams: Readonly<Record<string, number>>;
    };
    initWire: {
        dynamicsParams?: undefined;
        initProducts?: undefined;
    } | {
        dynamicsParams: {
            axes: Readonly<Record<string, number>>;
            resting: Readonly<Record<string, number>>;
        };
        initProducts: {
            resting: Readonly<Record<string, number>>;
            affectionBase: Readonly<Record<string, number>>;
        };
    };
    snapshotRawBefore: Record<string, unknown> | null;
    windowHistoryBefore: readonly import("../types/emotion.js").WindowSample[];
    tidyBoundaryBefore: import("./window-boundary.js").TidyBoundary | null;
    lineWire: import("./window-lines-wire.js").WindowLineWireReading;
    windowBeforeReadings: import("./window-readings.js").WindowReadings;
    windowStatWire: {
        readonly stat: Readonly<Record<string, number>> | null;
        readonly reading: ReturnType<typeof import("../core/numeric/window-lines.js").affectionWindowStatOf> | null;
        readonly reason: string | null;
    };
    sedimentWire: import("./sediment-wire.js").SedimentWireReading;
    baseBeforeView: import("../types/base-layer.js").SnapshotBaseBlocks | null;
    config: UiWriteApiConfig;
    input: TurnRoundInput;
    sentence: string;
    deadlineEpochSeconds: number;
    body: import("./ui-api-turn-types.js").TurnBodyInput;
    roundAt: number;
    fromTeacher: boolean;
    sentenceForModel: string;
    turnReminder: string;
    markPhase: (name: string) => void;
    state: import("../types/injection.js").StateInput;
    turnLlm: import("../ports/llm.js").Llm & {
        takeUsage?(): {
            readonly inputTokens: number;
            readonly outputTokens: number;
            readonly cacheReadInputTokens?: number;
        } | null;
    };
    windowFeed: import("./turn-feed.js").TurnWindowFeedInput | undefined;
    feed: import("./turn-feed.js").TurnFeed;
    turnInput: {
        window?: import("../core/turn.js").TurnWindowInput | undefined;
        archive: never;
        state: import("../types/injection.js").StateInput;
        sentence: string;
        constraint: string;
        deadline: {
            __kind: "timestamp";
            epochSeconds: number;
        };
    };
}>;
export type TurnRoundState2 = Awaited<ReturnType<typeof turnRoundSnapshotInputs>>;
