/**
 * core/charter/output.ts —— 〔B0〕**产出封套：`at`／`runId`／`stepId`／`prev` ＋ 版本闸**（幂等的依据）
 *
 * ## 出处
 * `docs/plan-memory-v2-mainline.md`：
 * - §三.3 幂等：「模块按 `(runId, stepId)` 幂等：产出已在且版本对 ⇒ 直接回成功，不重写」；
 * - §三.4 因果从文件重建：「每条产出带 `at`、`runId`、`stepId`、`prev`（上一步产出文件的引用/哈希）」。
 *
 * ## 三句话
 * 1. 产出文件外面包一层**固定封套**，里面是模块自己的 `body`；模块怎么写 `body` 不管本件的事。
 * 2. 断电重跑时，模块拿 `isCharterOutputOf` 一判：文件在、`schema/version` 对、`(runId, stepId)` 对
 *    ⇒ **不重写**，直接回成功（同一批块/索引/信念不会因重跑写两遍）。
 * 3. `prev` 只记**引用**（上一步产出文件路径或哈希），不解析、不打开 —— 因果链重建是读的人的事。
 *
 * ## 本件不做什么
 * 不决定路径、不取时钟（`at` 由调用方给）、不判断业务内容。
 */
import { CHARTER_CONTRACT_VERSION } from './contract.js';
import { NODE_IO, readJsonFile, writeJsonFileAtomic } from './atomic.js';
/** 封套 schema 名（写进文件；读的时候逐字对）。 */
export const CHARTER_OUTPUT_SCHEMA = 'charter-step-output';
/** 封套版本（形状变化才动；模块自己的数据版本请放进 `body`）。 */
export const CHARTER_OUTPUT_VERSION = CHARTER_CONTRACT_VERSION;
const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
/** 抛（`function` 声明：`never` 返回能让 TS 在 `if (!x) fail(...)` 之后正确收窄）。 */
function fail(message) {
    throw new Error(`[charter] ${message}`);
}
/** 造一条封套（冻结；`body` 原样放进去，不深拷贝）。 */
export function charterOutputOf(runId, stepId, at, prev, body) {
    return Object.freeze({
        schema: CHARTER_OUTPUT_SCHEMA,
        version: CHARTER_OUTPUT_VERSION,
        runId,
        stepId,
        at,
        prev,
        body,
    });
}
/** 校验并冻住一条读到的封套（形状/版本不对 ⇒ 抛并点名文件，不猜）。 */
export function parseCharterOutput(raw, source) {
    if (!isPlainObject(raw))
        fail(`${source} 的产出须为对象（拿到 ${JSON.stringify(raw)}）`);
    if (raw.schema !== CHARTER_OUTPUT_SCHEMA) {
        fail(`${source} 的 schema=${JSON.stringify(raw.schema)} 不是 '${CHARTER_OUTPUT_SCHEMA}'`);
    }
    if (raw.version !== CHARTER_OUTPUT_VERSION) {
        fail(`${source} 的 version=${JSON.stringify(raw.version)} 与代码里的 ${CHARTER_OUTPUT_VERSION} 不符`);
    }
    for (const key of ['runId', 'stepId']) {
        if (typeof raw[key] !== 'string' || raw[key].trim() === '') {
            fail(`${source} 的 ${key} 须为非空字符串（拿到 ${JSON.stringify(raw[key])}）`);
        }
    }
    if (typeof raw.at !== 'number' || !Number.isInteger(raw.at)) {
        fail(`${source} 的 at 须为整数毫秒（拿到 ${JSON.stringify(raw.at)}）`);
    }
    if (raw.prev !== null && typeof raw.prev !== 'string') {
        fail(`${source} 的 prev 须为字符串或 null（拿到 ${JSON.stringify(raw.prev)}）`);
    }
    return Object.freeze({
        schema: CHARTER_OUTPUT_SCHEMA,
        version: CHARTER_OUTPUT_VERSION,
        runId: raw.runId,
        stepId: raw.stepId,
        at: raw.at,
        prev: raw.prev,
        body: raw.body,
    });
}
/**
 * 「这条产出是不是这个 `(runId, stepId)` 已经写好的那一份」（幂等判据，§三.3）。
 * 读不到／形状不对 ⇒ `false`（当作「没有」⇒ 该重写）；**不抛**，因为这是重跑时的常规分支。
 */
export function isCharterOutputOf(raw, expect) {
    try {
        const envelope = parseCharterOutput(raw, `(runId=${expect.runId}, stepId=${expect.stepId})`);
        if (envelope.runId !== expect.runId)
            return false;
        if (envelope.stepId !== expect.stepId)
            return false;
        if (expect.version !== undefined && envelope.version !== expect.version)
            return false;
        return true;
    }
    catch {
        return false;
    }
}
/** 读一条产出（缺文件 ⇒ `null`；坏文件 ⇒ 抛并点名，不静默当空）。 */
export function readCharterOutput(file, io = NODE_IO) {
    const raw = readJsonFile(file, io);
    if (raw === null)
        return null;
    return parseCharterOutput(raw, file);
}
/** 原子写一条产出（封套 ＋ `.tmp`→`rename`→回读逐字校验）。 */
export function writeCharterOutput(file, envelope, io = NODE_IO) {
    return writeJsonFileAtomic(file, envelope, io);
}
//# sourceMappingURL=output.js.map