/**
 * core/lifecycle.ts —— **打开与关闭**（T2）
 *
 * ## 这件的职责边界（只此三条）
 * 1. `onOpen()`：一次「打开软件」的**判定**——是不是**真的新开一次**、要不要发 `app.open` 信号；
 * 2. `onClose()`：一次「关掉软件」的**判定**——**只保存**（把「最后在场／关闭时刻」写进自己的片区），
 *    **不干重活**（不补演、不调模型、不动记忆、不发第二条信号）；
 * 3. 幂等台账：同一个幂等键**只处理一次**——**重复打开不重复补演**。
 *
 * 本件**不**做：补演怎么演（归 T6 `core/hibernate.ts`）、界面怎么显示（T7）、
 * 分派表怎么注册（T8）、信号清单怎么加（`core/events.ts`，本单写域外）。
 *
 * ## 信号 id：`app.open`／`app.close` 目前**不在** `SIGNAL_IDS` 里
 * `core/events.ts` 的清单是本批既有的 19 条（16 段＋3 生命周期），**本单写域不含它** ⇒ 不擅自加 id
 * （清单与 `SIGNAL_REGISTER` 必须同集改动，归 A3／D1）。所以：
 * - 本件把两条信号的 id／载荷形状／幂等键**定死在这里**（`LIFECYCLE_SIGNAL_IDS`）；
 * - 入口侧眼下把 `app.open` 折成 `turn.open`（`trigger` 原样留 `app.open`），见
 *   `app/src/adapters/ui-api.ts:EVENT_SIGNALS`——那是**降级路**，`trigger` 仍能区分是「打开」还是「用户说了一句」；
 * - **要在分派表里注册什么**写在 {@link LIFECYCLE_WIRING}（给 T8 的行；本件不碰 `core/main.ts`）。
 *
 * ## 「只保存」怎么落地
 * 缓存片区里的**一条**记录就是「上次打开／关闭的样子」。关闭时写的补丁只含这四个时刻／开关字段，
 * 不夹带任何派生物；`handle` 对 `turn.close` **不产出 `emits`**（有测试盯着这条）。
 *
 * ## `app.open` 载荷里的 `lastSeenAt` 是**打开前**的原值（不是 `now`）
 * `payload.prevLastSeenAt` 是权威名，`payload.lastSeenAt` 是**同值别名**——
 * 因为 T6 `core/hibernate.ts` 的 `handle` 现存读法就是 `signal.payload['lastSeenAt']`（离线起点），
 * 语义必须一致，故不再另造第二个含义。打开**之后**的在场时刻在 `payload.openedAt` 与 `result.state.lastSeenAt` 里。
 * 若载荷给 `now`，T6 算出的离线时长恒为 0 ⇒ 五天回溯永远不触发（这是上一版被退的原因之一）。
 *
 * ## 「已打开态重启」：**交出原值、不改写片区**
 * 台账已是 `open === true`，入口又调了一次 `onOpen`（典型场景：进程崩掉没走 `onClose`，重启后重新打开）⇒
 * 判 `duplicate`、不发 `app.open`（**不重复补演**），并且**一个字都不改** `lastSeenAt`——
 * 片区里的「上次在场」原值保持可读；同一个原值也从结果字段 `prevLastSeenAt` 交出去。
 * 时序写死在 {@link LIFECYCLE_WIRING}.`restartHandoff`：T6 必须在 pump 之前读片区 `lifecycle.lastSeenAt`
 * （或直接吃 `onOpen().prevLastSeenAt`）——否则重启路径上五天回溯没有输入（这是上一版被退的原因之二）。
 * 若入口给了**新的** `sessionId`（真重启），则按「新一次打开」处理、载荷同样携带 `prevLastSeenAt`。
 *
 * ## 数值纪律
 * 本件**没有一个业务数值常量**：没有阈值、没有天数、没有冷却。
 * 唯一的两处「数」是台账序号 `openId` 的 `0`（还没开过）与 `+1`（开一次加一）——它们是**计数器的位置**，
 * 不是口径值。离线多久算入睡（5 天）、补演上限（3 天）等**一律不在此处**，归 `app/data/lifecycle-params.json`
 * 与 T6。钟由调用方给（`now`，epoch 秒），本件不取墙钟。
 */
