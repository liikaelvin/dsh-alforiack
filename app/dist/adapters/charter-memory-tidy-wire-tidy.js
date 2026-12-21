/**
 * adapters/charter-memory-tidy-wire-tidy.ts —— 整理挂桩链（`memory.tidy.plan` → `memory.peg.index`）的能力实现与接线
 *
 * 只做两件事：把块链＋桩表折成计划件，再把计划件里的桩写进索引 `pegs`。不产摘要、不判期待、不判信念。
 */
import { NODE_IO, charterOutputOf, writeCharterOutput } from '../core/charter/index.js';
import { MEMORY_TIDY_CAPABILITIES, MEMORY_TIDY_CHARTER_ID, memoryTidyCharterOf } from '../core/charter/memory-tidy.js';
import { blockOfSeg } from '../core/memory/blockchain.js';
import { pegIndexWritesOf, segmentLineFactsOf } from '../core/memory/daypart-close-tidy.js';
import { entryCountOf, indexEntryOf, withPegOf } from '../core/memory/index-store.js';
import { createCharterWire, registerCharterCapability } from './charter-wire.js';
import { readMemoryIndex, writeMemoryIndex } from './memory-index-file.js';
import { envelopeHolds, numberParam, optionalStringParam, planBodyOf, stringParam, } from './charter-memory-tidy-wire-shared.js';
import { readTopicStore } from './topic-store-file.js';
/** ① 整理计划：块链 ＋ 桩表 ⇒ 索引写单 ＋ 判段材料（只写自己的计划件，不碰共享文件）。 */
function tidyPlanOf(request, io, now) {
    const params = request.params;
    const outputFile = stringParam(params, 'outputFile');
    if (envelopeHolds(outputFile, request, io))
        return { status: 'ok', outputs: [...request.outputs] };
    const seg = stringParam(params, 'seg');
    const atEpochSeconds = numberParam(params, 'atEpochSeconds');
    const topicStoreFile = stringParam(params, 'topicStoreFile');
    const pegsRaw = params.pegs;
    if (!Array.isArray(pegsRaw))
        return { status: 'failed', outputs: [], errorCode: 'pegs-not-array', retryable: false };
    let block = null;
    try {
        block = blockOfSeg(readTopicStore(topicStoreFile).store.blocks ?? [], seg);
    }
    catch (error) {
        return { status: 'failed', outputs: [], errorCode: `topic-store-read-failed: ${error.message}`, retryable: true };
    }
    const entries = block === null ? [] : block.entries;
    let pegWrites;
    let facts;
    try {
        pegWrites = pegIndexWritesOf({ seg, pegs: pegsRaw, blockEntries: entries });
        facts = segmentLineFactsOf(entries);
    }
    catch (error) {
        // 桩表形状错：这是输入的问题，重试也不会好 ⇒ 不可重试（章程照样按 retry 记账，用尽即 blocked）。
        return { status: 'failed', outputs: [], errorCode: `plan-build-failed: ${error.message}`, retryable: false };
    }
    const body = {
        seg,
        atEpochSeconds,
        blockId: block === null ? null : block.id,
        blockHash: block === null ? null : block.hash,
        pegs: pegsRaw,
        pegWrites: pegWrites.writes,
        gaps: Object.freeze([
            ...(block === null ? [`本段（${seg}）在块链里没有块 ⇒ 挂桩无处可指（打包没落？）`] : []),
            ...pegWrites.gaps,
        ]),
        facts,
    };
    try {
        writeCharterOutput(outputFile, charterOutputOf(request.runId, request.stepId, now(), null, body), io);
    }
    catch {
        return { status: 'failed', outputs: [], errorCode: 'output-write-failed', retryable: true };
    }
    return { status: 'ok', outputs: [...request.outputs] };
}
/** ② 挂桩 ⇒ 只改索引的 `pegs`（块一字不动；不产摘要、不碰链、不碰信念）。 */
function pegIndexOf(request, io, now) {
    const params = request.params;
    const outputFile = stringParam(params, 'outputFile');
    if (envelopeHolds(outputFile, request, io))
        return { status: 'ok', outputs: [...request.outputs] };
    const indexFile = stringParam(params, 'indexFile');
    const planFile = stringParam(params, 'planFile');
    const prev = optionalStringParam(params, 'prev');
    let plan;
    try {
        plan = planBodyOf(planFile, io);
    }
    catch (error) {
        return { status: 'failed', outputs: [], errorCode: `plan-read-failed: ${error.message}`, retryable: true };
    }
    let index;
    try {
        index = readMemoryIndex(indexFile).index;
    }
    catch (error) {
        return { status: 'failed', outputs: [], errorCode: `index-read-failed: ${error.message}`, retryable: true };
    }
    for (const write of plan.pegWrites)
        index = withPegOf(index, write.ref, write.peg);
    let written = null;
    const indexWritten = plan.pegWrites.length > 0;
    if (indexWritten) {
        try {
            written = writeMemoryIndex(indexFile, index);
        }
        catch {
            return { status: 'failed', outputs: [], errorCode: 'index-write-failed', retryable: true };
        }
    }
    let readBackEquals = true;
    let entriesAfter = entryCountOf(index);
    try {
        const back = readMemoryIndex(indexFile);
        entriesAfter = entryCountOf(back.index);
        readBackEquals = plan.pegWrites.every((write) => indexEntryOf(back.index, write.ref).pegs.includes(write.peg));
    }
    catch {
        readBackEquals = false;
    }
    try {
        writeCharterOutput(outputFile, charterOutputOf(request.runId, request.stepId, now(), prev, {
            seg: plan.seg,
            writes: plan.pegWrites.length,
            indexWritten,
            entries: entriesAfter,
            readBackEquals,
            gaps: plan.gaps,
            written,
        }), io);
    }
    catch {
        return { status: 'failed', outputs: [], errorCode: 'output-write-failed', retryable: true };
    }
    return { status: 'ok', outputs: [...request.outputs] };
}
/**
 * **造两个「整理挂桩」能力实现**（不注册；注册交给 `registerMemoryTidyCapabilities`）。
 * 只有 `tidy.plan`（落计划件）与 `peg.index`（把指定条目挂到桩上）；
 * **不产摘要、不判期待、不判信念**（§11.1／§11.4 B5b）。
 */
