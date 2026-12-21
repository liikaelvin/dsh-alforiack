/**
 * core/subconscious/state-file.ts —— 新系统（潜意识层）状态的**落盘／读盘**（H6·W2；IO 只在这一处）
 *
 * ## 口径出处（不新造）
 * - `team/memory-v2-structure.md` §〇-1「所有细节都收进空间」＋ §一「保存单位＝原文」：
 *   落盘的是**原文**（`Detail.text`），不摘要、不压缩。
 * - 数据结构：`./model.ts`（`Store`：details／senseGroups／points／scenes）＋ `./readability.ts`
 *   （`ReadabilityLedger`：每个意群两个计数）。本件**不复制**它们的校验，只把它们装进一份文件。
 * - 批任务 W2 简报：「落盘：新系统状态写到 `app/runtime/subconscious/state.json`（原子写：tmp→rename；写失败必须抛）」。
 * - 〔H36·T1 订正〕**本件不再自己写盘**：模块层不许碰 `node:fs` 的写口。落盘的唯一手是 `core/main.ts`
 *   （`MainIo.writeText`：`.tmp`→`rename`→回读逐字校验，失败必抛），本件只留「序列化＋形状校验」，
 *   写由**装配点注入的写口** `SubconsciousIo` 完成（注入点：`adapters/ui-api-wired.ts:createSignalBridge`
 *   在 `createWiredMain` 之后一行装上；与 `core/trace-store.ts:installTurnLanding` 同一套「装端口＋缺注入即抛」写法）。
 *   **缺注入 ⇒ 抛 `MissingSubconsciousIoError` 并点名 `SubconsciousIo`**（不兜底、不自己 `new` 一个 fs 写口）。
 *   JSON 缩进仍是 `JSON.stringify(value, null, 2)` ＋ 行尾 `\n`（与 `core/cache/atomic.ts:writeJsonAtomic` 逐字同形，
 *   我另写扫描器比过字节，见 `app/reports/h36-t1-io.md` §3）。
 *
 * ## 文件形状（**团队构造**：简报只给了路径与「原子写」，没给 schema ⇒ 本件显式定形并申报）
 * ```json
 * { "schema": "subconscious-state/v1",
 *   "store":       { "details": [], "senseGroups": [], "points": [], "scenes": [] },
 *   "readability": { "records": [], "activatedThisDay": [] },
 *   "settledAt":   null }
 * ```
 * - `settledAt`：上一次**日界结算**的时刻（绝对秒），`null`＝还没结算过。
 *   **不填 0**：`0` 是一个真实时刻（1970），拿它当「没结算」会污染 W1 `driveDayBoundary` 的
 *   「时钟不得倒退」检查。缺省即 `null`，这是本件唯一的空值表示。
 * - 四个集合一律**只透传**创建者（`createStore`／`createLedger`）的空值，本件不预置任何条目。
 *
 * ## 纪律
 * - **零模型／零魔数**：本件不含阈值、不含拍的数值（JSON 缩进由 `atomic.ts` 定，本件不另立）。
 * - **不静默**：文件在但不是合法 JSON ⇒ 抛（不当作空库，否则一次坏盘会静默清空全部细节）；
 *   形状不符 ⇒ 抛；**写失败 ⇒ 抛**（简报原文）——写由注入写口做，本件不 catch、不吞。
 * - **读不做副作用**：文件不在 ⇒ 返回 `emptyState()`（＝新系统还没有状态），**不建文件、不写盘**。
 *
 * ## 与旧记忆系统的关系
 * 本件只碰 `app/runtime/subconscious/**` 这一个新目录；旧件（`app/runtime/memory.json` 等）一行不读、不写。
 */
import { readJsonFile } from '../cache/atomic.js';
import { assertStore, createStore, storeTopics, storeWithTopics } from './model.js';
import { assertReadabilityLedger, createLedger } from './readability.js';
/** 统一抛法（同仓风格：前缀标模块，不兜底）。 */
function fail(message) {
    throw new Error(`[subconscious] ${message}`);
}
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
/** 状态文件的 schema 标识（团队构造；换形状必须换这个串）。 */
export const SUBCONSCIOUS_STATE_SCHEMA = 'subconscious-state/v1';
const STATE_KEYS = ['schema', 'store', 'readability', 'settledAt'];
/** 空状态（唯一合法起点；不预置任何细节／意群／点／云／计数）。 */
export function emptyState() {
    return Object.freeze({
        schema: SUBCONSCIOUS_STATE_SCHEMA,
        store: createStore(),
        readability: createLedger(),
        settledAt: null,
    });
}
/** 断言一份状态：键齐（不多不少）、schema 逐字相符、两块各走它自己的断言、`settledAt` 有限数或 `null`。 */
export function assertSubconsciousState(value) {
    if (!isRecord(value))
        fail(`状态文件不是 JSON 对象：${JSON.stringify(value)}`);
    const actual = Object.keys(value).sort().join(',');
    const want = [...STATE_KEYS].sort().join(',');
    if (actual !== want)
        fail(`状态文件键不符（应为 ${want}）：${actual}`);
    if (value.schema !== SUBCONSCIOUS_STATE_SCHEMA) {
        fail(`状态文件 schema 须为 ${JSON.stringify(SUBCONSCIOUS_STATE_SCHEMA)}：${JSON.stringify(value.schema)}`);
    }
    assertStore(value.store);
    assertReadabilityLedger(value.readability);
    if (value.settledAt !== null) {
        if (typeof value.settledAt !== 'number' || !Number.isFinite(value.settledAt)) {
            fail(`状态文件 settledAt 须为有限数（绝对秒）或 null：${JSON.stringify(value.settledAt)}`);
        }
    }
}
/**
 * 造一份状态（校验后冻结；**不落盘**——落盘只走 `writeSubconsciousStateAtomic`）。
 *
 * 〔H172·tp〕`store.topics` **归一化**：旧库（四键）读进来没有话题键 ⇒ `storeTopics` 按空数组；
 * 这里把归一后的 `topics` 显式写回 Store（只换这一个派生集合，其余四个集合身份不变）。
 */
