/**
 * core/model —— **模型接线**(阶段 6;纯编排)
 *
 * ⚠️ 与 `world/`／`perception/`／`memory/`／`diary/` 同理:**不进 `core/index.js` 那口桶**
 *    (接线属宿主侧入口,角色侧只经端口契约接触模型)。
 *
 * 出处:`team/spec-stage6.md` §1／§2／§5。
 */
export { percentile, runWiring } from './wiring.js';
export type { UsageReporter } from './wiring.js';
export { LOCAL_SOURCE_STATUS, LOCAL_THRESHOLDS, REMOTE_SOURCE_STATUS, REMOTE_THRESHOLDS, WIRING_LIMITATIONS, WIRING_PENDING_ITEMS } from './sources.js';
export { assertRouteKey, DEFAULT_ROUTE_ID, keyEnvOf, legOf, limitsOfLeg, listModelRoutes, loadModelRoutes, MODEL_KEY_MISSING, MODEL_NAME_MISSING, MODEL_PURPOSES, MODEL_ROUTE_CONFIG_INVALID, MODEL_ROUTE_UNKNOWN, MODEL_ROUTES_FILE, ModelRouteError, parseModelRoutes, routeOf, } from './routes.js';
export type { EnvReader, ModelPurpose, ModelRoute, ModelRouteKind, ModelRouteSummary, ModelRouteTable, RouteLeg, RouteLimits } from './routes.js';
export { createStreamingLlm, MODEL_STREAM_BROKEN, MODEL_STREAM_INVALID, ModelStreamError, runStream, singleShot, } from './stream.js';
export type { RunStreamOptions, StreamCommit, StreamDisplay, StreamEvent, StreamFragmentView, StreamingLlm, StreamOutcome, StreamReading, StreamValidate, } from './stream.js';
export { createSseDecoder, decodeSse, sseSource } from './sse.js';
export type { SseDecoder } from './sse.js';