import type { Signal } from './events.js';
import type { RegisteredModule } from './main.js';
/**
 * 生命周期信号 id（**外部事件名**，与 `adapters/ui-api.ts:EXTERNAL_EVENTS` 同名）。
 * ⚠️ 尚不在 `core/events.ts:SIGNAL_IDS` 里；本件不改清单（写域外），只把形状与语义定在这里。
 */
export declare const LIFECYCLE_SIGNAL_IDS: readonly ["app.open", "app.close"];
export type LifecycleSignalId = (typeof LIFECYCLE_SIGNAL_IDS)[number];
/** 是不是两条生命周期信号之一（未知串一律 false，不猜；不抛）。 */
export declare function isLifecycleSignalId(value: unknown): value is LifecycleSignalId;
/** 本模块 id ＝ 它的缓存片区名（`main.ts` 的契约：一个模块只能写 `patch.owner === id` 的片区）。 */
export declare const LIFECYCLE_MODULE_ID = "lifecycle";
/** 片区数据里的 schema 标记（读侧校验用；本件不写第二份口径表）。 */
export declare const LIFECYCLE_STATE_SCHEMA = "lifecycle/v1";
/**
 * **打开／关闭的台账**（片区 `lifecycle` 的整片数据）。
 *
 * - `open`：此刻是否处于「已打开」状态（关闭后为 `false`）；
 * - `openId`：已经发生过的**真实打开次数**（首个打开＝1；重复打开不加）；
 * - `sessionId`：最近一次真实打开时的会话标识（入口给；不给则 `null`）；
 * - `lastOpenAt`／`lastCloseAt`：最近一次真实打开／关闭的时刻（epoch 秒）；
 * - `lastSeenAt`：**最后在场**时刻——真实打开、以及每次用户发声（`touchSeen`）都刷新；
 *   T6 用它算离线时长（本件**不**算，免得两处各算一遍）；
 * - `handledKeys`：已处理过的幂等键（只追加，不删——台账不是缓存策略）。
 */
