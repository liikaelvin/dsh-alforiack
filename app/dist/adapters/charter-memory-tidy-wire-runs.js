/**
 * adapters/charter-memory-tidy-wire-runs.ts —— 四条直跑入口（整理挂桩／期待／信念／维护）与 runId 生成
 *
 * 每条链一个 `run*Charter`：造 wire → 注册该链章程 → `scheduler.start` → 把产出封套的 body 读回来。
 * 步骤顺序、失败处理全部来自章程（本件不判断、不选路）。
 */
import { NODE_IO } from '../core/charter/index.js';
import { MEMORY_MAINTAIN_CHARTER_ID, memoryMaintainFilesOf } from '../core/charter/memory-maintain.js';
import { MEMORY_BELIEF_CHARTER_ID, memoryBeliefFilesOf } from '../core/charter/memory-belief.js';
import { MEMORY_EXPECTATION_CHARTER_ID, memoryExpectationFilesOf } from '../core/charter/memory-expectation.js';
import { MEMORY_TIDY_CHARTER_ID, memoryTidyFilesOf } from '../core/charter/memory-tidy.js';
import { CHARTER_RUNS_DIR } from './charter-wire.js';
import { bodyOf, fail } from './charter-memory-tidy-wire-shared.js';
import { MEMORY_MAINTAIN_CHAIN_FILE, MEMORY_MAINTAIN_PARAMS_FILE, MEMORY_MAINTAIN_TOPIC_STORE_FILE, MEMORY_TIDY_BELIEF_READINGS_FILE, MEMORY_TIDY_BELIEF_STORE_FILE, MEMORY_TIDY_CHAIN_FILE, MEMORY_TIDY_INDEX_FILE, MEMORY_TIDY_PARAMS_FILE, MEMORY_TIDY_TOPIC_STORE_FILE, } from './charter-memory-tidy-wire-shared.js';
import { createMemoryBeliefWire, registerMemoryBeliefCharter } from './charter-memory-tidy-wire-belief.js';
import { createMemoryExpectationWire, registerMemoryExpectationCharter } from './charter-memory-tidy-wire-expectation.js';
import { createMemoryMaintainWire, registerMemoryMaintainCharter } from './charter-memory-tidy-wire-maintain.js';
import { createMemoryTidyWire, registerMemoryTidyCharter } from './charter-memory-tidy-wire-tidy.js';
let runSeq = 0;
/** 造一个能当台账目录名的 run id（不用随机：同一进程内单调，便于读数对齐）。 */
export function memoryTidyRunIdOf(atEpochSeconds) {
    runSeq += 1;
    return `td-${String(atEpochSeconds)}-${String(runSeq)}`;
}
/** 造一个「一轮三条链」的 roundId（三条 run 各带自己的后缀，互不覆盖台账）。 */
export function memoryTidyRoundIdOf(atEpochSeconds) {
    runSeq += 1;
    return `tr-${String(atEpochSeconds)}-${String(runSeq)}`;
}
/** 一轮三条链各自的 runId（写死后缀；runtime 与直跑路径用同一份口径）。 */
export function memoryTidyChainRunIdsOf(roundId) {
    if (typeof roundId !== 'string' || roundId.trim() === '')
        fail(`roundId 须为非空字符串（拿到 ${JSON.stringify(roundId)}）`);
    return Object.freeze({ peg: `${roundId}-peg`, expectation: `${roundId}-exp`, belief: `${roundId}-bel` });
}
/** 造一个能当台账目录名的 run id。 */
export function memoryMaintainRunIdOf(nowEpochSeconds) {
    runSeq += 1;
    return `mt-${String(nowEpochSeconds)}-${String(runSeq)}`;
}
const ioOf = (input) => input.io ?? NODE_IO;
const bodyOrNullOf = (file, io) => {
    try {
        return bodyOf(file, io);
    }
    catch {
        return null;
    }
};
/**
 * **跑一轮「整理挂桩」**（两步：`tidy.plan` → `peg.index`；legacy 路径一个字都不碰本函数）。
 * 步骤顺序、失败处理全部来自章程（`core/charter/memory-tidy.ts`），本函数不判断、不选路。
 */
