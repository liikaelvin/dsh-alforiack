/**
 * adapters/charter-runtime-context.ts —— 常驻 runtime 的内部状态（能力表、队列、台账读数、依赖账）与初始装配
 *
 * 只建一次：wire ＋ 常驻能力表（B1 写链 3 ＋ 三条链 5 ＋ maintain 2）＋ 内存队列与计数。
 * 起停／入队／续跑／记账都在各自的件里，拿这个状态对象干活（本件不做任何判定）。
 */
import { NODE_IO } from '../core/charter/index.js';
import { CHARTER_RUNS_DIR, createCharterWire } from './charter-wire.js';
import { registerMemoryBeliefCapabilities, registerMemoryExpectationCapabilities, registerMemoryMaintainCapabilities, registerMemoryTidyCapabilities, } from './charter-memory-tidy-wire.js';
import { MEMORY_BELIEF_CHARTER_ID } from '../core/charter/memory-belief.js';
import { MEMORY_EXPECTATION_CHARTER_ID } from '../core/charter/memory-expectation.js';
import { MEMORY_MAINTAIN_CHARTER_ID } from '../core/charter/memory-maintain.js';
import { MEMORY_TIDY_CHARTER_ID } from '../core/charter/memory-tidy.js';
import { MEMORY_WRITE_CHARTER_ID } from '../core/charter/memory-write.js';
import { registerMemoryWriteCapabilities } from './charter-memory-write-wire.js';
/** 建一份 runtime 状态（不建目录、不读盘；第一次写台账时调度器自己落盘）。 */
export function createRuntimeState(options = {}) {
    const runsDir = options.runsDir ?? CHARTER_RUNS_DIR;
    const io = options.io ?? NODE_IO;
    const now = options.now ?? (() => Date.now());
    const log = options.log ?? (() => { });
    // ① 能力表常驻：B1 的 3 个 ＋ B5b 的三条链 5 个 ＋ maintain 2 个（注册一次；重名会抛，不静默覆盖）。
    const base = createCharterWire({
        runsDir,
        io,
        now,
        ...(options.sleep === undefined ? {} : { sleep: options.sleep }),
        log,
    });
    registerMemoryWriteCapabilities(base, {
        io,
        now,
        ...(options.tokensOf === undefined ? {} : { tokensOf: options.tokensOf }),
    });
    const llmHandlers = {
        io,
        now,
        ...(options.llm === undefined ? {} : { llm: options.llm }),
    };
    registerMemoryTidyCapabilities(base, llmHandlers);
    registerMemoryExpectationCapabilities(base, llmHandlers);
    registerMemoryBeliefCapabilities(base, llmHandlers);
    registerMemoryMaintainCapabilities(base, { io, now });
    const charters = Object.freeze([
        MEMORY_WRITE_CHARTER_ID,
        MEMORY_TIDY_CHARTER_ID,
        MEMORY_EXPECTATION_CHARTER_ID,
        MEMORY_BELIEF_CHARTER_ID,
        MEMORY_MAINTAIN_CHARTER_ID,
    ]);
    return {
        runsDir,
        io,
        now,
        log,
        options,
        base,
        charters,
        queue: [],
        outcomes: [],
        running: false,
        pumping: false,
        inFlight: null,
        completed: 0,
        failed: 0,
        resumed: Object.freeze([]),
        resumeSkipped: Object.freeze([]),
        maintenanceTimer: null,
        idleWaiters: [],
        roundBlocks: new Map(),
        rounds: new Map(),
        roundIdOfRun: new Map(),
    };
}
//# sourceMappingURL=charter-runtime-context.js.map