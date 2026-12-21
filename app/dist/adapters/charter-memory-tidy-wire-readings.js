/**
 * adapters/charter-memory-tidy-wire-readings.ts —— 给 `ui-api.ts:postTurnWork` 用的读数投影（只搬数、不重算）
 *
 * 每个字段都来自某条链某一步的**产出封套**（落过盘的因果）；形状与 legacy 分支逐项相同。
 */
import { NODE_IO, readJsonFile } from '../core/charter/index.js';
import { isPlainObject } from './charter-memory-tidy-wire-shared.js';
const numOf = (raw) => (typeof raw === 'number' && Number.isFinite(raw) ? raw : 0);
const strOrNullOf = (raw) => (typeof raw === 'string' ? raw : null);
const stringsOrEmpty = (raw) => (Array.isArray(raw) ? raw.filter((item) => typeof item === 'string') : []);
/**
 * 把一轮三条链的读数折成 `ui-api.ts` 原来那个形状（`memoryV2TidyWireOf` 的返回值同形）。
 * 只搬数、不重算：每个字段都来自某条链某一步的**产出封套**（落过盘的因果）。
 */
export function memoryTidyReadingOf(run) {
    const plan = isPlainObject(run.peg.plan) ? run.peg.plan : {};
    const peg = isPlainObject(run.peg.peg) ? run.peg.peg : {};
    const expectation = isPlainObject(run.expectation.body) ? run.expectation.body : {};
    const belief = isPlainObject(run.belief.round) ? run.belief.round : null;
    const settle = isPlainObject(run.belief.settle) ? run.belief.settle : {};
    const planGaps = stringsOrEmpty(plan.gaps);
    const chainGaps = stringsOrEmpty(expectation.gaps);
    return Object.freeze({
        seg: run.seg,
        blockId: strOrNullOf(plan.blockId),
        blockHash: strOrNullOf(plan.blockHash),
        pegWrites: numOf(peg.writes),
        indexWritten: peg.indexWritten === true,
        chains: Object.freeze({
            topics: stringsOrEmpty(expectation.topics),
            points: numOf(expectation.points),
            closed: stringsOrEmpty(expectation.closed),
            expired: stringsOrEmpty(expectation.expired),
            gaps: chainGaps,
        }),
        belief: belief === null
            ? null
            : Object.freeze({
                calls: numOf(belief.calls),
                created: stringsOrEmpty(belief.created),
                replaced: stringsOrEmpty(belief.replaced),
                kept: stringsOrEmpty(belief.kept),
                settleChainIds: stringsOrEmpty(belief.settleChainIds),
                errors: stringsOrEmpty(belief.errors),
            }),
        settled: stringsOrEmpty(settle.settled),
        gaps: Object.freeze([...planGaps, ...chainGaps]),
    });
}
/**
 * 入队读数 → 页面形状（charter 模式且装常驻 runtime 时用）。
 * 三条链各自异步落盘，这一拍没有同步读数：只报「已入队哪三条 run」＋缺口，**不编 0 当结果**。
 */
export function memoryTidyEnqueuedReadingOf(input) {
    const beliefRunId = input.runIds.belief;
    return Object.freeze({
        seg: input.seg,
        blockId: null,
        blockHash: null,
        pegWrites: 0,
        indexWritten: false,
        chains: Object.freeze({
            topics: Object.freeze([]),
            points: 0,
            closed: Object.freeze([]),
            expired: Object.freeze([]),
            gaps: Object.freeze([]),
        }),
        belief: null,
        settled: Object.freeze([]),
        gaps: Object.freeze([
            `三条链已入队：整理挂桩 ${input.runIds.peg}／期待 ${input.runIds.expectation}／`
                + `信念 ${beliefRunId === null ? '（等前两条到终态后入队）' : beliefRunId} ⇒ 读数按各自台账落盘`,
        ]),
    });
}
/** 从一轮 maintain 的读数里取合并那一半（没跑成／读不出 ⇒ `null`，调用方按 legacy 的 `ran:false` 报）。 */
export function memoryMaintainMergeReadingOf(run) {
    if (!isPlainObject(run.merge))
        return null;
    const body = run.merge;
    const levelsRaw = Array.isArray(body.levels) ? body.levels : [];
    const levels = [];
    for (const item of levelsRaw) {
        if (!isPlainObject(item) || typeof item.level !== 'string')
            continue;
        levels.push(Object.freeze({
            level: item.level,
            mergedBlocks: numOf(item.mergedBlocks),
            entries: numOf(item.entries),
            reasons: stringsOrEmpty(item.reasons),
        }));
    }
    return Object.freeze({ now: numOf(body.now), merged: numOf(body.merged), levels: Object.freeze(levels) });
}
/** 读一个 JSON 文件（自检与读数用；缺文件 ⇒ `null`，坏 JSON ⇒ 抛）。 */
export function readTidyJson(file, io = NODE_IO) {
    return readJsonFile(file, io);
}
//# sourceMappingURL=charter-memory-tidy-wire-readings.js.map