export function createMemoryTidyHandlers(options = {}) {
    const io = options.io ?? NODE_IO;
    const now = options.now ?? (() => Date.now());
    return Object.freeze({
        [MEMORY_TIDY_CAPABILITIES.plan]: (request) => tidyPlanOf(request, io, now),
        [MEMORY_TIDY_CAPABILITIES.peg]: (request) => pegIndexOf(request, io, now),
    });
}
/** 往一套 wire 里注册两个「整理挂桩」能力（重名 ⇒ 抛：不静默覆盖）。 */
export function registerMemoryTidyCapabilities(wire, options = {}) {
    const handlers = createMemoryTidyHandlers(options);
    for (const capability of [MEMORY_TIDY_CAPABILITIES.plan, MEMORY_TIDY_CAPABILITIES.peg]) {
        registerCharterCapability(wire, capability, handlers[capability]);
    }
    return wire;
}
/** 组装一条链的 wire：空能力表 ＋ 调度器 → 注册该链的能力（章程按 run 注册）。 */
export function createMemoryTidyWire(options = {}) {
    const base = {
        ...(options.runsDir === undefined ? {} : { runsDir: options.runsDir }),
        ...(options.io === undefined ? {} : { io: options.io }),
        ...(options.now === undefined ? {} : { now: options.now }),
        ...(options.sleep === undefined ? {} : { sleep: options.sleep }),
        ...(options.log === undefined ? {} : { log: options.log }),
    };
    const handlers = {
        ...(options.io === undefined ? {} : { io: options.io }),
        ...(options.now === undefined ? {} : { now: options.now }),
        ...(options.llm === undefined ? {} : { llm: options.llm }),
    };
    return registerMemoryTidyCapabilities(createCharterWire(base), handlers);
}
/** 注册一本 `charter.daypart-tidy` 实例（同一 wire 只注册一次；换 run 就换一套 wire）。 */
export function registerMemoryTidyCharter(wire, input) {
    wire.scheduler.registerCharter(memoryTidyCharterOf(input), `${MEMORY_TIDY_CHARTER_ID}:${input.runId}`);
    return wire;
}
//# sourceMappingURL=charter-memory-tidy-wire-tidy.js.map