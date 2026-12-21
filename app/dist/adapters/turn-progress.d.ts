/**
 * adapters/turn-progress.ts —— **这一轮她现在做到哪一步**（只读、进程内、不落盘）
 *
 * 为什么要有这一件：一轮对话要 8–11 秒，页面上却只有一个「正在输入…」，用户不知道她在干嘛。
 * 真·流式（逐 token）要先改模型端口与服务层的流式响应，那是另一件事；这里先做**能立刻看到的那一层**：
 * 后端在处理这一轮时把「阶段」写在进程内存里，页面用 `GET /turn/state` 每 400ms 问一次，
 * 就能显示「她在想 / 她在写 / 她在记」。
 *
 * 三条纪律：
 * 1. **只读**：本件不写盘、不落任何文件；进程一停，阶段自然归零。
 * 2. **不新增写入口**：`POST /turn` 是既有写入口，这里只是它内部的一行状态标注。
 * 3. **多档案无冲突**：同一进程同时只服务一个档案（切档案会重启后端），所以状态不需要按档案分键。
 */
import type { ServiceRoute } from './local-service.js';
export declare const TURN_PHASES: readonly ["idle", "thinking", "recalling", "diarizing", "tidying", "working", "saving"];
export type TurnPhase = (typeof TURN_PHASES)[number];
/**
 * 〔双泵〕**阶段是谁标的**：`turn`＝前台那一轮（用户正在等）；`post`＝后台整理（用户没在等）。
 *
 * 为什么要这一格：`turn-progress` 是**进程内单例**，双泵之后有两个来源都往这里标
 * （`docs/plan-call-chain.md` v2 §2.3「阶段反馈」）。没有来源标记时，后台整理会把前台那一轮的
 * 阶段顶掉、或在前台跑着时把 `idle` 标上。页面按 `phase` 显示（`tidying` ⇒「她在整理记忆」，逻辑不变），
 * 来源只用来判断「这一格现在归谁」。
 */
export type PhaseSource = 'turn' | 'post';
/** 阶段快照（对外的形状）。 */
export interface TurnStateSnapshot {
    readonly phase: TurnPhase;
    readonly since: number | null;
    readonly source: PhaseSource | null;
}
/** 发一个工具块（谁真调了工具谁发；没人订阅就什么都不做）。 */
/** 〔流式〕把一段增量交给页面（块 kind=text；`delta:true` 表示这是增量，不是整段）。 */
export declare function emitTextDelta(delta: string, atEpochSeconds: number): void;
export declare function emitToolBlock(input: {
    readonly tool: string;
    readonly status: 'started' | 'done' | 'failed';
    readonly result?: string;
    readonly atEpochSeconds: number;
}): void;
/**
 * 标一个阶段（`/turn` 内部调用；`since` 只在离开 idle 时重记）。
 * `source` 缺省 `'turn'`（前台）——既有调用点一处不改；后台整理那一拍显式传 `'post'`。
 */
export declare function markTurnPhase(phase: TurnPhase, nowEpochSeconds: number, source?: PhaseSource): void;
/** 当前阶段（读数用）。 */
export declare function currentTurnPhase(): TurnStateSnapshot;
/** 路由名（页面就用这一条）。 */
export declare const TURN_STATE_PATH = "/turn/state";
/** 阶段流的路由名（SSE；只读）。 */
export declare const TURN_EVENTS_PATH = "/turn/events";
/**
 * **`GET /turn/events`**（只读 SSE）：阶段一变就推一帧 `data: {"phase","since","source"}`。
 *
 * 什么时候结束：
 * - 已经看到过 `thinking`／`saving`，然后再回到 `idle` ⇒ 这一轮完了，收尾；
 * - 打开时本来就是 `idle`，且 1.5 秒内没有新一轮 ⇒ 直接收尾（**不让探活的脚本挂 3 分钟**）；
 * - 兜底 180 秒。
 * 它**不触发任何一轮**，只是把 `/turn` 内部已经标好的阶段转发出去（不新增写入口）。
 */
export declare function buildTurnEventRoutes(): readonly ServiceRoute[];
/**
 * **`GET /turn/state`**（只读）：`{ phase, sinceEpochSeconds, elapsedMs }`。
 * `phase='idle'` ⇒ 这一轮结束了（页面据此把阶段行收掉）。
 */
export declare function buildTurnStateRoutes(config?: {
    readonly now: () => number;
}): readonly ServiceRoute[];