export async function runMemoryTidyCharter(input) {
    const runsDir = input.runsDir ?? CHARTER_RUNS_DIR;
    const runId = input.runId ?? memoryTidyRunIdOf(input.atEpochSeconds);
    const wire = createMemoryTidyWire({
        runsDir,
        ...(input.io === undefined ? {} : { io: input.io }),
        ...(input.now === undefined ? {} : { now: input.now }),
        ...(input.log === undefined ? {} : { log: input.log }),
    });
    const charterInput = {
        runId,
        runsDir,
        seg: input.seg,
        atEpochSeconds: input.atEpochSeconds,
        pegs: input.pegs,
        topicStoreFile: input.topicStoreFile ?? MEMORY_TIDY_TOPIC_STORE_FILE,
        indexFile: input.indexFile ?? MEMORY_TIDY_INDEX_FILE,
    };
    const files = memoryTidyFilesOf(charterInput);
    registerMemoryTidyCharter(wire, charterInput);
    const outcome = await wire.scheduler.start(runId, MEMORY_TIDY_CHARTER_ID, {
        seg: input.seg,
        atEpochSeconds: input.atEpochSeconds,
    });
    const io = ioOf(input);
    return Object.freeze({
        runId,
        outcome,
        files,
        seg: input.seg,
        atEpochSeconds: input.atEpochSeconds,
        plan: bodyOrNullOf(files.planOutput, io),
        peg: bodyOrNullOf(files.pegOutput, io),
    });
}
/** **跑一轮「期待独立链」**（一步：`expectation.continue`；不读桩）。 */
export async function runMemoryExpectationCharter(input) {
    const runsDir = input.runsDir ?? CHARTER_RUNS_DIR;
    const runId = input.runId ?? memoryTidyRunIdOf(input.atEpochSeconds);
    const wire = createMemoryExpectationWire({
        runsDir,
        llm: input.llm,
        ...(input.io === undefined ? {} : { io: input.io }),
        ...(input.now === undefined ? {} : { now: input.now }),
        ...(input.log === undefined ? {} : { log: input.log }),
    });
    const charterInput = {
        runId,
        runsDir,
        seg: input.seg,
        atEpochSeconds: input.atEpochSeconds,
        deadlineEpochSeconds: input.deadlineEpochSeconds,
        topicStoreFile: input.topicStoreFile ?? MEMORY_TIDY_TOPIC_STORE_FILE,
        chainFile: input.chainFile ?? MEMORY_TIDY_CHAIN_FILE,
        paramsFile: input.paramsFile ?? MEMORY_TIDY_PARAMS_FILE,
    };
    const files = memoryExpectationFilesOf(charterInput);
    registerMemoryExpectationCharter(wire, charterInput);
    const outcome = await wire.scheduler.start(runId, MEMORY_EXPECTATION_CHARTER_ID, {
        seg: input.seg,
        atEpochSeconds: input.atEpochSeconds,
    });
    return Object.freeze({
        runId,
        outcome,
        files,
        seg: input.seg,
        atEpochSeconds: input.atEpochSeconds,
        body: bodyOrNullOf(files.continueOutput, ioOf(input)),
    });
}
/** **跑一轮「信念汇总」**（两步：`belief.round` → `chain.settle`）。 */
export async function runMemoryBeliefCharter(input) {
    const runsDir = input.runsDir ?? CHARTER_RUNS_DIR;
    const runId = input.runId ?? memoryTidyRunIdOf(input.atEpochSeconds);
    const wire = createMemoryBeliefWire({
        runsDir,
        llm: input.llm,
        ...(input.io === undefined ? {} : { io: input.io }),
        ...(input.now === undefined ? {} : { now: input.now }),
        ...(input.log === undefined ? {} : { log: input.log }),
    });
    const charterInput = {
        runId,
        runsDir,
        atEpochSeconds: input.atEpochSeconds,
        deadlineEpochSeconds: input.deadlineEpochSeconds,
        indexFile: input.indexFile ?? MEMORY_TIDY_INDEX_FILE,
        topicStoreFile: input.topicStoreFile ?? MEMORY_TIDY_TOPIC_STORE_FILE,
        chainFile: input.chainFile ?? MEMORY_TIDY_CHAIN_FILE,
        beliefStoreFile: input.beliefStoreFile ?? MEMORY_TIDY_BELIEF_STORE_FILE,
        paramsFile: input.paramsFile ?? MEMORY_TIDY_PARAMS_FILE,
        readingsFile: input.readingsFile ?? MEMORY_TIDY_BELIEF_READINGS_FILE,
    };
    const files = memoryBeliefFilesOf(charterInput);
    registerMemoryBeliefCharter(wire, charterInput);
    const outcome = await wire.scheduler.start(runId, MEMORY_BELIEF_CHARTER_ID, {
        atEpochSeconds: input.atEpochSeconds,
    });
    const io = ioOf(input);
    return Object.freeze({
        runId,
        outcome,
        files,
        atEpochSeconds: input.atEpochSeconds,
        round: bodyOrNullOf(files.roundOutput, io),
        settle: bodyOrNullOf(files.settleOutput, io),
    });
}
/**
 * **直跑一轮三条链**（没有常驻 runtime 时用；顺序＝挂桩 → 期待 → 信念，与 runtime 的依赖口径一致）：
 * - 挂桩（`charter.daypart-tidy`）与期待（`charter.memory-expectation`）**各自一本章程、各自一次 run**，
 *   它们互不读对方的产物（期待连索引都不读）；
 * - 信念（`charter.memory-belief`）**在两条都到终态之后**才跑：它继承挂桩／索引与期待链的无损事实，
 *   细节回源块原文／tokens／索引读数。
 */
