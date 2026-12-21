/**
 * adapters/ui-api-wired-bridge-settlement.ts —— 建桥时的「到期结算」装配：
 * 注入表与来源读数、落盘口后接（`main.io.writeText`）、`jobs.beat`／`jobs.timer` 的驱动入参、
 * 五个 runner 与 `jobRunners`。
 *
 * 从 `ui-api-wired.ts` 的 `createSignalBridge` 内联段按职责拆出；判据、顺序与错误文案逐字未改。
 */
import { loadLifecycleParams } from '../core/hibernate.js';
import { loadDayCut } from '../core/diary/trigger.js';
import { settleDayBoundaryFile } from '../core/subconscious/erode-settle.js';
import { mergeInterruptedScenes } from '../core/subconscious/merge.js';
import { settleSleepFile } from '../core/subconscious/sleep-settle-file.js';
import { loadSleepParams } from '../core/subconscious/sleep-params.js';
import { type DueSettlement, type SettlementIo } from '../core/modules/due-settlement.js';
import type { HeartbeatBeatPorts } from '../core/modules/heartbeat-beat.js';
import type { JobRunner, JobRunnerKey, WiredMain } from '../core/main.js';
import { type SettlementInjectionReadout } from './ui-api-wired-constants.js';
import type { SignalBridgeConfig } from './ui-api-wired-bridge-types.js';
/** 九格注入表的形状（`settlementInjectionOf` 的产出；`createDueSettlement` 直接展开它）。 */
export interface SettlementInjectionTable {
    readonly root: string;
    readonly cacheRoot: string;
    readonly dayCut: ReturnType<typeof loadDayCut>;
    readonly lifecycleParams: ReturnType<typeof loadLifecycleParams>;
    readonly memoryFile: string;
    readonly subconsciousFile: string;
    readonly mergeInterruptedScenes: typeof mergeInterruptedScenes;
    readonly settleDayBoundaryFile: typeof settleDayBoundaryFile;
    readonly settleSleepFile: typeof settleSleepFile;
    readonly sleepParams: ReturnType<typeof loadSleepParams>;
    readonly diaryDir: string;
}
/**
 * 〔H35·F2〕九格**先装成一张表、断言齐了再交出去**（顺序与原文一致）：
 * - 装：`root`／`cacheRoot`／`memoryFile`／`subconsciousFile`／`diaryDir` 是**装配侧的产品落点**
 *   （模块侧已无缺省，缺即抛）；`dayCut`／`lifecycleParams` 是**数据件读后注入**；两个实现体交引用。
 * - 断言：`assertSettlementInjections` 缺任一格 ⇒ **建桥这一句之前就抛**并点名（可判据、可负控制）。
 */
export declare function settlementInjectionOf(config: SignalBridgeConfig, cacheRoot: string): {
    readonly table: SettlementInjectionTable;
    readonly wiring: readonly SettlementInjectionReadout[];
};
/** 结算与心跳两格的「后接」写口引用：main 建好之前来写 ⇒ 抛并点名（不兜底直写）。 */
export interface BridgeIoRefs {
    readonly settlementIo: SettlementIo;
    readonly heartbeatWriteText: (file: string, text: string) => {
        readonly chars: number;
    };
    /** main 建好立刻接上（settlement 与 heartbeat 两格同一时刻，顺序与原文一致）。 */
    connect(io: WiredMain['io']): void;
}
/**
 * 〔H36·T2〕**结算的落盘口**：与潜意识层（`installSubconsciousIo`）同一条铁律——模块层不碰 `node:fs` 写口，
 * 真写由 `main.io.writeText` 收口。`createDueSettlement` 必须先建（main 的 `settlement.run` 由它给），
 * 故这里用一格「后接」引用；main 建好立刻接上，没接上就来写 ⇒ 抛并点名（不兜底、不排队等 drain）。
 */
export declare function bridgeIoOf(): BridgeIoRefs;
/**
 * 〔H42·V4〕**心跳档一拍的端口**（`config.heartbeat` 给了才装）。
 * 逐格来源：`settle`＝`entry-pipeline.settleAtEntry`（`core/refresh.ts:settle` ＋ `shouldInitiate`）、
 * `open`＝`heartbeat-tick.openOnCross`（唯一调模型处）、`queue`／`deliver`／`withState`／`clear`＝
 * `entry-pipeline.ts` 同名函数（甲案：不丢不并不改时间、交付后清空）、`writeText`＝本层的后接转交器。
 * 人设每次开口时现取（`persona()`），缺 ⇒ `''`（那一支如实不开口，不代人设）。
 */
export declare function heartbeatPortsOf(config: SignalBridgeConfig, beat: NonNullable<SignalBridgeConfig['heartbeat']>, writeText: (file: string, text: string) => {
    readonly chars: number;
}): HeartbeatBeatPorts;
/** 结算装配的产物：结算体、作业表、心跳端口与两格后接写口。 */
export interface SettlementAssembly {
    readonly run: DueSettlement;
    readonly jobRunners: Partial<Record<JobRunnerKey, JobRunner>>;
    readonly heartbeatPorts: HeartbeatBeatPorts | undefined;
    readonly io: BridgeIoRefs;
}
/** 造出结算装配；main 建好后由调用方 `io.connect(main.io)` 接上两格写口。 */
export declare function createSettlementAssemblyOf(config: SignalBridgeConfig, table: SettlementInjectionTable): SettlementAssembly;
