/**
 * `ui-api-turn-core.ts` —— **1→16 段与出话前的一腿**（阶段 3）。
 *
 * 从 `runTurnRound` 按阶段搬出（判据与调用顺序一字未改）。
 */
import { advanceExpectations, type ExpectationAdvanceReading, type ExpectationRecordReading } from './expectation-wire.js';
import type { TurnRoundState2 } from './ui-api-turn-prep.js';
/** 阶段 3／8：公共编排 1→16 段（出话前一腿）：交付、表达层、期待链开始、记忆 v2 涌现、1→16 段。 */
export declare function turnRoundPipeline(args: {
    readonly state: TurnRoundState2;
}): Promise<{
    delivery: import("./deliver-entry.js").EntryDelivery;
    promptEnv: import("./prompt-env.js").AdapterPromptEnv | null;
    wireWorld: import("../core/snapshot.js").SnapshotWorld;
    expressionState: import("./expression-state.js").ExpressionStateReading;
    addressFrameReading: import("./address-frame-wire.js").AddressFrameReading;
    addressFrameNotes: readonly string[];
    expressionStateWithAddress: {
        addressFrame: {
            desiredAddresses?: readonly string[] | undefined;
            userName?: string | undefined;
            iAmWho?: string | undefined;
            taIsWho: readonly string[];
        };
        restingLevels?: Readonly<Partial<Record<import("../core/emotion10.js").Emotion10Dim, number>>>;
        prevLevels?: Readonly<Partial<Record<import("../core/emotion10.js").Emotion10Dim, number>>>;
        truthDims?: readonly import("../core/emotion10.js").Emotion10Dim[];
        affection?: Readonly<Record<string, number>>;
        gaps: readonly string[];
    };
    selfViewLine: string | null;
    selfViewGap: string | null;
    nowSeconds: number;
    expectationAt: number;
    expectationCharterMode: boolean;
    expectationAxesOf: () => Parameters<typeof advanceExpectations>[0]["axes"];
    expectationAdvance: ExpectationAdvanceReading | null;
    expectationPromise: ExpectationRecordReading | null;
    expectationGap: string | null;
    impulseAxesLoad: import("./affection-impulse-wire.js").ImpulseAxesLoad;
    pipeline: import("./snapshot-entry.js").SnapshotTurnRun;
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
    config: import("./ui-api-config.js").UiWriteApiConfig;
    input: import("./ui-api-turn-types.js").TurnRoundInput;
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
export type TurnRoundState3 = Awaited<ReturnType<typeof turnRoundPipeline>>;