export async function runMemoryTidyThreeChains(input) {
    const roundId = input.roundId ?? memoryTidyRoundIdOf(input.atEpochSeconds);
    const runIds = memoryTidyChainRunIdsOf(roundId);
    const peg = await runMemoryTidyCharter({ ...input, runId: runIds.peg });
    const expectation = await runMemoryExpectationCharter({ ...input, runId: runIds.expectation });
    const belief = await runMemoryBeliefCharter({ ...input, runId: runIds.belief });
    return Object.freeze({
        roundId,
        seg: input.seg,
        atEpochSeconds: input.atEpochSeconds,
        runIds,
        peg,
        expectation,
        belief,
    });
}
/**
 * **跑一轮 `charter.memory-maintain`**（两步顺序、失败处理全部来自章程）。
 */
export async function runMemoryMaintainCharter(input) {
    const runsDir = input.runsDir ?? CHARTER_RUNS_DIR;
    const runId = input.runId ?? memoryMaintainRunIdOf(input.nowEpochSeconds);
    const wire = createMemoryMaintainWire({
        runsDir,
        ...(input.io === undefined ? {} : { io: input.io }),
        ...(input.now === undefined ? {} : { now: input.now }),
        ...(input.log === undefined ? {} : { log: input.log }),
    });
    const charterInput = {
        runId,
        runsDir,
        nowEpochSeconds: input.nowEpochSeconds,
        topicStoreFile: input.topicStoreFile ?? MEMORY_MAINTAIN_TOPIC_STORE_FILE,
        chainFile: input.chainFile ?? MEMORY_MAINTAIN_CHAIN_FILE,
        paramsFile: input.paramsFile ?? MEMORY_MAINTAIN_PARAMS_FILE,
    };
    const files = memoryMaintainFilesOf(charterInput);
    registerMemoryMaintainCharter(wire, charterInput);
    const outcome = await wire.scheduler.start(runId, MEMORY_MAINTAIN_CHARTER_ID, { nowEpochSeconds: input.nowEpochSeconds });
    const io = ioOf(input);
    return Object.freeze({
        runId,
        outcome,
        files,
        nowEpochSeconds: input.nowEpochSeconds,
        merge: bodyOrNullOf(files.mergeOutput, io),
        expire: bodyOrNullOf(files.expireOutput, io),
    });
}
//# sourceMappingURL=charter-memory-tidy-wire-runs.js.map