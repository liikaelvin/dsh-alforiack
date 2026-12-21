/**
 * core/charter/ledger.ts —— 〔B0〕**run 台账：`state.json` ＋ `steps.jsonl`（纯形状＋读写，路径可注入）**
 *
 * ## 出处
 * `docs/plan-memory-v2-mainline.md` §三.2：
 * - `charter-runs/<runId>/state.json`：这一轮跑到第几步、当前尝试、失败原因；
 * - `charter-runs/<runId>/steps.jsonl`：每成功一步追加一行（stepId、状态、产出文件、时间、尝试次数）；
 * - 重启时扫未完成的 run：从最后一条成功 step 的下一步接着跑。
 *
 * ## 三句话
 * 1. **只往后接**：`steps.jsonl` 一行一次尝试，永不改写、永不重排（改就重写整个文件了）。
 * 2. **`state.json` 是索引，`steps.jsonl` 是事实**：续跑位置**只**由最后一条 `ok` 行算出来，
 *    `state.json` 丢了也能续（读数里会标 `stateFromLedger`）。
 * 3. **路径全部注入**：`runsDir` 是参数，测试指 `_tmp/**`，产品指 `app/runtime/charter-runs`；
 *    本件不硬编码任何落点，也不取时钟（`at` 由调用方给）。
 *
 * ## 本件不做什么
 * 不判业务、不决定失败怎么办（那是章程的 `onError`，调度器只执行）、不重试。
 */