export function makeSubconsciousState(input) {
    assertSubconsciousState(input);
    return Object.freeze({
        schema: SUBCONSCIOUS_STATE_SCHEMA,
        store: storeWithTopics(input.store, storeTopics(input.store)),
        readability: input.readability,
        settledAt: input.settledAt,
    });
}
/**
 * 读状态文件。
 * - 文件不在 ⇒ `emptyState()`（新系统还没有状态；**不建文件、不写盘**）；
 * - 坏 JSON ⇒ 点名抛（不静默当空库，否则一次坏盘会静默清空全部细节）；
 * - 形状不符 ⇒ 抛（`assertSubconsciousState`）。
 */
export function readSubconsciousState(file) {
    if (typeof file !== 'string' || file === '')
        fail(`状态文件路径须为非空串：${JSON.stringify(file)}`);
    const parsed = readJsonFile(file);
    if (parsed === null)
        return emptyState();
    assertSubconsciousState(parsed);
    return makeSubconsciousState(parsed);
}
/**
 * 〔H36·T1〕**缺注入 ⇒ 抛，点名缺哪一格**（与 `core/main.ts:MissingMainInjectionError` 同一口径：
 * 不兜底、不读配置文件、不 `new` 一个 fs 写口顶替）。`field` 只用于报错点名，不参与逻辑。
 */
export class MissingSubconsciousIoError extends Error {
    /** 缺的是哪一格（`SubconsciousIo.<键>`／`SubconsciousIo`）。 */
    field;
    constructor(message, field) {
        super(message);
        this.name = 'MissingSubconsciousIoError';
        this.field = field;
    }
}
const SUBCONSCIOUS_IO_MARK = '[subconscious] 缺注入 ';
let installedIo = null;
/** **装配点一行接上**：`installSubconsciousIo({...})`（`null` ⇒ 摘掉端口，之后任何写都抛）。 */
export function installSubconsciousIo(io) {
    installedIo = io;
}
/** 当前端口（没装 ⇒ `null`；判据/仪器读这个判断「装配接没接上」）。 */
export function subconsciousIo() {
    return installedIo;
}
/** 取端口：没装 ⇒ **抛并点名**（不兜底、不自己 new）。 */
export function requireSubconsciousIo(field = 'SubconsciousIo') {
    if (installedIo === null) {
        throw new MissingSubconsciousIoError(SUBCONSCIOUS_IO_MARK + field + '：模块层不碰 node:fs 写口（main 是唯一落盘手）⇒ 必须由装配点'
            + '（adapters/ui-api-wired.ts:createSignalBridge）在 createWiredMain 之后装上；缺它这一步不跑半步'
            + '（点名即止，不拿空值顶、不回退本模块直写）', field);
    }
    return installedIo;
}
/**
 * 状态的**原文**（落盘字节的唯一出处）：`JSON.stringify(value, null, 2)` ＋ 行尾 `\n`。
 * 与 `core/cache/atomic.ts:writeJsonAtomic` 逐字同形（本件只把这一步搬过来，不另立缩进）。
 */
export function subconsciousStateText(state) {
    assertSubconsciousState(state);
    return `${JSON.stringify(state, null, 2)}\n`;
}
/**
 * **原子写**一份状态（经**注入写口**；本件零 `node:fs` 写调用）。
 *
 * - 校验在前：形状不合法的状态**一个字节都不写**（`assertSubconsciousState` 先跑）；
 * - 写失败（目录建不出／磁盘写不进／rename 被拒／回读不一致）⇒ **抛**（简报原文「写失败必须抛」）；
 *   目标文件**不动**（rename 是最后一步，之前目标还是旧内容），临时件由 main 的原子写清掉；
 * - 缺注入 ⇒ `MissingSubconsciousIoError`（点名 `SubconsciousIo`），**不**回退本模块直写。
 * - 回执（`kind`／`path`／`chars`／`seq`）原样交回调用方——读数由 main 记，本件不自报。
 */
export function writeSubconsciousStateAtomic(file, state) {
    if (typeof file !== 'string' || file === '')
        fail(`状态文件路径须为非空串：${JSON.stringify(file)}`);
    const text = subconsciousStateText(state);
    const io = requireSubconsciousIo('SubconsciousIo.writeMemoryState');
    try {
        return io.writeMemoryState(file, text);
    }
    catch (error) {
        if (error instanceof MissingSubconsciousIoError)
            throw error;
        fail(`状态文件写入失败（${file}）：${error instanceof Error ? error.message : String(error)}`);
    }
}
//# sourceMappingURL=state-file.js.map