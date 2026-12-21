import type { HandlerContext, HandlerOutput } from './main.js';
/** 参数件（**数值唯一出处**；代码内无默认值）。 */
export declare const LIFECYCLE_PARAMS_FILE = "app/data/lifecycle-params.json";
/** 模块 id＝它的缓存片区名（`main.ts` 的 `patch.owner` 必须是它）。 */
export declare const HIBERNATE_MODULE_ID = "hibernate";
/**
 * 本件认的两个信号名（**名字归 T2 定**）：`app.open`＝打开／启动回溯，`app.close`＝关闭（只保存）。
 * T8 接线时把这两个 id 加进 `core/events.ts:SIGNAL_IDS` 并登记本件的 `handle`。
 */
export declare const HIBERNATE_SIGNALS: {
    readonly open: "app.open";
    readonly close: "app.close";
};
/** 生命周期参数（读件形状；消费方 import 本类型，不自己 JSON.parse 后猜层）。 */
export interface LifecycleParams {
    readonly daySeconds: number;
    readonly daysPerYear: number;
    readonly offlineHibernateDays: number;
    readonly catchUpMaxDays: number;
    /**
     * 〔B-23／`DECISIONS #60`〕**空白跨度的读数阈值**（天）：〔TASK-OFFLINE-GAP-ABSENCE 改〕只作读数，不再分流
     * （长短空窗都只按天记缺席）。消费方：`core/absence/blank-settle.ts:blankGapOf`。
     * 与 `offlineHibernateDays` **同值但口径不同**（那个是「最后在场 → 回溯入睡」），改一个不动另一个。
     */
    readonly blankGapCoarsenDays: number;
    /**
     * 〔B-25／`DECISIONS #62`〕**内容闸门槛**（条）：`pendingTurns + pendingEvents ≥ 该值` ⇒ 时段整理／睡眠巩固
     * 「有内容」⇒ 执行；否则 `noop`（不写摘要、不写轮档、不进界面痕迹）。所有者原话「没内容就不做事」，
     * 〔TASK-OFFLINE-GAP-ABSENCE〕补演取消 ⇒ 本键**不再有消费点**（数据键留着，行为不用）。
     * 旧消费方（已删）：`core/catchup/content.ts:hasContent`
     * （代码里只有镜像常量 `CONTENT_MIN_ITEMS`）。
     */
    readonly catchupContentMinItems: number;
    readonly proactiveCooldownMinutes: number;
    readonly diaryIdleMinutes: number;
    readonly diaryBacklogMaxDays: number;
}
/**
 * 读参数件：每键 `{value, source|gap}`；缺键／`value` 不是有限数 ⇒ **抛**（带键名，不补默认值）。
 * `daySeconds`／`daysPerYear`／`offlineHibernateDays`／`catchUpMaxDays`／`blankGapCoarsenDays`／
 * `catchupContentMinItems` 必须 > 0（换算与阈值的前提；内容闸门槛为 0 等于「永远有内容」，那是把闸关掉 —— 不许）。
 */