export interface LifecycleState {
    readonly schema: typeof LIFECYCLE_STATE_SCHEMA;
    readonly open: boolean;
    readonly openId: number;
    readonly sessionId: string | null;
    readonly lastOpenAt: number | null;
    readonly lastCloseAt: number | null;
    readonly lastSeenAt: number | null;
    readonly handledKeys: readonly string[];
}
/** 空台账：**没有历史**（不是业务默认值；第一次打开就落在这个位置上）。 */
export declare const EMPTY_LIFECYCLE_STATE: LifecycleState;
/** 一条要入队的生命周期信号（形状与 `main.ts:EnqueueRequest` 兼容：`id`＋`trigger`＋`payload`）。 */
export interface LifecycleSignalRequest {
    readonly id: LifecycleSignalId;
    readonly trigger: string;
    readonly payload: Readonly<Record<string, unknown>>;
}
/** 打开／关闭的判定结果：`signal === null` ⇒ **本次不入队**（重复，不重复补演／不重复保存）。 */
export interface LifecycleResult {
    readonly outcome: 'opened' | 'closed' | 'duplicate';
    readonly signal: LifecycleSignalRequest | null;
    /** 这份台账＝该写回片区的整片数据（模块用它当 `patch.data`）。 */
    readonly state: LifecycleState;
    /** 本次判定的幂等键（重复时与首次相同 —— 这就是「只算一次」的凭据）。 */
    readonly idempotencyKey: string;
    /**
     * **本次判定之前**台账里的「最后在场」原值（`null`＝没有历史）。
     * 这就是「上次在场」的交接面：`app.open` 的载荷不产出时（已打开态重启被判重复），
     * T6 仍能从这里拿到它算离线时长的起点，不必再读一次片区。
     */
    readonly prevLastSeenAt: number | null;
    /** 进门时台账是否已处于「已打开」（＝重启／重复点击；此时 `signal === null` 且片区**不被改写**）。 */
    readonly alreadyOpen: boolean;
    /** 人读的一句话（进日志／报告；不参与判定）。 */
    readonly note: string;
}
/** `onOpen` 的入参。 */
export interface OpenInput {
    /** 此刻（epoch 秒，由调用方读一次钟）。 */
    readonly now: number;
    /** 盘上（或内存里）的台账；没有历史 ⇒ `EMPTY_LIFECYCLE_STATE`。 */
    readonly state: LifecycleState;
    /**
     * 会话标识（可选，**团队构造**）：同一进程／同一页面里重复点「打开」＝**重复**（不重复补演）；
     * 进程重启后入口给一个**新的** `sessionId` ⇒ 认作新一次打开（否则「重启」会被当成「重复」而永不补演）。
     * 不给 ⇒ 只按 `state.open` 判（最保守：已开就是重复）。
     */
    readonly sessionId?: string;
    /** 留档用触发者（缺省 `app.open`）。 */
    readonly trigger?: string;
}
/** `onClose` 的入参。 */
export interface CloseInput {
    readonly now: number;
    readonly state: LifecycleState;
    readonly trigger?: string;
}
/** 打开幂等键：一次真实打开一个键（`openId` 由台账给，跨停机续）。 */
export declare function openIdempotencyKey(openId: number): string;
/** 关闭幂等键：同一次打开只关一次（`openId` 相同 ⇒ 键相同）。 */
export declare function closeIdempotencyKey(openId: number): string;
/** 把片区数据（或 `null`）读成台账；形状不符 ⇒ **抛**（不静默补 0、不吞坏数据）。 */
export declare function readLifecycleState(data: Readonly<Record<string, unknown>> | null): LifecycleState;
/** 台账 → 片区整片数据（写回用；字段与 {@link LifecycleState} 同体，不夹带派生物）。 */
export declare function toPartitionData(state: LifecycleState): Readonly<Record<string, unknown>>;
/** 幂等键是否已经处理过（台账里查；不查缓存、不查内存）。 */
export declare function hasHandled(state: LifecycleState, key: string): boolean;
/**
 * **一次「打开」的判定**（纯函数：不读盘、不取钟、不发信号）。
 *
 * 判据只有两条（都只看台账）：
 * 1. 台账是「已打开」且 `sessionId` 没换成新的 ⇒ 重复（**不重复补演**，且**不改写** `lastSeenAt`）；
 * 2. 幂等键 `app.open:<openId+1>` 已在台账里 ⇒ 重复（说明这次打开被处理过）；
 * 其余 ⇒ 真实打开：`openId + 1`、`open=true`、刷新三个时刻、键入台账、产出 `app.open` 信号
 * （载荷里的 `prevLastSeenAt`／`lastSeenAt` ＝**打开前**的原值，见文件头）。
 */
export declare function onOpen(input: OpenInput): LifecycleResult;
/**
 * **一次「关闭」的判定**（纯函数）。**只保存**：
 * - 真实关闭：写回 `open=false`、`lastCloseAt`／`lastSeenAt = now`，产出 `app.close`（载荷里 `saveOnly: true`）；
 * - 重复关闭（台账已是 `open=false`）：不发信号、不改 `openId`——但仍把 `lastSeenAt` 往前推（这就是「保存」本身）。
 * 本函数**不**补演、不调模型、不清缓存、不发第二条信号。
 */
export declare function onClose(input: CloseInput): LifecycleResult;
/**
 * **在场打点**：用户说了一句（或页面聚焦）时刷新 `lastSeenAt`。
 * 不改 `openId`／`open`，**不发信号**（在场不是生命周期动作）。
 */
