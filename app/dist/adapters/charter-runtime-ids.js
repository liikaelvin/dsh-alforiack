/**
 * adapters/charter-runtime-ids.ts —— runId 的算法（写链内容哈希／一轮三条链的不撞号）与信号 → 活的翻译
 *
 * 本件只造 id、只翻译形状：不排队、不跑、不读台账（唯一读盘的是 `uniqueCharterRunIdOf` 要列 `runsDir`）。
 */
import { NODE_IO } from '../core/charter/index.js';
import { residentCharterRuntime } from './charter-runtime-gate.js';
import { isFiniteNumber } from './charter-runtime-shared.js';
/**
 * 〔B4〕把一条入口信号翻成队里的一件活（**runId 由内容算**：同一时刻同一批行 ⇒ 同一个 runId，
 * 于是「同一条信号被投两次」落到同一份台账上，由调度器／模块的幂等兜住，不会重复写）。
 */
export function memoryWriteRunIdOf(signal) {
    let hash = 0x811c9dc5;
    const text = `${String(signal.atEpochSeconds)}\u0000${signal.recordLines.join('\u0000')}`;
    for (let index = 0; index < text.length; index += 1) {
        hash ^= text.charCodeAt(index);
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return `mw-${String(signal.atEpochSeconds)}-${hash.toString(36)}`;
}
/** 一轮三条链的 runId 后缀（与 `charter-memory-tidy-wire.ts:memoryTidyChainRunIdsOf` 同一份口径）。 */
export const TIDY_CHAIN_RUN_SUFFIXES = Object.freeze({ peg: '-peg', expectation: '-exp', belief: '-bel' });
/** 台账目录名里 `<prefix>-<at>-<n>` 的那一段（三条链后缀可选）。 */
const RUN_ID_SEQ_PATTERN_OF = (prefix, atEpochSeconds) => new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}-${String(atEpochSeconds)}-(\\d+)(?:-(?:peg|exp|bel))?$`, 'u');
/** 一轮的 runId 会带这三个后缀（撞车要连三条链一起看）。 */
const roundChainSuffixesOf = () => [
    TIDY_CHAIN_RUN_SUFFIXES.peg, TIDY_CHAIN_RUN_SUFFIXES.expectation, TIDY_CHAIN_RUN_SUFFIXES.belief,
];
export function uniqueCharterRunIdOf(seed) {
    const prefix = seed.prefix;
    if (typeof prefix !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/u.test(prefix) || prefix.includes('..')) {
        throw new Error(`[charter-runtime] runId 前缀=${JSON.stringify(prefix)} 不能当台账目录名（只许 [A-Za-z0-9._-]，且不含 '..'）`);
    }
    if (!Number.isInteger(seed.atEpochSeconds)) {
        throw new Error(`[charter-runtime] runId 的 atEpochSeconds 须为整数秒（拿到 ${JSON.stringify(seed.atEpochSeconds)}）`);
    }
    const io = seed.io ?? NODE_IO;
    const at = seed.atEpochSeconds;
    const names = io.listSync(seed.runsDir);
    const pattern = RUN_ID_SEQ_PATTERN_OF(prefix, at);
    let maxSeq = 0;
    for (const name of names) {
        const matched = pattern.exec(name);
        if (matched !== null)
            maxSeq = Math.max(maxSeq, Number(matched[1]));
    }
    const taken = new Set(seed.taken ?? []);
    const occupied = (candidate) => taken.has(candidate)
        || names.includes(candidate)
        || roundChainSuffixesOf().some((suffix) => names.includes(`${candidate}${suffix}`));
    for (let offset = 1; offset <= 1000; offset += 1) {
        const candidate = `${prefix}-${String(at)}-${String(maxSeq + offset)}`;
        if (!occupied(candidate))
            return candidate;
    }
    // 一千个序号都被占：加随机后缀兜底（仍然带时刻与最大号，肉眼可读）。
    const random = seed.random ?? Math.random;
    const hex = Math.floor(random() * 0x1000_0000).toString(16).padStart(6, '0');
    return `${prefix}-${String(at)}-${String(maxSeq + 1)}-${hex}`;
}
/** 信号 → 活（不排队、不跑：纯翻译）。 */
export function charterRuntimeJobOfSignal(signal) {
    if (signal === null || typeof signal !== 'object')
        throw new Error(`[charter-runtime] 信号须为对象：${JSON.stringify(signal)}`);
    if (signal.kind !== 'memory-write')
        throw new Error(`[charter-runtime] 不认识的信号 kind＝${JSON.stringify(signal.kind)}`);
    if (!isFiniteNumber(signal.atEpochSeconds))
        throw new Error(`[charter-runtime] 信号的 atEpochSeconds 须为数字：${JSON.stringify(signal.atEpochSeconds)}`);
    if (!Array.isArray(signal.recordLines) || signal.recordLines.length === 0) {
        throw new Error('[charter-runtime] 信号的 recordLines 须为非空数组（空轮不发信号，不空跑一条台账）');
    }
    return Object.freeze({
        kind: 'memory-write',
        runId: memoryWriteRunIdOf(signal),
        atEpochSeconds: signal.atEpochSeconds,
        recordLines: Object.freeze([...signal.recordLines]),
        ...(signal.recordsDir === undefined ? {} : { recordsDir: signal.recordsDir }),
        ...(signal.storeFile === undefined ? {} : { storeFile: signal.storeFile }),
        ...(signal.indexFile === undefined ? {} : { indexFile: signal.indexFile }),
    });
}
/**
 * 〔B4〕**入口信号 → 常驻 runtime 的队列**（`ui-api.ts` 在 charter 模式只调这一个：不写盘、不 await）。
 * 没装常驻 runtime ⇒ 抛并点名（不偷偷退回直跑写盘：那样就成了双路径）。
 */
export function enqueueCharterSignal(signal, runtime = residentCharterRuntime()) {
    if (runtime === null) {
        throw new Error('[charter-runtime] 没有常驻 runtime ⇒ 信号没处排队（本件不退回直跑写盘；先 installCharterRuntime／start）');
    }
    const job = charterRuntimeJobOfSignal(signal);
    const reading = runtime.enqueue(job);
    return Object.freeze({ accepted: reading.accepted, runId: job.runId, queueLength: reading.queueLength, position: reading.position });
}
/** 从一条链的 runId 反推它属于哪一轮（不认识的后缀 ⇒ `null`）。 */
export function tidyRoundIdOfRunId(runId) {
    for (const suffix of [TIDY_CHAIN_RUN_SUFFIXES.peg, TIDY_CHAIN_RUN_SUFFIXES.expectation, TIDY_CHAIN_RUN_SUFFIXES.belief]) {
        if (runId.endsWith(suffix))
            return runId.slice(0, -suffix.length);
    }
    return null;
}
//# sourceMappingURL=charter-runtime-ids.js.map