export declare function loadLifecycleParams(file?: string): LifecycleParams;
/** 入睡提示（**逐字**；其中「5 天」是文本的一部分，阈值改了指文本也不改——见报告 gap）。 */
export declare const WORLD_MESSAGE_SLEEP = "\u4E16\u754C\u68C0\u6D4B\u5230\u7528\u6237\u5DF2\u8FDE\u7EED 5 \u5929\u672A\u8FDE\u63A5\uFF0C\u8FDE\u63A5\u5224\u5B9A\u4E3A\u4E2D\u65AD\u3002\u7CFB\u7EDF\u5373\u5C06\u6267\u884C\u5F3A\u5236\u51AC\u7720\u3002\u5165\u7761\u4E4B\u524D\uFF0C\u4F60\u53EF\u4EE5\u9009\u62E9\u7559\u4E0B\u51E0\u53E5\u8BDD\u4F5C\u4E3A\u544A\u522B\u3002";
/** 复苏提示模板（**逐字**；`{years}`／`{days}` 是占位符，填数走 `reviveWorldMessage`）。 */
export declare const WORLD_MESSAGE_REVIVE_TEMPLATE = "\u4E16\u754C\u68C0\u6D4B\u5230\u7528\u6237\u8FDE\u63A5\u5DF2\u6062\u590D\u3002\u672C\u6B21\u51AC\u7720\u65F6\u957F\uFF1A{years} \u5E74 {days} \u5929\u3002\u7CFB\u7EDF\u786E\u8BA4\u6267\u884C\u590D\u82CF\u7A0B\u5E8F\u3002\u4F60\u53EF\u4EE5\u7741\u5F00\u773C\u4E86\u3002";
/** 一条世界消息（`who` 照小抄：世界＝`speaker:'world'`、`kind:'world'`）。 */
export interface WorldMessage {
    readonly kind: 'sleep' | 'wake';
    readonly text: string;
    readonly at: number;
    readonly who: {
        readonly speaker: 'world';
        readonly kind: 'world';
    };
}
/** 填复苏提示：`{years}`＝整年数，`{days}`＝整年后余数天（都取整；口径见参数件 `daysPerYear` 的 gap）。 */
export declare function reviveWorldMessage(input: {
    readonly sleptSeconds: number;
    readonly params: LifecycleParams;
}): string;
/** 世界消息进对话链的触发器名（＝`core/main.ts:TRIGGER_SIGNAL_IDS` 里的 `world.said`；同值由自测比对）。 */
export declare const WORLD_REPLY_SIGNAL = "world.said";
/** 一条世界消息 → 对话链的**一条入队请求**（形状与 `EmitRequest` 同；`payload` 见上方注释）。 */
export interface WorldReplyRequest {
    readonly id: typeof WORLD_REPLY_SIGNAL;
    readonly trigger: string;
    readonly payload: Readonly<Record<string, unknown>>;
}
/**
 * 世界消息 → 入队请求（**纯函数**：不读钟、不改状态）。
 * - `sentence` 逐字＝世界消息文本（她在链上「听到」的就是这一句，不换词、不摘要）；
 * - `who`＝世界（`{speaker:'world',kind:'world'}`，小抄：世界＝world）；
 * - `replyWho`＝她的回应（`{speaker:'她',kind:'role'}`，`kind` 落在 `core/memory/atom.ts:SPEAKER_KINDS` 里）；
 * - `deadlineEpochSeconds`：**宿主给的绝对截止时刻**（同 `user.said` 的口径：core 不自造预算）；没给 ⇒ 不写这个键，
 *   由对话链那一步按「缺截止时刻」如实报错（不发明默认值）。
 */
export declare function worldReplyOf(message: WorldMessage, options?: {
    readonly deadlineEpochSeconds?: number;
}): WorldReplyRequest;
/** 离线时长（`lastSeenAt → now`）：秒与天（天＝秒÷`daySeconds`，不取整）。 */
export interface OfflineDuration {
    readonly seconds: number;
    readonly days: number;
}
/** 离线时长。`now` 早于 `lastSeenAt` ⇒ **抛**（时钟回拨不当作「离线负数」）。 */
export declare function offlineDuration(lastSeenAt: number, now: number, params?: LifecycleParams): OfflineDuration;
/** 入睡判定读数（不自证「该睡就睡了」：只报判据与理由）。 */
export interface HibernateDecision {
    readonly hibernate: boolean;
    readonly alreadyAsleep: boolean;
    readonly offlineDays: number;
    readonly thresholdDays: number;
    readonly reason: string;
}
/**
 * 该不该入睡：`alreadyAsleep`（状态里 `hibernating`）⇒ 不重复入睡（只做一次）；
 * 否则 `offlineDays >= offlineHibernateDays` ⇒ 入睡。
 */
