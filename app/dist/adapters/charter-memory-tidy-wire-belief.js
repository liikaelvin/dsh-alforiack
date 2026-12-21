/**
 * adapters/charter-memory-tidy-wire-belief.ts —— 信念汇总链（`memory.belief.round` → `memory.chain.settle`）的能力实现与接线
 *
 * 信念只继承挂桩／期待链的**无损事实**，细节回源块链与索引；结账只碰 `closed && settledAt===null` 的链。
 */
import { NODE_IO, charterOutputOf, writeCharterOutput } from '../core/charter/index.js';
import { MEMORY_BELIEF_CAPABILITIES, MEMORY_BELIEF_CHARTER_ID, beliefInheritanceOf, memoryBeliefCharterOf } from '../core/charter/memory-belief.js';
import { loadBeliefParams, readBeliefStore, refsByPegOf, runBeliefRound } from './belief-wire.js';
import { readFileSync } from 'node:fs';
import { buildFaceTable } from '../core/memory/creed-face.js';
import { loadTidyPegTable } from '../core/memory/topic-agent.js';
import { electBeliefFaces } from '../core/memory/belief-face.js';
import { changedBeliefIdsOf, runBeliefGrowth } from './belief-growth.js';
import { writeBeliefStore } from './belief-wire.js';
import { createCharterWire, registerCharterCapability } from './charter-wire.js';
import { bodyOf, envelopeHolds, fail, isPlainObject, numberParam, optionalStringParam, stringParam, stringsOf, } from './charter-memory-tidy-wire-shared.js';
import { readExpectationChainStore, settleClosedChains, writeExpectationChainStore } from './expectation-chain-wire.js';
import { readMemoryIndex } from './memory-index-file.js';
import { readTopicStore } from './topic-store-file.js';
function beliefReadsOf(paramsFile, indexFile, topicStoreFile, chainFile) {
    const beliefParams = loadBeliefParams(paramsFile);
    const index = readMemoryIndex(indexFile).index;
    const blocks = readTopicStore(topicStoreFile).store.blocks ?? [];
    const chains = readExpectationChainStore(beliefParams, chainFile).chains;
    return { beliefParams, index, blocks, chains };
}
/**
 * ① 信念门 ＋ 汇总：继承挂桩／期待链的无损事实，细节回源块链与索引（`belief-wire.ts` 那一份）。
 *
 * 没注入 llm 端口时，检查落在读盘之后、调模型之前的同一个 `try` 里（与改前一致）：
 * 回 `belief-round-failed:` 而不是拒收。
 */
/** 读一次信念库的「变动前」快照（拿不到 ⇒ 空库；不让选举／成长因为读失败而抛）。 */
function beliefSnapshotOf(file) {
    try {
        return readBeliefStore(file);
    }
    catch {
        return Object.freeze({ kind: 'belief-store', version: 'belief-store/v1', beliefs: Object.freeze([]), memos: Object.freeze([]) });
    }
}
/**
 * 〔D5.4／D5.5 ＋ 成长〕信念维护之后的两步：
 * 1. **面内选举**：同面够格者按三条依据取一，原核让位转 `superseded`（沿革留痕），其余转 `candidate`；
 * 2. **成长**：对本轮有变动的信念逐条调一次模型拿轴微调，走初始化链路重算基线，只写 `initParams`
 *    （档案隔离闸在 `runBeliefGrowth` 里）。
 *
 * 两步都**不许把章程判死**：出错只记读数（`election.error`／`growth.errors`），信念库照常可读。
 */
