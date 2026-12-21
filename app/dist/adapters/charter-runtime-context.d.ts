/**
 * adapters/charter-runtime-context.ts —— 常驻 runtime 的内部状态（能力表、队列、台账读数、依赖账）与初始装配
 *
 * 只建一次：wire ＋ 常驻能力表（B1 写链 3 ＋ 三条链 5 ＋ maintain 2）＋ 内存队列与计数。
 * 起停／入队／续跑／记账都在各自的件里，拿这个状态对象干活（本件不做任何判定）。
 */
import type { CharterIo } from '../core/charter/index.js';
import type { CharterWire } from './charter-wire.js';
import type { CharterRoundBlockReading, CharterRuntimeBeliefJob, CharterRuntimeJob, CharterRuntimeOptions, CharterRuntimeOutcome } from './charter-runtime-jobs.js';
/** 一轮三条链的依赖账（内存里那张表；续跑时从三份台账现读重建）。 */
export interface RuntimeRound {
    readonly runIds: {
        readonly peg: string;
        readonly expectation: string;
        readonly belief: string;
    };
    readonly beliefJob: CharterRuntimeBeliefJob;
    readonly remaining: Set<'memory-tidy' | 'memory-expectation'>;
    beliefEnqueued: boolean;
}
/** 一份常驻 runtime 的全部可变状态（字段名与改前闭包里的变量一一对应）。 */
export interface RuntimeState {
    readonly runsDir: string;
    readonly io: CharterIo;
    readonly now: () => number;
    readonly log: (message: string) => void;
    readonly options: CharterRuntimeOptions;
    readonly base: CharterWire;
    readonly charters: readonly string[];
    readonly queue: CharterRuntimeJob[];
    readonly outcomes: CharterRuntimeOutcome[];
    running: boolean;
    pumping: boolean;
    inFlight: string | null;
    completed: number;
    failed: number;
    resumed: readonly string[];
    resumeSkipped: readonly string[];
    maintenanceTimer: {
        unref?: () => void;
    } | null;
    readonly idleWaiters: (() => void)[];
    readonly roundBlocks: Map<string, CharterRoundBlockReading>;
    readonly rounds: Map<string, RuntimeRound>;
    readonly roundIdOfRun: Map<string, string>;
}
/** 建一份 runtime 状态（不建目录、不读盘；第一次写台账时调度器自己落盘）。 */
export declare function createRuntimeState(options?: CharterRuntimeOptions): RuntimeState;