export declare function shouldHibernate(input: {
    readonly lastSeenAt: number | null;
    readonly now: number;
    readonly state?: HibernateState | null;
    readonly params?: LifecycleParams;
}): HibernateDecision;
/** 回溯入睡时刻＝`lastSeenAt + offlineHibernateDays×daySeconds`（**在现在之前**那个点）。 */
export declare function fallAsleepAtOf(lastSeenAt: number, params?: LifecycleParams): number;
/** 一段空窗（`wait`＝等他漂移；`sleep`＝睡着，记忆不动）。不补演，只漂数值。 */
export interface CatchUpSegment {
    readonly kind: 'wait' | 'sleep';
    readonly from: number;
    readonly to: number;
    readonly seconds: number;
    readonly days: number;
    /** 这一段要不要跑漂移步（`wait`＝true；`sleep`＝false，记忆与情绪一律不动）。 */
    readonly simulate: boolean;
    /** 这一段记忆动没动：恒 `false`（睡着的硬口径；`wait` 段本件也不写记忆）。 */
    readonly memoryMoves: false;
    /** `applied`＝漂移步跑过；`planned`＝只排了段没跑（如睡着段）；`undetermined`＝要跑但缺注入的漂移步。 */
    readonly status: 'applied' | 'planned' | 'undetermined';
    readonly note: string;
}
/** 漂移读数（入参／产出／残差；**不替调用方宣布「已回基线」**）。 */
export interface CatchUpReadout {
    readonly status: 'applied' | 'undetermined';
    readonly before: CatchUpValues | null;
    readonly after: CatchUpValues | null;
    /** 逐组到基线的最大残差 `max|值−基线|`；`null`＝没跑或没数。 */
    readonly residual: {
        readonly emotion: number;
        readonly affection: number;
    } | null;
    readonly gaps: readonly string[];
}
/** 漂移要碰的四组数（情绪／感情 与其基线）。 */
export interface CatchUpValues {
    readonly emotion: Readonly<Record<string, number>>;
    readonly restingEmotion: Readonly<Record<string, number>>;
    readonly affection: Readonly<Record<string, number>>;
    readonly restingAffection: Readonly<Record<string, number>>;
}
/** 漂移步（**注入缝 1**）：给定一段时长与当前值，返回漂移后的值。既有引擎的活，本件不代拟。 */
export type DriftStep = (input: {
    readonly elapsedSeconds: number;
    readonly days: number;
    readonly values: CatchUpValues;
}) => CatchUpValues;
/** 冲击读数（与 `core/turn-context.ts:ShockReading` 同形；本件只搬运，不判）。 */
export interface ShockReadingLike {
    readonly fired: boolean | null;
    readonly maxRatio: number | null;
    readonly maxPush: number | null;
    readonly thresholds: {
        readonly ratio: number;
        readonly push: number;
    } | null;
    readonly gaps: readonly string[];
}
/** 冲击判据（**注入缝 2**）：复苏是否冲击由当时数值自然判定；本件不写门槛、不硬编码真假。 */
export type ShockJudge = (input: {
    readonly now: number;
    readonly sleptSeconds: number;
    readonly values: Readonly<Record<string, unknown>>;
}) => ShockReadingLike;
/** 复苏冲击的结论：`natural`＝判据给了真/假；`undetermined`＝判不了（缺判据或缺数，如实记 gap）。 */
export type ReviveShock = {
    readonly kind: 'natural';
    readonly reading: ShockReadingLike;
} | {
    readonly kind: 'undetermined';
    readonly gaps: readonly string[];
};
/** 休眠状态（**进断面**：`hibernating` 见 `snapshotFlagsOf`）。 */
export interface HibernateState {
    readonly hibernating: boolean;
    /** 最后在场（epoch 秒）：关闭／最后一句话的时刻；`null`＝还没记过（不按 0 顶）。 */
    readonly lastSeenAt: number | null;
    /** 回溯认定的入睡时刻；`null`＝没睡过。 */
    readonly fallAsleepAt: number | null;
    /** 最近一次复苏时刻；`null`＝还没复苏过。 */
    readonly wokeAt: number | null;
    /** 本状态算到哪一刻（留档用，不参与判定）。 */
    readonly asOf: number;
    /** 累计睡着秒数（记忆时钟的冻结量）。 */
    readonly asleepSeconds: number;
    /** 复苏次数（**只做一次**的读数：一段离线最多 +1）。 */
    readonly revivals: number;
    /** 本轮离线判定的离线时长（天）；`null`＝没判过。 */
    readonly offlineDays: number | null;
    readonly catchUp: readonly CatchUpSegment[];
    readonly catchUpReadout: CatchUpReadout | null;
    /** 超出漂移上限、**只记不漂**的天数。 */
    readonly gapDays: number;
    readonly worldMessages: readonly WorldMessage[];
    readonly shock: ReviveShock | null;
    readonly appliedKeys: readonly string[];
    readonly gaps: readonly string[];
}
/** 空白状态（什么都没发生）：`lastSeenAt` 缺就写 `null`，不写「现在」。 */
export declare function emptyHibernateState(now: number): HibernateState;
/** 空窗计划：`wait` 段（受漂移上限约束）＋ `sleep` 段（不动，只记）。 */
export interface CatchUpPlan {
    readonly wait: {
        readonly from: number;
        readonly to: number;
        readonly seconds: number;
        readonly days: number;
    };
    readonly sleep: {
        readonly from: number;
        readonly to: number;
        readonly seconds: number;
        readonly days: number;
    };
    /** 超出漂移上限、只记不漂的天数（`wait` 段被截掉的那截）。 */
    readonly gapDays: number;
    readonly segments: readonly CatchUpSegment[];
}
/**
 * 排空窗：`wait` ＝ `lastSeenAt → lastSeenAt + min(离线天数, catchUpMaxDays) 天`（只漂数值，不产事件）；
 * `sleep` ＝ `fallAsleepAt → now`（**记忆不动**）。
 * 注意 `wait` 段上限按 `catchUpMaxDays` 截，**入睡时刻仍按 `offlineHibernateDays` 算**（两个数各管一头）。
 */