export declare function touchSeen(state: LifecycleState, now: number): LifecycleState;
/** 从信号的 `payload.event`／`trace.trigger` 认「这是哪个外部事件」（认不出 ⇒ `null`，不猜）。 */
export declare function eventOf(signal: Signal): string | null;
/**
 * **模块本体**（交给 T8 注册）。
 *
 * - `id`＝`lifecycle`（＝它的片区名）；
 * - 监听 `turn.open`／`turn.close` —— 这是**现在**入口能发的两条信号（`app.open`／`app.close` 折过来，
 *   见 `adapters/ui-api.ts:EVENT_SIGNALS`）；等清单收录 `app.open`／`app.close` 后，`on[]` 应加上这两条
 *   （那时 `signal.id` 直接就是生命周期，`eventOf` 仍能取到 `trigger`）；
 * - `handle` 只产 `patch`（写自己片区），**永不产 `emits`**：
 *   关闭不许再排活；打开要排「补演」应由 T8 在分派表之外按 `app.open.payload` 决定（本件不越界定 T6 的触发）。
 */
export declare function createLifecycleModule(): RegisteredModule;
/**
 * **给 T8 的接线单**（本件不碰 `core/main.ts`，只把「要在分派表里注册什么」写清楚）。
 */
export declare const LIFECYCLE_WIRING: {
    /** 要注册的模块工厂。 */
    readonly module: "createLifecycleModule";
    /** 模块 id（＝缓存片区名）。 */
    readonly moduleId: "lifecycle";
    /** 现在就能注册进分派表的监听（`SIGNAL_IDS` 现有元素）。 */
    readonly listenNow: readonly ["turn.open", "turn.close"];
    /** 待清单收录后应追加的监听（`core/events.ts` 不归本单）。 */
    readonly listenAfterRegister: readonly ["app.open", "app.close"];
    /** 入口要折的名（`adapters/ui-api.ts:EVENT_SIGNALS` 已如此）：`app.open→turn.open`、`app.close→turn.close`。 */
    readonly entryFold: {
        readonly 'app.open': "turn.open";
        readonly 'app.close': "turn.close";
    };
    /**
     * 补演／复苏由谁触发：T6 读 `app.open.payload.prevLastSeenAt`（＝`payload.lastSeenAt`，**打开前的原值**）
     * 与 `payload.lastCloseAt` 自己判，**本件不 emits**。
     */
    readonly catchUpOwner: "T6 core/hibernate.ts（本件不 emits）";
    /**
     * **已打开态重启的交接（时序写死，别靠猜）**：
     * 进程崩掉没走 `onClose` 时，台账仍是 `open=true`；此时再 `onOpen` 被判 `duplicate`、**不发 `app.open`**，
     * 但也**不改写**片区 `lastSeenAt`。T6 必须在 pump **之前**做这两件事之一，否则五天回溯没有输入：
     * 1. 直接读片区 `lifecycle.lastSeenAt`（本件保证它是上次在场的原值，不会被重复打开覆盖）；
     * 2. 或吃本模块 API 的返回值：`onOpen(...).prevLastSeenAt`。
     */
    readonly restartHandoff: {
        readonly appliesWhen: "state.open === true 且 sessionId 未换新（判 duplicate）";
        readonly lastSeenAtSource: "cache:lifecycle.lastSeenAt（原值，不被重复打开改写）｜或 onOpen().prevLastSeenAt";
        readonly readBefore: "pump（T6 在 pump 前读；本件不产出 app.open，不会替它排补演）";
    };
    /**
     * **降级路（入口折成 `turn.open`）的时序**：本件在**同一个 turn** 里就把片区 `lastSeenAt` 改写成 `now`，
     * `app.open` 载荷不会自己冒出来。所以 T8 必须二选一：
     * 1. pump 之前先读片区 `lifecycle.lastSeenAt`（或先调 `onOpen()` 拿 `signal.payload`），把它当 `app.open` 排给 T6；
     * 2. 或等 `core/events.ts` 收录 `app.open`／`app.close` 后，由入口直接入队该 id（本件 `handle` 已按下表接）。
     */
    readonly foldedEntry: {
        readonly signalId: "turn.open（trigger=app.open）";
        readonly payloadOwner: "lifecycle.onOpen().signal.payload（prevLastSeenAt／openedAt）";
        readonly timing: "读片区必须在 pump 之前；pump 之后 lastSeenAt 已是 now";
    };
};
