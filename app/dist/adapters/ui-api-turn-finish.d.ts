/**
 * `ui-api-turn-finish.ts` —— **回合收尾与产物组装**（阶段 6–8：拆条／回合末写入／断面／产物）。
 *
 * 从 `runTurnRound` 按阶段搬出（判据与调用顺序一字未改）。
 */
import { type Snapshot } from '../core/snapshot.js';
import { type ExpectationRecordReading } from './expectation-wire.js';
import type { TurnRoundState5 } from './ui-api-turn-reply.js';
import type { TurnPostPlan } from './ui-api-turn-types.js';
/** 阶段 6／8：回合收尾：连发拆条／教师前缀剥离／回合末写入 ＋ 窗口样本与整理排期。 */
export declare function turnRoundFinishTurn(args: {
    readonly state: TurnRoundState5;
}): Promise<{
    expectationGap: string | null;
    messages: readonly string[];
    refusalNotice: string | null;
    reply: import("../core/reply.js").ReplyComposition;
    turnEndWrite: import("../core/subconscious/turn-write.js").TurnWriteReading;
    windowHistoryAfter: readonly import("../types/emotion.js").WindowSample[];
    windowReadings: import("./window-readings.js").WindowReadings;
    closingDaypartKey: string | null;
    nowDaypartKey: string;
    postTurn: TurnPostPlan | null;
    expectationRecord: ExpectationRecordReading | null;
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
    expectationPromise: ExpectationRecordReading | null;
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
export type TurnRoundState6 = Awaited<ReturnType<typeof turnRoundFinishTurn>>;
/** 阶段 7／8：回合末断面：清交付 ＋ 追加窗口样本 ＋ 两层基线的第二道闸。 */
export declare function turnRoundSnapshotAfter(args: {
    readonly state: TurnRoundState6;
}): Promise<{
    afterWithHistory: Snapshot;
    affectionWrite: null;
    expectationGap: string | null;
    messages: readonly string[];
    refusalNotice: string | null;
    reply: import("../core/reply.js").ReplyComposition;
    turnEndWrite: import("../core/subconscious/turn-write.js").TurnWriteReading;
    windowHistoryAfter: readonly import("../types/emotion.js").WindowSample[];
    windowReadings: import("./window-readings.js").WindowReadings;
    closingDaypartKey: string | null;
    nowDaypartKey: string;
    postTurn: TurnPostPlan | null;
    expectationRecord: ExpectationRecordReading | null;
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
    expectationPromise: ExpectationRecordReading | null;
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
export type TurnRoundState7 = Awaited<ReturnType<typeof turnRoundSnapshotAfter>>;
/** 阶段 8／8：回合产物（`TurnRound`）的组装：读数块在 `ui-api-turn-readings.ts`。 */
export declare function turnRoundRoundOut(args: {
    readonly state: TurnRoundState7;
}): Promise<{
    messages: readonly string[];
    replySource: string;
    reasoningText: string;
    readings: Readonly<Record<string, unknown>>;
    refusalNotice?: string | undefined;
    pendingEvents: readonly import("./entry-pipeline.js").DeliveryItem[];
    pendingEventsNote: string;
    snapshot: Snapshot;
    initParamsBase: null;
    initParamsAxes: null;
    /** 〔turn.post〕本轮排给**后台泵**的整理（`null`＝不在时段边界上）；入口据此 `startBackgroundPostTurn`。 */
    postTurn: TurnPostPlan | null;
    reply: {
        text: string;
        refusal: boolean;
        used: readonly string[];
        gaps: readonly string[];
    };
    judged?: undefined;
} | {
    messages: readonly string[];
    replySource: string;
    reasoningText: string;
    readings: Readonly<Record<string, unknown>>;
    refusalNotice?: string | undefined;
    pendingEvents: readonly import("./entry-pipeline.js").DeliveryItem[];
    pendingEventsNote: string;
    snapshot: Snapshot;
    initParamsBase: null;
    initParamsAxes: null;
    /** 〔turn.post〕本轮排给**后台泵**的整理（`null`＝不在时段边界上）；入口据此 `startBackgroundPostTurn`。 */
    postTurn: TurnPostPlan | null;
    reply: {
        text: string;
        refusal: boolean;
        used: readonly string[];
        gaps: readonly string[];
    };
    judged: {
        act: unknown;
        force: unknown;
        certainty: unknown;
        emotion: unknown;
        actJudgedBy: unknown;
    };
}>;
