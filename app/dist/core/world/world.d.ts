/**
 * core/world/world.ts —— **世界系统**(环境侧;纯代码、纯函数)
 *
 * 出处:`team/spec-stage4.md` §1(范围)、§2.2(天气真的在变)、§2.3(离线可精确重放)。
 *
 * ## 原为 tick、现为事件驱动（2026-10-15 所有者裁定）
 * 旧口径(本文件旧 L7／L11／L20／L64):**`tick = 1 小时`** 是已载产品契约 ⇒ `TICK_SECONDS = 3600`,
 * 时间从初始时刻起**按 tick 累加**,「观测窗口＝N 个 tick」。
 * 裁定后:**tick 的概念删掉**(`app/reports/rebuild-blueprint.md` §5 第 2 条)——
 * - 窗口改由**事件到达的真实时刻序列**(`eventEpochSeconds`,由事件入口给)声明;
 * - 每次观察带**真实 `Δt`** = 本事件时刻 − 上次结算时刻,走 `lastAppliedAnchor`(只增);
 * - **无事件时不计算**:本文件没有任何自走路径,窗口为空即拒绝(R9),
 *   没有「到点自己跑一格」这回事。
 *
 * ## ★ 2026-10-16 所有者裁定（「**所有时间严格与现实同步**」）
 * 随机子流由**事件自己的真实时刻**派生（`createPrngForStep(seed, event.atEpochSeconds, 域)`），
 * **不再用一条连续流**——后者让天气由**事件到达次序**决定，而资产是「天气由**时间**决定，
 * 不由调用顺序决定」（`世界系统.md` L410／L415／L420）。段序号 k 即真实时刻，**无格子宽度**。
 *
 * ## 硬约束
 * - **世界不判断、不记录角色**(spec §1) ⇒ 本文件**不导入任何角色侧模块**
 *   (包括 `core/event/**`、`core/time.ts` —— 它们在 `app/selfcheck/lib/import-graph.mjs` 里属角色侧),
 *   也**不读取情绪/感情/记忆**(静态可查:见 `app/selfcheck/import-graph.mjs`);
 * - **零真实时钟**:本文件**不读** `Date.now`，也**不自己算 `Δt`** ——
 *   时刻与 `Δt` 都由**事件入口**算好后**传进来**(纯函数:同输入 ⇒ 同产出)。
 */