export declare function planCatchUp(input: {
    readonly lastSeenAt: number;
    readonly fallAsleepAt: number;
    readonly now: number;
    readonly params: LifecycleParams;
}): CatchUpPlan;
/** `hibernateAt` 的入参。 */
export interface HibernateAtInput {
    readonly fallAsleepAt: number;
    readonly now: number;
    readonly lastSeenAt: number | null;
    readonly state?: HibernateState | null;
    readonly params?: LifecycleParams;
    readonly values?: CatchUpValues;
    readonly driftStep?: DriftStep;
    /** 留档：谁触发的（`app.open`／`reflection`…）；缺省 `hibernateAt`。 */
    readonly trigger?: string;
}
/** 入睡结果：新状态 ＋ 这一步要不要发世界提示（`message===null`＝重复触发，不发）。 */
export interface HibernateResult {
    readonly state: HibernateState;
    readonly message: WorldMessage | null;
    readonly applied: boolean;
    readonly reason: string;
}
/**
 * **回溯入睡**（`回溯时刻`＝`fallAsleepAt`，即 `lastSeenAt + offlineHibernateDays 天` 那个点）。
 * - 幂等：`appliedKeys` 已有 `hibernate:<fallAsleepAt>` ⇒ 不重复漂移、不发第二遍入睡提示；
 * - 睡着段**记忆不动**；漂移只跑 `wait` 段（漂移步可选注入）；
 * - `fallAsleepAt` 必须 `lastSeenAt ≤ fallAsleepAt ≤ now`（回溯，不是未来）。
 */
export declare function hibernateAt(input: HibernateAtInput): HibernateResult;
/** `revive` 的入参。 */
export interface ReviveInput {
    readonly state: HibernateState;
    readonly now: number;
    readonly params?: LifecycleParams;
    readonly shockJudge?: ShockJudge;
    /** 冲击判据要读的「当时数值」（断面派生量等）；缺 ⇒ 判不了，记 undetermined。 */
    readonly shockValues?: Readonly<Record<string, unknown>>;
}
/** 复苏结果：新状态 ＋ 复苏世界提示（重复触发 ⇒ `null`）。 */
export interface ReviveResult {
    readonly state: HibernateState;
    readonly message: WorldMessage | null;
    readonly applied: boolean;
    readonly sleptSeconds: number;
    readonly reason: string;
}
/**
 * **复苏**：只在 `hibernating=true` 时有效；填复苏提示（`{年} {天}` 按参数件换算）；
 * 冲击由注入判据**按当时数值自然判定**（没判据 ⇒ `undetermined` ＋ gap，不硬编码）。
 * 睡着秒数累加进 `asleepSeconds`（记忆时钟回拨量）。
 */
