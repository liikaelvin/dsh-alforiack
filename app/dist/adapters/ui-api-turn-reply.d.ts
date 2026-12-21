/**
 * `ui-api-turn-reply.ts` —— **出话**（阶段 5：`composeReplyFromReadings`／旧链回放、分层读数回填、关窗）。
 *
 * 从 `runTurnRound` 按阶段搬出（判据与调用顺序一字未改）。
 */
import type { TurnRoundState4 } from './ui-api-turn-layers.js';
/** 阶段 5／8：出话：`composeReplyFromReadings`（或旧链回放）＋ 分层读数回填 ＋ 关窗／找人状态。 */
export declare function turnRoundReply(args: {
    readonly state: TurnRoundState4;
}): Promise<{
    promptLayersReading: import("./ui-api-turn-types.js").PromptLayersReading | null;
    replyWithSelfView: import("../core/reply.js").ReplyComposition;
    legacy: import("../core/turn.js").TurnResult | undefined;
    memoryMaterial: import("../core/memory/inject.js").MemoryMaterial | null;
    awarenessReply: import("../core/pipeline-types-input.js").AwarenessTurnReading | null;
    toolMemory: import("./memory-store.js").RetrievalMemoryRead;
    reasoningText: string;
    onReasoning: (text: string) => void;
    logBlock: string | null;
    handoffPort: import("./handoff-wire.js").HandoffPort | null;
    steerWindow: import("./steer-bus.js").SteerWindow;
    memoryV2Emergence: import("./ui-api-memory-v2-emergence.js").MemoryV2EmergenceWireReading | null;
    memoryV2EmergenceGap: string | null;
    memoryRecallCharter: boolean;
    layeredSystem: string | undefined;
    layeredContext: string | undefined;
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
    expectationAxesOf: () => Parameters<typeof import("./expectation-wire.js").advanceExpectations>[0]["axes"];
    expectationAdvance: import("./expectation-wire.js").ExpectationAdvanceReading | null;
    expectationPromise: import("./expectation-wire.js").ExpectationRecordReading | null;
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
export type TurnRoundState5 = Awaited<ReturnType<typeof turnRoundReply>>;