import type { WeatherWeight } from '../shared/weather.js';
import type { WorldAnchor, WorldEventInput, WorldRunRecord } from '../../types/world.js';
/** **桩标注**(Lead 裁定 3):凡形状未转述处一律带这枚标签。 */
export declare const SHAPE_STUB = "\u6869 \u00B7 \u5F62\u72B6\u672A\u8F6C\u8FF0";
/** 桩的登记名(Lead 裁定 3)。 */
export declare const SHAPE_STUB_REGISTERED_AS = "\u9636\u6BB5 4 \u6536\u5C3E\u524D\u5FC5\u8865\u8F6C\u8FF0(Lead \u88C1\u5B9A 3:\u7528\u6869\u843D\u5730\u4F1A\u8BA9\u6838\u5FC3\u5F62\u72B6\u53D8\u6210\u6211\u4EEC\u53D1\u660E\u7684)";
/** **零 token 的静态判定范围**(Lead 裁定 1;防后人按字面读)。 */
export declare const ZERO_TOKEN_SCOPE: string;
/** 一次世界推进的输入(事件驱动;**权重同样属预设库 ⇒ 由调用方给**)。 */
export interface WorldRunInputs {
    readonly anchor: WorldAnchor;
    /**
     * **事件序列**(每个事件带自己的真实时刻与 `Δt`；**测试输入 · 非产品数值**)。
     *
     * 原为 `windowTicks`(窗口长度＝多少个 tick)——**该口径已删**(2026-10-15 所有者裁定);
     * `Δt` 由**事件入口**的锚点链算好(`core/event/anchor.ts` 的 `advanceEventChain`),
     * 世界侧**只校验、不重算**(不制造第二个换算入口)。
     */
    readonly events: readonly WorldEventInput[];
    /** 天气权重(**预设库内容 ⇒ 挂起**;此处由夹具传入)。 */
    readonly weatherWeights: readonly WeatherWeight[];
    /** 事件权重(同上)。 */
    readonly eventWeights: readonly WeatherWeight[];
    /** 锚点原文的 SHA-256(便于对齐输入)。 */
    readonly anchorSha256: string;
    /** 模型调用计数(由调用方探针给出;spec §2.1 要求它**出现在产出里**)。 */
    readonly modelCallCount: number;
}
/** 窗口声明(产出里写明所用窗口;事件驱动口径)。 */
export declare function windowDeclaration(eventCount: number, elapsedWindowSeconds: number): string;
/** **结算一段事件窗口**:纯函数(同输入 ⇒ 逐字节同产出)。 */
export declare function runWorld(inputs: WorldRunInputs): WorldRunRecord;
export { createPrng, createPrngForStep, seedToState } from '../shared/prng.js';
export type { Prng } from '../shared/prng.js';
export { W0_STEP, WEATHER_NAMES, WEATHER_PERCENT_SUM, WEATHER_SET_SIZE, WEATHER_STATIC_PERCENT, WX_DOMAIN, assertWeatherVocabulary, initialWeather, selectWeather, weatherStaticWeights, } from '../shared/weather.js';
export type { WeatherName, WeatherWeight } from '../shared/weather.js';
export { ATMOSPHERE_COMBO_COUNT, DUR_DOMAIN, SEGMENT_DURATION_SPAN, SEGMENT_HOURS_MAX, SEGMENT_HOURS_MIN, TRANSITION_MATRIX_STATUS, WX_STEP_DOMAIN, segmentDurationHours, segmentWeather, worldAtmosphereCombos, } from './segment.js';
export type { WeatherTransitionWeights } from './segment.js';
export { DAYPART_NAMES, DAYPART_SET_SIZE, DAYPART_START_HOURS, DEFAULT_UTC_OFFSET_HOURS, daypartOf, hourOfDay, } from '../shared/daypart.js';
export type { DaypartName } from '../shared/daypart.js';
export { assertSegmentAnchor, rebuildSegments } from './anchor.js';
export type { RebuildInput, RebuiltSegment, SegmentAnchor } from './anchor.js';
export { ENV_DESCRIPTION_RULE, assertWeatherDescriptions, describeWeather } from './env-description.js';
export type { WeatherDescription } from './env-description.js';
export { WORLD_SEQ_RULE, assertMonotonicWorldSeq, maxWorldSeq, newerThanCursor } from './world-seq.js';
export { CIV_SIDE_FIELDS, NATURE_SIDE_FIELDS, SIDE_RULE, assertPresetSides } from './preset-sides.js';
export type { PresetSides } from './preset-sides.js';
export { EVENT_POOL_RULE, SKY_ITEM, SKY_NOT_FROM_SIDES, assertNoSkyInSides, mergeEventPool, } from './event-pool.js';
export { DERIVED_NOT_EVENT, PERIODIC_LANDING, THRESHOLD_RULE, assertDerivedNotEvent, crossedThreshold, } from './periodic.js';
export type { PeriodicTrace } from './periodic.js';
export { BOUNDARY_SOURCE_RULE, PERCEPT_OUTPUTS, PERCEPT_OUTPUT_COUNT, PERCEPT_OUTPUT_SOURCES, PERCEPT_SOURCES, PerceptOutputError, assertPerceptOutputs, assertPerceptSource, } from './percept-outputs.js';
export type { PerceptSource } from './percept-outputs.js';
export { SEQ_RULE, SEQUENCED_CLASS, WORLD_SEQ_FIELD, WORLD_STATE_CLASSES, WORLD_STATE_CLASS_COUNT, WorldStateClassError, assertSequencedEvent, assertWorldStateClasses, } from './state-classes.js';
export { BOTH_HOLD_RULE, CURSOR_HOME, SOLE_WRITE, STATELESS_RULE, StatelessReaderError, WORLD_CURSOR_FIELD, assertStatelessReader, } from './stateless-read.js';
export type { StatelessReader } from './stateless-read.js';
export { FILTER_OWNER_RULE, INTERACTION_KIND_COUNT, INTERACTION_KINDS, INTERACTION_WORLD_UPDATES, InteractionUpdateError, NO_ENV_CHANGE_KIND, assertInteractionKind, assertWorldUpdate, } from './interaction-updates.js';
export type { InteractionKind } from './interaction-updates.js';
export { ALL_SPACE_RULE, EXAMPLE_DISCLAIMER, LIVING_ZONES, LivingSpaceError, WHOLE_SPACE_RULE, assertLivingZone, assertNoPositionTracking, } from './living-space.js';
export type { LivingZone } from './living-space.js';
export { OUTDOOR_EXAMPLE_DISCLAIMER, OUTDOOR_KIND_COUNT, OUTDOOR_KINDS, OutdoorsError, PURE_ENVIRONMENT_RULE, assertOutdoorKind, assertPureEnvironment, } from './outdoors.js';
export type { OutdoorKind } from './outdoors.js';
export { DAYPART_MODULATION_COLUMNS, DAYPART_MODULATION_LANDING, DAYPART_MODULATION_ROW_COUNT, DAYPART_MODULATION_ROWS, MODULATION_MARKS, assertDaypartModulation, } from './daypart-modulation.js';
export type { DaypartModulationRow, ModulationMark } from './daypart-modulation.js';
export { NATURE_VISUAL_FIELDS, NATURE_VISUAL_LANDINGS, NATURE_VISUAL_SHAPE, WATER_ABSENT_RULE, WATER_MAY_BE_ABSENT, assertNatureVisuals, waterPresence, } from './nature-visuals.js';
export type { NatureVisualField } from './nature-visuals.js';
export { SEASON_HINTS, SEASON_HINT_LANDING, SEASON_HINT_ROLE, SEASON_HINT_SET_SIZE, assertSeasonHint, } from './season-hints.js';
export type { SeasonHint } from './season-hints.js';
export { CIV_ROOM_FIELDS, CIV_ROOM_LANDINGS, CIV_ROOM_SHAPES, assertCivRoomEntry, assertCivRoomField, assertCivRoomsSet, } from './civ-rooms.js';
export type { CivRoomField } from './civ-rooms.js';
export { PRODUCT_COUNT_RULE, PRODUCT_FREEDOM_RULE, SIDES, SIDE_BOUNDARY_RULE, SIDE_ROWS, THRESHOLD_FINAL_RULE, THRESHOLD_OWNER_RULE, THRESHOLD_SHARED_RULE, assertSideName, assertThresholdNeedsBoth, } from './orthogonal-sides.js';
export type { SideName } from './orthogonal-sides.js';
export { IDENTITY_FREE, LIBRARY_IS, LIBRARY_IS_NOT, LIBRARY_STATUS_KEYS, assertIdentityFree, assertLibraryStatus, } from './library-status.js';
export type { LibraryStatusKey } from './library-status.js';
export { TIME_SYNC_FORBIDDEN_MODES, TIME_SYNC_LANDING, TIME_SYNC_RULE, TimeSyncError, assertRealTimeSync, } from './time-sync.js';
export type { TimeSyncForbiddenMode } from './time-sync.js';
export { GROUND_SOUND_RULE, GROUND_TEXTURE_BY_MOISTURE, GROUND_TEXTURE_RULE, GROUND_WEATHER_LANDING, GroundWeatherError, assertGroundSoundRule, assertGroundWeatherRule, } from './ground-weather.js';
export { COMBO_CELL_COLUMNS, COMBO_CELL_RULE, COMBO_TABLE_FULL_RULE, COMBO_TABLE_PURPOSE_RULE, ComboCellError, assertComboCellSpeakable, } from './combo-check.js';
export type { ComboCellColumn } from './combo-check.js';
export { ATTENTION_MEMORY_RULE, BOTH_NEEDED, EVENT_PATH_LINE, NEUTRAL_RULE, TENDENCY_DETAILS, TENDENCY_RULE, WORLD_PATHS, assertBothNeeded, assertNoEmotionProduced, assertTendencyNotValue, pathOf, } from './modulation-paths.js';
export type { PathRow, WorldSource } from './modulation-paths.js';
export { CHECKABLE_ASSERTION, COUPLING_RULE, DIRECTION_RULES, NO_READ_LIST, ONLY_JOB_RULE, SEPARATION_RULE, WRITE_BYPASS_RULE, WRITE_PATHS, assertNoCharacterStateRead, assertNoDirectEdge, assertWriteBypassesHer, writePathOf, } from './world-boundary.js';
export type { WritePath, WritePathName } from './world-boundary.js';
export { FORMS_RULE, FORM_ROWS, ONE_WAY_RULE, ONE_WAY_ROWS, WRITE_NOT_SPEECH_RULE, GodActError, assertConstrainsWriteNotSpeech, assertGodActForm, assertOneWay, } from './wall-verdicts.js';
export type { GodActDisposal, GodActForm } from './wall-verdicts.js';
export { AUDITABLE_SINGLE_ENTRY_RULE, MULTI_ENTRY_COST_RULE, CACHE_REFRESH_NOT_ADVANCE_RULE, TIME_PERCEPTION_OWNER_RULE, UNIQUE_FILTER_SITE_RULE, WORLD_CLOCK_ONLY_RULE, WORLD_RECOMPUTABLE_RULE, assertNotWorldDuty, assertCacheRefreshNotAdvance, soleEntry, } from './miss-world14.js';
export { BEFORE_WRITE_ALLOWED_RULE, COST_NOT_ANNOUNCED_RULE, DIFFERENCE_IS_ESSENTIAL_RULE, EXISTENCE_TO_VARIABLE_RULE, HARM_IS_NOT_THE_MEASURE_RULE, JUDGMENT_NOT_MODULE_RULE, NO_NEW_MECHANISM_RULE, assertCostNotAnnounced, assertHarmIsNotTheMeasure, assertJudgmentNotModule, } from './miss-world15.js';
export { RANDOM_EVENT_FROM_SEED_RULE, STANCE_NOT_PROHIBITION_RULE, WORLD_IS_PURE_FUNCTION_RULE, assertRandomEventFromSeed, assertStanceNotProhibition, assertWorldIsPureFunction, } from './miss-world16.js';
export { FILTER_IS_NOT_A_CHARACTER_RULE, PERCEPTION_READS_WORLD_ONLY_RULE, WORLD_NOT_EMOTION_REMOTE_RULE, assertFilterIsNotACharacter, assertPerceptionReadsWorldOnly, assertWorldNotEmotionRemote, } from './miss-world17.js';
export { SAFETY_LAYER_SILENT_UNLESS_FACED_RULE, SPEECH_IS_A_WRITE_ATTEMPT_RULE, SYSTEM_SHOULD_NOT_STEP_IN_RULE, assertSafetyLayerSilentUnlessFaced, assertSpeechIsAWriteAttempt, assertSystemShouldNotStepIn, } from '../shared/miss-world18.js';
export { SHE_DOES_NOT_BECOME_ANOTHER_RULE, WRITE_REJECTED_SPEECH_PASSED_RULE, assertSheDoesNotBecomeAnother, assertWriteRejectedButSpeechPassed, } from './miss-world19.js';
export { STEP2_READS, STEP3_OUTPUTS, UPDATE_ORDER, UPDATE_STEP_COUNT, WORLD_LAYER, assertUpdateOrder, freshEvents, noticedEvents, updateOrderViolations, } from './update-order.js';
export type { Anchor, SeqEvent, UpdateOrderOwner, UpdateStep } from './update-order.js';
export { STEP_ANCHORED_LAYER, STEP_ANCHOR_QUOTE, TIME_PERCEPTION_LAYERS, TIME_PERCEPTION_LAYER_COUNT, assertTimePerceptionLayers, layerByTrigger, timePerceptionViolations, } from './time-perception-layers.js';
export type { TimePerceptionLayer } from './time-perception-layers.js';
export { MODULATION_LANDINGS, WEATHER_MODULATIONS, WEATHER_MODULATION_COLUMNS, WEATHER_MODULATION_COUNT, assertWeatherModulations, weatherModulationOf, weatherModulationViolations, } from './weather-modulation.js';
export type { WeatherModulation } from './weather-modulation.js';
export { CIV_FIELD_COUNT, CIV_FIELD_NAMES, EVENT_WEIGHT_MAX, EVENT_WEIGHT_MIN, NATURE_FIELD_COUNT, NATURE_FIELD_NAMES, assertClimateWeights, assertEventCatalog, assertH0Inputs, assertPresetEvent, assertPresetIdentity, normalizeClimateRow, } from './preset-fields.js';
export type { PresetEvent } from './preset-fields.js';
export { CIV_ORDER_PER_NATURE, COMBO_TABLE, assertComboTableFull, comboOf, } from '../shared/combo-table.js';
export type { ComboCell } from '../shared/combo-table.js';