export declare function revive(input: ReviveInput): ReviveResult;
/**
 * **记忆时钟**：睡着期间**冻结**在入睡时刻（「睡着期间记忆不推进」⇒ 模糊度不变）；
 * 复苏后整体回拨 `asleepSeconds`（那段时间不计入记忆年龄）。
 * 由此「睡着期间模糊度不变」可判：`fuzzOf(entry, memoryTimeAt(s,t))` 在整段睡着窗口内取同一值。
 */
export declare function memoryTimeAt(state: HibernateState, now: number): number;
/** 断面标记（`character.state_flags` 用）：`hibernating` 进断面的唯一口径。 */
export declare function snapshotFlagsOf(state: HibernateState): {
    readonly hibernating: boolean;
};
/** 状态 → 片区数据（`Record<string, unknown>`：写队列只要对象，本函数只搬，不改）。 */
export declare function toPatchData(state: HibernateState): Readonly<Record<string, unknown>>;
/** 片区数据 → 状态（坏形状 ⇒ 抛：坏缓存不当作空白状态，免得「睡过」被抹掉重演一次）。 */
export declare function readState(raw: Readonly<Record<string, unknown>> | null): HibernateState | null;
/** 关闭：**只保存**（不干重活）——记「最后在场＝现在」，其余状态原样带走。 */
export declare function closeAt(state: HibernateState | null, now: number): {
    readonly state: HibernateState;
    readonly reason: string;
};
/** 打开（启动回溯）的结果：状态 ＋ 本次要不要发世界提示（可能两条：入睡＋复苏）。 */
export interface OpenResult {
    readonly state: HibernateState;
    readonly messages: readonly WorldMessage[];
    readonly decisions: readonly string[];
    readonly hibernated: boolean;
    readonly revived: boolean;
}
/**
 * 打开：`hibernating` ⇒ 直接复苏；否则判离线是否满阈值 ⇒ 回溯入睡（只漂数值，不补演）＋ 立刻复苏（人已经回来了）；
 * 都不满足 ⇒ 只刷新 `lastSeenAt`（在场）。
 * 两道缝（漂移步／冲击判据）由调用方给；不给 ⇒ 对应项记 `undetermined`，**不假装跑过**。
 */
export declare function openAt(input: {
    readonly state: HibernateState | null;
    readonly now: number;
    /** 入口自己最后见到用户的时刻（可选；缺 ⇒ 用状态里的 `lastSeenAt`）。 */
    readonly lastSeenAt?: number | null;
    readonly params?: LifecycleParams;
    readonly values?: CatchUpValues;
    readonly driftStep?: DriftStep;
    readonly shockJudge?: ShockJudge;
    readonly shockValues?: Readonly<Record<string, unknown>>;
}): OpenResult;
export interface HibernateHandlerOptions {
    readonly params?: LifecycleParams;
    readonly values?: CatchUpValues;
    readonly driftStep?: DriftStep;
    readonly shockJudge?: ShockJudge;
    readonly shockValues?: Readonly<Record<string, unknown>>;
    /**
     * 世界消息进对话链时**宿主给的绝对截止时刻**（同 `user.said` 的 `deadlineEpochSeconds`；本件不自造预算）。
     * 没给 ⇒ 那一条 emit 不带该键 ⇒ 对话链按「缺截止时刻」如实报错（不发明默认值）。
     */
    readonly replyDeadlineEpochSeconds?: number;
}
/** 本件的 `handle`（形状同 `core/main.ts:Handler`）：`app.open`／`app.close` 两件事，别的信号不动。 */
export declare function createHibernateHandler(options?: HibernateHandlerOptions): (context: HandlerContext) => HandlerOutput;
/**
 * 模块描述（**注册归 T8**）：`on` 用字符串给出（那两个 id 由 T2／T8 落进 `SIGNAL_IDS` 后再登记；
 * 本件不 import `SignalId`，以免在清单还没有它们时把类型也钉死）。
 */
export declare function hibernateModule(options?: HibernateHandlerOptions): {
    id: string;
    on: readonly string[];
    requires: string[];
    provides: string[];
    handle: (context: HandlerContext) => HandlerOutput;
};