async function revalidateBeliefsOf(input) {
    const before = input.storeBefore;
    let election = null;
    let growth = null;
    try {
        const store = readBeliefStore(input.beliefStoreFile);
        const table = loadTidyPegTable();
        const faceTable = buildFaceTable(table.faces);
        const result = electBeliefFaces({
            beliefs: store.beliefs,
            store,
            faceOfPeg: (peg) => {
                try {
                    return faceTable.faceOfPeg.get(peg) ?? '';
                }
                catch {
                    return '';
                }
            },
            faceIds: table.faces.map((face) => face.id),
            params: promoteParamsOf(),
            now: input.atEpochSeconds,
        });
        if (result.changed)
            writeBeliefStore(input.beliefStoreFile, result.store, input.atEpochSeconds);
        election = {
            changed: result.changed,
            faces: result.faces.map((face) => ({ face: face.face, winners: face.winners, candidates: face.candidates, why: face.why })),
            successions: result.successions,
            superseded: result.superseded,
        };
    }
    catch (error) {
        election = { error: error instanceof Error ? error.message : String(error) };
    }
    try {
        const changed = changedBeliefIdsOf(before, readBeliefStore(input.beliefStoreFile));
        growth = await runBeliefGrowth({
            llm: input.llm,
            at: input.atEpochSeconds,
            deadline: input.deadline,
            store: readBeliefStore(input.beliefStoreFile),
            changedIds: changed,
            storeFile: input.beliefStoreFile,
            ...(input.snapshotFile === undefined ? {} : { snapshotFile: input.snapshotFile }),
            ...(input.archiveLayoutFile === undefined ? {} : { archiveLayoutFile: input.archiveLayoutFile }),
        });
    }
    catch (error) {
        growth = { written: 'error', errors: [error instanceof Error ? error.message : String(error)] };
    }
    return { election, growth };
}
/** 选举门槛（`app/data/creed.json:params.promote` 的原值；缺项抛，不补默认）。 */
function promoteParamsOf() {
    const raw = JSON.parse(readFileSync('app/data/creed.json', 'utf8'));
    const promote = raw.params?.promote ?? {};
    const valueOf = (key) => {
        const value = promote[key]?.value;
        if (typeof value !== 'number' || !Number.isFinite(value))
            throw new Error(`app/data/creed.json:params.promote.${key} 缺值或类型不对：${JSON.stringify(value)}`);
        return value;
    };
    return Object.freeze({
        supportsLead: valueOf('supportsLead'),
        countersMax: valueOf('countersMax'),
        holdDays: valueOf('holdDays'),
        daySeconds: valueOf('daySeconds'),
        coresPerFace: valueOf('coresPerFace'),
    });
}
/** 信念库里现在有几条（读失败 ⇒ `null`，不假装 0）。 */
function beliefCountOf(file) {
    try {
        return readBeliefStore(file).beliefs.length;
    }
    catch {
        return null;
    }
}
async function beliefRoundOf(request, io, now, llm) {
    const params = request.params;
    const outputFile = stringParam(params, 'outputFile');
    if (envelopeHolds(outputFile, request, io))
        return { status: 'ok', outputs: [...request.outputs] };
    const atEpochSeconds = numberParam(params, 'atEpochSeconds');
    const indexFile = stringParam(params, 'indexFile');
    const topicStoreFile = stringParam(params, 'topicStoreFile');
    const chainFile = stringParam(params, 'chainFile');
    const beliefStoreFile = stringParam(params, 'beliefStoreFile');
    const paramsFile = stringParam(params, 'paramsFile');
    const readingsFile = stringParam(params, 'readingsFile');
    const deadline = Object.freeze({
        __kind: 'timestamp',
        epochSeconds: numberParam(params, 'deadlineEpochSeconds'),
    });
    let reads;
    try {
        reads = beliefReadsOf(paramsFile, indexFile, topicStoreFile, chainFile);
    }
    catch (error) {
        return { status: 'failed', outputs: [], errorCode: `belief-read-failed: ${error.message}`, retryable: true };
    }
    const { beliefParams, index, blocks, chains } = reads;
    let inheritance;
    try {
        inheritance = beliefInheritanceOf({
            pegs: [...refsByPegOf(index).entries()].map(([peg, refs]) => Object.freeze({ peg, refs })),
            chains,
        });
    }
    catch (error) {
        return { status: 'failed', outputs: [], errorCode: `inheritance-failed: ${error.message}`, retryable: true };
    }
    /* 〔修〕「变动」的基准必须是**这一轮维护之前**的库：改前在维护之后才读，读到的已是结果 ⇒ 永远 0 条变动。 */
    const storeBefore = beliefSnapshotOf(beliefStoreFile);
    let round;
    try {
        if (llm === undefined)
            fail('本步要调模型，但没注入 llm 端口（不假装成功）');
        round = await runBeliefRound({
            llm,
            at: atEpochSeconds,
            deadline,
            index,
            blocks,
            chains,
            params: beliefParams,
            store: readBeliefStore(beliefStoreFile),
            storeFile: beliefStoreFile,
            readingsFile,
        });
    }
    catch (error) {
        return { status: 'failed', outputs: [], errorCode: `belief-round-failed: ${error.message}`, retryable: true };
    }
    const after = await revalidateBeliefsOf({ request, llm: llm, atEpochSeconds, deadline, beliefStoreFile, storeBefore });
    const beliefs = beliefCountOf(beliefStoreFile);
    try {
        writeCharterOutput(outputFile, charterOutputOf(request.runId, request.stepId, now(), null, {
            at: atEpochSeconds,
            calls: round.calls,
            created: round.created,
            replaced: Object.freeze(round.replaced.map((item) => item.peg)),
            kept: round.kept,
            settleChainIds: round.settleChainIds,
            errors: Object.freeze(round.errors.map((item) => `${item.peg}：${item.error}`)),
            storeFile: beliefStoreFile,
            beliefs,
            inheritance,
            election: after.election,
            growth: after.growth,
        }), io);
    }
    catch {
        return { status: 'failed', outputs: [], errorCode: 'output-write-failed', retryable: true };
    }
    return { status: 'ok', outputs: [...request.outputs] };
}
/** ② 闭合链随信念产出结账（只结 `closed && settledAt===null` 的链）。 */
function chainSettleOf(request, io, now) {
    const params = request.params;
    const outputFile = stringParam(params, 'outputFile');
    if (envelopeHolds(outputFile, request, io))
        return { status: 'ok', outputs: [...request.outputs] };
    const atEpochSeconds = numberParam(params, 'atEpochSeconds');
    const beliefFile = stringParam(params, 'beliefFile');
    const chainFile = stringParam(params, 'chainFile');
    const paramsFile = stringParam(params, 'paramsFile');
    const prev = optionalStringParam(params, 'prev');
    let chainIds;
    try {
        const body = bodyOf(beliefFile, io);
        if (!isPlainObject(body))
            fail(`信念封套 ${beliefFile} 的 body 须为对象`);
        chainIds = stringsOf(body.settleChainIds, '信念封套的 settleChainIds');
    }
    catch (error) {
        return { status: 'failed', outputs: [], errorCode: `belief-read-failed: ${error.message}`, retryable: true };
    }
    let chainParams;
    let store;
    try {
        chainParams = loadBeliefParams(paramsFile);
        store = readExpectationChainStore(chainParams, chainFile);
    }
    catch (error) {
        return { status: 'failed', outputs: [], errorCode: `chain-read-failed: ${error.message}`, retryable: true };
    }
    let settled;
    let skipped;
    let written = false;
    try {
        const reading = settleClosedChains({ chainIds, chains: store.chains, at: atEpochSeconds, params: chainParams });
        settled = reading.settled;
        skipped = reading.skipped;
        if (settled.length > 0) {
            writeExpectationChainStore(chainFile, Object.freeze({ kind: store.kind, version: store.version, chains: reading.chains }), atEpochSeconds, chainParams);
            written = true;
        }
    }
    catch (error) {
        return { status: 'failed', outputs: [], errorCode: `chain-settle-failed: ${error.message}`, retryable: true };
    }
    try {
        writeCharterOutput(outputFile, charterOutputOf(request.runId, request.stepId, now(), prev, {
            chainIds: Object.freeze([...chainIds]),
            settled: Object.freeze([...settled]),
            skipped: Object.freeze([...skipped]),
            written,
        }), io);
    }
    catch {
        return { status: 'failed', outputs: [], errorCode: 'output-write-failed', retryable: true };
    }
    return { status: 'ok', outputs: [...request.outputs] };
}
/** **造两个「信念汇总」能力实现**（`memory.belief.round`／`memory.chain.settle`）。 */
export function createMemoryBeliefHandlers(options = {}) {
    const io = options.io ?? NODE_IO;
    const now = options.now ?? (() => Date.now());
    return Object.freeze({
        [MEMORY_BELIEF_CAPABILITIES.round]: (request) => beliefRoundOf(request, io, now, options.llm),
        [MEMORY_BELIEF_CAPABILITIES.settle]: (request) => chainSettleOf(request, io, now),
    });
}
/** 往一套 wire 里注册两个「信念汇总」能力。 */
export function registerMemoryBeliefCapabilities(wire, options = {}) {
    const handlers = createMemoryBeliefHandlers(options);
    for (const capability of [MEMORY_BELIEF_CAPABILITIES.round, MEMORY_BELIEF_CAPABILITIES.settle]) {
        registerCharterCapability(wire, capability, handlers[capability]);
    }
    return wire;
}
/** 组装「信念汇总」的 wire。 */
export function createMemoryBeliefWire(options = {}) {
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
    return registerMemoryBeliefCapabilities(createCharterWire(base), handlers);
}
/** 注册一本 `charter.memory-belief` 实例。 */
export function registerMemoryBeliefCharter(wire, input) {
    wire.scheduler.registerCharter(memoryBeliefCharterOf(input), `${MEMORY_BELIEF_CHARTER_ID}:${input.runId}`);
    return wire;
}
//# sourceMappingURL=charter-memory-tidy-wire-belief.js.map