import { join } from 'node:path';
import { NODE_IO, readJsonFile, writeJsonFileAtomic } from './atomic.js';
/** 台账状态文件的版本（形状变化才动；与章程 `version` 无关）。 */
export const CHARTER_STATE_VERSION = 1;
/** `steps.jsonl` 行版本。 */
export const CHARTER_STEP_LINE_VERSION = 1;
const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
/** 抛（`function` 声明：`never` 返回能让 TS 在 `if (!x) fail(...)` 之后正确收窄）。 */
function fail(message) {
    throw new Error(`[charter] ${message}`);
}
const RUN_STATUSES = Object.freeze(['running', 'completed', 'blocked', 'skipped-batch', 'failed']);
const LINE_STATUSES = Object.freeze(['ok', 'failed', 'retry', 'skipped']);
/** `runId` 要当目录名用 ⇒ 只许安全字符（不许 `..`／分隔符，不许空）。 */
const SAFE_RUN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;
/** 校验 `runId`（要拼路径，先挡住穿越与分隔符）。 */
export function assertRunId(runId) {
    if (typeof runId !== 'string' || !SAFE_RUN_ID.test(runId) || runId.includes('..')) {
        fail(`runId=${JSON.stringify(runId)} 不能当台账目录名（只许 [A-Za-z0-9._-]，且不含 '..'）`);
    }
    return runId;
}
/** 这一轮的台账目录（`<runsDir>/<runId>`）。 */
export function runDirOf(runsDir, runId) {
    return join(runsDir, assertRunId(runId));
}
export function stateFileOf(runDir) {
    return join(runDir, 'state.json');
}
export function stepsFileOf(runDir) {
    return join(runDir, 'steps.jsonl');
}
/** 造一份新状态（`start` 用；不读盘、不取时钟）。 */
export function newRunState(init) {
    return Object.freeze({
        stateVersion: CHARTER_STATE_VERSION,
        runId: init.runId,
        charterId: init.charterId,
        charterVersion: init.charterVersion,
        params: Object.freeze({ ...init.params }),
        status: 'running',
        currentStepId: null,
        currentStepIndex: 0,
        attempt: 0,
        lastErrorCode: null,
        startedAt: init.at,
        updatedAt: init.at,
    });
}
/** 校验并冻住一份读到的状态（版本/字段不对 ⇒ 抛并点名文件）。 */
export function parseRunState(raw, source) {
    if (!isPlainObject(raw))
        fail(`${source} 须为对象（拿到 ${JSON.stringify(raw)}）`);
    if (raw.stateVersion !== CHARTER_STATE_VERSION) {
        fail(`${source} 的 stateVersion=${JSON.stringify(raw.stateVersion)} 与代码里的 ${CHARTER_STATE_VERSION} 不符`);
    }
    if (typeof raw.runId !== 'string' || typeof raw.charterId !== 'string')
        fail(`${source} 缺 runId／charterId`);
    if (typeof raw.charterVersion !== 'number' || !Number.isInteger(raw.charterVersion)) {
        fail(`${source} 的 charterVersion 须为整数（拿到 ${JSON.stringify(raw.charterVersion)}）`);
    }
    if (!isPlainObject(raw.params))
        fail(`${source} 的 params 须为对象`);
    const status = raw.status;
    if (typeof status !== 'string' || !RUN_STATUSES.includes(status)) {
        fail(`${source} 的 status=${JSON.stringify(status)} 不在 ${RUN_STATUSES.join('／')} 之内`);
    }
    if (raw.currentStepId !== null && typeof raw.currentStepId !== 'string') {
        fail(`${source} 的 currentStepId 须为字符串或 null`);
    }
    for (const key of ['currentStepIndex', 'attempt', 'startedAt', 'updatedAt']) {
        if (typeof raw[key] !== 'number' || !Number.isInteger(raw[key]) || raw[key] < 0) {
            fail(`${source} 的 ${key} 须为非负整数（拿到 ${JSON.stringify(raw[key])}）`);
        }
    }
    if (raw.lastErrorCode !== null && typeof raw.lastErrorCode !== 'string') {
        fail(`${source} 的 lastErrorCode 须为字符串或 null`);
    }
    return Object.freeze({
        stateVersion: CHARTER_STATE_VERSION,
        runId: raw.runId,
        charterId: raw.charterId,
        charterVersion: raw.charterVersion,
        params: Object.freeze({ ...raw.params }),
        status: status,
        currentStepId: raw.currentStepId ?? null,
        currentStepIndex: raw.currentStepIndex,
        attempt: raw.attempt,
        lastErrorCode: raw.lastErrorCode ?? null,
        startedAt: raw.startedAt,
        updatedAt: raw.updatedAt,
    });
}
/** 读状态（缺文件 ⇒ `null`；坏文件 ⇒ 抛，不当空、不清空）。 */
export function readRunState(runDir, io = NODE_IO) {
    const file = stateFileOf(runDir);
    const raw = readJsonFile(file, io);
    if (raw === null)
        return null;
    return parseRunState(raw, file);
}
/** 原子写状态（`.tmp`→`rename`→回读逐字校验）。 */
export function writeRunState(runDir, state, io = NODE_IO) {
    return writeJsonFileAtomic(stateFileOf(runDir), state, io);
}
/** 追加一行台账（只往后接；写完 fsync）。 */
export function appendStepLine(runDir, line, io = NODE_IO) {
    if (!io.existsSync(runDir))
        io.mkdirSync(runDir);
    io.appendFileSync(stepsFileOf(runDir), `${JSON.stringify(line)}\n`);
    return line;
}
/** 校验并冻住一行台账。 */
export function parseStepLine(raw, source) {
    if (!isPlainObject(raw))
        fail(`${source} 须为对象（拿到 ${JSON.stringify(raw)}）`);
    if (raw.lineVersion !== CHARTER_STEP_LINE_VERSION) {
        fail(`${source} 的 lineVersion=${JSON.stringify(raw.lineVersion)} 与代码里的 ${CHARTER_STEP_LINE_VERSION} 不符`);
    }
    if (typeof raw.runId !== 'string' || typeof raw.stepId !== 'string')
        fail(`${source} 缺 runId／stepId`);
    if (typeof raw.status !== 'string' || !LINE_STATUSES.includes(raw.status)) {
        fail(`${source} 的 status=${JSON.stringify(raw.status)} 不在 ${LINE_STATUSES.join('／')} 之内`);
    }
    for (const key of ['at', 'attempt']) {
        if (typeof raw[key] !== 'number' || !Number.isInteger(raw[key])) {
            fail(`${source} 的 ${key} 须为整数（拿到 ${JSON.stringify(raw[key])}）`);
        }
    }
    if (typeof raw.stepIndex !== 'number' || !Number.isInteger(raw.stepIndex) || raw.stepIndex < 0) {
        fail(`${source} 的 stepIndex 须为非负整数（拿到 ${JSON.stringify(raw.stepIndex)}）`);
    }
    const outputs = raw.outputs;
    if (outputs !== undefined && !Array.isArray(outputs))
        fail(`${source} 的 outputs 须为数组`);
    if (raw.errorCode !== null && raw.errorCode !== undefined && typeof raw.errorCode !== 'string') {
        fail(`${source} 的 errorCode 须为字符串或 null`);
    }
    return Object.freeze({
        lineVersion: CHARTER_STEP_LINE_VERSION,
        at: raw.at,
        runId: raw.runId,
        stepId: raw.stepId,
        stepIndex: raw.stepIndex,
        attempt: raw.attempt,
        status: raw.status,
        outputs: Object.freeze((outputs ?? []).map((item) => String(item))),
        errorCode: raw.errorCode ?? null,
    });
}
/** 读全部台账行（缺文件 ⇒ 空；坏行 ⇒ 抛并点行号，不跳过）。 */
export function readStepLines(runDir, io = NODE_IO) {
    const file = stepsFileOf(runDir);
    if (!io.existsSync(file))
        return Object.freeze([]);
    const text = io.readFileSync(file);
    const lines = [];
    const chunks = text.split('\n');
    for (let index = 0; index < chunks.length; index += 1) {
        const chunk = chunks[index] ?? '';
        if (chunk.trim() === '')
            continue;
        let raw;
        try {
            raw = JSON.parse(chunk);
        }
        catch (error) {
            fail(`${file} 第 ${index + 1} 行不是 JSON（${error.message}）⇒ 台账坏了，不猜`);
        }
        lines.push(parseStepLine(raw, `${file} 第 ${index + 1} 行`));
    }
    return Object.freeze(lines);
}
/** 续跑下标＝**最后一条 `ok` 行的下一步**（没有 `ok` ⇒ 0）。 */
export function resumeIndexOf(lines) {
    let index = 0;
    for (const line of lines)
        if (line.status === 'ok')
            index = Math.max(index, line.stepIndex + 1);
    return index;
}
/** 某一步在本 run 里已经记过的尝试次数（`ok`／`failed`／`retry`／`skipped` 行都算一次尝试）。 */
export function attemptsOfStep(lines, stepId) {
    return lines.filter((line) => line.stepId === stepId).length;
}
/** 最后一条 `ok` 行的产出（`prev` 链的下钻起点；没有 ⇒ 空）。 */
export function lastOkOutputs(lines) {
    let outputs = Object.freeze([]);
    for (const line of lines)
        if (line.status === 'ok')
            outputs = line.outputs;
    return outputs;
}
//# sourceMappingURL=ledger.js.map