/**
 * core/world/time-trace.ts —— **时间贯穿·处处留痕（最小集）**（`impl-time-trace`）
 *
 * ## 只做三件事（口径见 `app/reports/time-rollback-design.md` §1–§3；`team/spec-time-traceability.md` P-5/P-6/P-7）
 * 1. **处处留痕**：每条记录带 `atEpochSeconds`（真实 epoch 秒）＋ `source`（写入口 id）＋
 *    `actor`（谁）＋ `prevFingerprint`（本处上一条的链指纹）＋ `entryHash`（本条的链指纹）。
 *    M（最小字段）逐字照 §1 L11；**纯新增**，不改任何既有键（同 `world-persist.ts` L13–L15 口径）。
 * 2. **只增锚点**：`lastAppliedAnchorAt`（state）与 `atEpochSeconds`（ledger 逐条）**只增不减**；
 *    倒流的时刻**照原样记下**（不静默吞掉，铁则 4），但**不推进**锚点（`advanceEventChain` 同口径）。
 * 3. **回滚＝留证据**：`detectRollback` 只**判定并指名**，**不惩罚、不自动修复、不清零**（铁则 5／§4-①）。
 *
 * ## 明确不做（§3 逐字）
 * ⛔ **不加密锁死用户文件**（状态文件是用户的）；⛔ **不做隐写**；⛔ **不搞严防死守**
 * （不拒绝启动、不熔断、不覆盖回用户修改）⇒ 本模块**没有**任何拒绝启动／熔断分支，
 * `detectRollback` 返回判定而不是抛错。
 *
 * ## 链指纹的诚实边界（§2 共同前提）
 * 复用 `core/compile/fingerprint.ts` 的 `fnv1a64`——它**自标不是密码学哈希**（该件 L12–L13，
 * 本设计 L32 已引）⇒ 本模块**不承诺抗伪造**，只承诺「**伪造要动手，动手必留差**」。
 * **不升级为密码学哈希**（升级＝引依赖＝权限问题，`world-persist` 同族约束）。
 *
 * ## 只读钟（P-3／铁则 3）
 * 本模块**不读钟**：`atEpochSeconds` 一律由调用方（事件入口，读钟恰一次）传入。
 * ⇒ 与「不自走定时器、不轮询」的既有机检口径（`check-event-driven.mjs` 判据 2）不冲突。
 *
 * ## 落盘边界（〔H39·FD·D-4〕改：**接到产品写入链**）
 * 改前：`design §4-②`（外部锚放在哪）未裁 ⇒ 本模块**全部是纯函数**、一个字节都不落盘，
 *   「只增锚点」只活在调用方持有的 `TimeTraceState` 里（重启即丢）；审计 `h39-D.md` D-4 实读：`app/src` 内**零 import**、
 *   产品路径上 ②③ **没有落地**（只有 `app/selfcheck/check-time-trace.mjs` 在跑）。
 * 改后：{@link sealTimeTrace} 把「读旧账 → 算链指纹 → 追加一行」做成**产品可调**的一步，
 *   写口由装配层注入 {@link TimeTraceSink}（`core/main.ts` 用本文件既有的原子写：`readFileSync` ＋ `appendLineAtomic`）
 *   ⇒ **不新开写入口**（main 的单一落盘队列仍是唯一写手），落点＝与注入的游标同目录的 `time-trace.jsonl`。
 *   锚点／条数／链头**不另存一份状态文件**：一律由这份**追加式**账本现读现算（{@link stateOfLedger}）——
 *   少一个可被整份覆盖的件，就少一处「改写锚点」的口子。
 *   **如实申报**：`design §4-②`「外部锚放在哪」在所有者那里**仍标未裁**；本单按审计 `h39-D.md` ②-4
 *   （「接到 `main.writeText` 追加语义或独立只增件」）落地，落点若被所有者另裁，**只改装配侧的这一个路径**。
 *
 * ## ⚠️ 为什么链指纹函数是**注入**的（不是 import 的）—— 一条实跑抓出来的不变量
 * 本模块**零 import**（纯独立件）。原实现曾 `import { canonicalize, fnv1a64 } from './fingerprint.js'`，
 * 被 `app/selfcheck/check-invariants-world.mjs` **判据 INV-034／035** 当场报红：
 * 「世界→角色＝["core\world\time-trace.ts -> ../compile/fingerprint.js"]」（该判据要求 `worldToRole` 为空）。
 * ⇒ 哈希函数改为**调用方注入**（`TraceHasher`），口径**没收窄**：`compile/fingerprint.ts` 的
 * `fnv1a64`／`canonicalize` 仍由调用方（本单＝`app/selfcheck/check-time-trace.mjs`）**逐字传进来**，
 * 自检照样能被独立重算。**如实申报**：注入后本模块不自带哈希 ⇒ 换一个 `hash` 就是另一条链。
 */
/** **创世链头**：尚无上一条时的 `prevFingerprint`（照 `fingerprintOf` 的字面形状，**不是**密码学常量）。 */
export const GENESIS_CHAIN_HEAD = 'fnv1a64:0000000000000000';
/** 空账本（链头＝创世链头）。 */
export function emptyTraceLedger() {
    return [];
}
/** 从零建锚点载体。**起始锚点必须合法**（不发明 0 充当"没有时刻"，`time-rollback-design.md` §1 口径）。 */
export function createTraceState(initialAnchorAt) {
    assertValidAt(initialAnchorAt);
    return { lastAppliedAnchorAt: initialAnchorAt, entryCount: 0, chainHead: GENESIS_CHAIN_HEAD };
}
function assertValidAt(atEpochSeconds) {
    if (!Number.isFinite(atEpochSeconds) || atEpochSeconds <= 0) {
        throw new Error(`时刻非法（必须是有限正数）：${String(atEpochSeconds)} —— 不发明时刻`);
    }
}
/** 时刻的链指纹：`h_n = fnv1a64(canonicalize({at, source, actor, prev}))`（§2-①逐字）。 */
export function entryHashOf(hash, input, prevFingerprint) {
    return `fnv1a64:${hash.hashBody(hash.canonicalize({
        atEpochSeconds: input.atEpochSeconds,
        source: input.source,
        actor: input.actor,
        prev: prevFingerprint,
    }))}`;
}
/** 追加一条留痕（**只增**：返回新数组，输入数组一字不动）。 */
export function appendTrace(hash, ledger, input) {
    assertValidAt(input.atEpochSeconds);
    if (input.source === '')
        throw new Error('写入口 id 不得为空（处处留痕：必须说明谁写）');
    const previous = ledger.length === 0 ? GENESIS_CHAIN_HEAD : ledger[ledger.length - 1].entryHash;
    const entry = {
        atEpochSeconds: input.atEpochSeconds,
        source: input.source,
        actor: input.actor,
        prevFingerprint: previous,
        entryHash: entryHashOf(hash, input, previous),
    };
    return { ledger: [...ledger, entry], entry };
}
/** 把锚点推进到该时刻——**只增不减**：倒流时**原样返回**（不推进、不回拨），异常由 `detectRollback` 指名。 */
export function advanceAnchor(state, atEpochSeconds) {
    assertValidAt(atEpochSeconds);
    if (atEpochSeconds <= state.lastAppliedAnchorAt)
        return state;
    return { ...state, lastAppliedAnchorAt: atEpochSeconds };
}
/** 追一条留痕并同步锚点／条数／链头（调用方一步一步来也可，本函数是那三步的合并版）。 */
export function appendAndAdvance(hash, ledger, state, input) {
    const appended = appendTrace(hash, ledger, input);
    const advanced = advanceAnchor(state, input.atEpochSeconds);
    return {
        ledger: appended.ledger,
        state: { ...advanced, entryCount: appended.ledger.length, chainHead: appended.entry.entryHash },
    };
}
const NO_ROLLBACK = { rolledBack: false, kind: 'none', atEntry: null, expected: null, found: null };
/**
 * 回滚判定（§2 三招；**只指名、不惩罚、不自动修复**）。
 * 顺序＝① 链断 → ② 时刻回退 → ③ 计数回退 → ④ **链头对不上** → ⑤ 锚在链外（盘被回滚到锚之前）。
 *
 * ⚠️ **顺序是判据的一部分**（`impl-time-trace` 实跑所见，记在报告里）：④ 必须**早于** ⑤。
 * 理由：任何**真**回滚都会同时把"链上最大时刻"拖到锚点之前（⑤ 的判据），若 ⑤ 先跑，
 * ④ 就永远轮不到 ⇒ "账条数没变而链头对不上"这种**局部篡改**会被误报成"整个被回滚到锚之前"
 * （两种处置不同，§2-②）。④ 直接比 `state.chainHead` ↔ 链上末条，是不依赖时刻的**直接完整性核对**。
 */
export function detectRollback(hash, ledger, state) {
    const broken = firstChainBreak(hash, ledger);
    if (broken !== null)
        return broken;
    const rewound = firstTimeRewind(ledger);
    if (rewound !== null)
        return rewound;
    if (state.entryCount > ledger.length) {
        return {
            rolledBack: true,
            kind: 'count-rewind',
            atEntry: ledger.length,
            expected: `账条数 ≥ ${String(state.entryCount)}（只增计数器不回退）`,
            found: String(ledger.length),
        };
    }
    const head = ledger.length === 0 ? GENESIS_CHAIN_HEAD : ledger[ledger.length - 1].entryHash;
    if (head !== state.chainHead) {
        return { rolledBack: true, kind: 'chain-head-mismatch', atEntry: ledger.length - 1, expected: state.chainHead, found: head };
    }
    const lastAt = ledger.length === 0 ? 0 : ledger[ledger.length - 1].atEpochSeconds;
    if (lastAt < state.lastAppliedAnchorAt) {
        return {
            rolledBack: true,
            kind: 'anchor-beyond-chain',
            atEntry: ledger.length,
            expected: `链上最大时刻 ≥ 锚点 ${String(state.lastAppliedAnchorAt)}`,
            found: String(lastAt),
        };
    }
    return NO_ROLLBACK;
}
/** 从链头顺序重算，逐步比 `entryHash`（§2-①「怎么检测」逐字：链在第 k 条断 ⇒ 指名第 k 条之后）。 */ function firstChainBreak(hash, ledger) {
    let previous = GENESIS_CHAIN_HEAD;
    for (let index = 0; index < ledger.length; index += 1) {
        const entry = ledger[index];
        const expected = entryHashOf(hash, entry, previous);
        if (entry.entryHash !== expected || entry.prevFingerprint !== previous) {
            return {
                rolledBack: true,
                kind: 'chain-break',
                atEntry: index,
                expected,
                found: entry.entryHash,
            };
        }
        previous = entry.entryHash;
    }
    return null;
}
/** 时刻回退：某条 `at` 小于它**前一条**（铁则 4：倒流不得静默）。 */
function firstTimeRewind(ledger) {
    for (let index = 1; index < ledger.length; index += 1) {
        const previous = ledger[index - 1].atEpochSeconds;
        const current = ledger[index].atEpochSeconds;
        if (current < previous) {
            return {
                rolledBack: true,
                kind: 'time-rewind',
                atEntry: index,
                expected: `≥ ${String(previous)}（时刻只增）`,
                found: String(current),
            };
        }
    }
    return null;
}
/* ══════════════════════════════════════════════════════════════════════════════════════════════
 * 〔H39·FD·D-4〕**产品写入链**：只增件的读／写（本段仍零 import，写口由装配层注入）
 * ══════════════════════════════════════════════════════════════════════════════════════════════ */
/** 只增件的文件名（**只给名字**：目录由装配层按注入的落点给，本件不自行拼绝对路径）。 */
export const TIME_TRACE_FILE_NAME = 'time-trace.jsonl';
const isRecordValue = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
/** 行的形状守卫：五键齐全、类型对；不合 ⇒ 抛并点名**第几行**（不静默跳过，也不补默认值）。 */
function entryOfLine(line, lineNumber, file) {
    let parsed;
    try {
        parsed = JSON.parse(line);
    }
    catch (error) {
        throw new Error(`时间贯穿账本第 ${String(lineNumber)} 行不是合法 JSON（${file}）：${error instanceof Error ? error.message : String(error)}`);
    }
    if (!isRecordValue(parsed))
        throw new Error(`时间贯穿账本第 ${String(lineNumber)} 行不是对象（${file}）`);
    const keys = Object.keys(parsed).sort().join(',');
    if (keys !== 'actor,atEpochSeconds,entryHash,prevFingerprint,source') {
        throw new Error(`时间贯穿账本第 ${String(lineNumber)} 行键不符（应为 actor/atEpochSeconds/entryHash/prevFingerprint/source）：${keys}（${file}）`);
    }
    const at = parsed['atEpochSeconds'];
    if (!Number.isFinite(at) || at <= 0)
        throw new Error(`时间贯穿账本第 ${String(lineNumber)} 行 atEpochSeconds 非法（${file}）：${JSON.stringify(at)}`);
    for (const key of ['source', 'actor', 'prevFingerprint', 'entryHash']) {
        const value = parsed[key];
        if (typeof value !== 'string' || value === '')
            throw new Error(`时间贯穿账本第 ${String(lineNumber)} 行 ${key} 不是非空串（${file}）：${JSON.stringify(value)}`);
    }
    if (!(parsed['actor'] === '使用者' || parsed['actor'] === '宿主' || parsed['actor'] === '系统')) {
        throw new Error(`时间贯穿账本第 ${String(lineNumber)} 行 actor 不在「使用者／宿主／系统」（${file}）：${JSON.stringify(parsed['actor'])}`);
    }
    return {
        atEpochSeconds: at,
        source: parsed['source'],
        actor: parsed['actor'],
        prevFingerprint: parsed['prevFingerprint'],
        entryHash: parsed['entryHash'],
    };
}
/** 解析整份账本（一行一条；尾行空串＝正常收尾，中间空行算坏行 ⇒ 抛）。 */
export function parseTimeTraceLedger(text, file) {
    if (text === '')
        return emptyTraceLedger();
    const lines = text.split('\n');
    const out = [];
    for (let index = 0; index < lines.length; index += 1) {
        const raw = lines[index];
        if (raw === '') {
            if (index === lines.length - 1)
                break;
            throw new Error(`时间贯穿账本第 ${String(index + 1)} 行为空（中间不该出现空行）：${file}`);
        }
        out.push(entryOfLine(raw, index + 1, file));
    }
    return out;
}
/**
 * **账本 → 状态**（锚点＝链上最大时刻、条数＝条数、链头＝末条指纹）。
 * 空账本 ⇒ `null`：**不发明 0 充当「没有时刻」**（同 `createTraceState` 的口径）。
 */
export function stateOfLedger(ledger) {
    if (ledger.length === 0)
        return null;
    let anchor = ledger[0].atEpochSeconds;
    for (const entry of ledger)
        if (entry.atEpochSeconds > anchor)
            anchor = entry.atEpochSeconds;
    const head = ledger[ledger.length - 1].entryHash;
    return { lastAppliedAnchorAt: anchor, entryCount: ledger.length, chainHead: head };
}
/**
 * **把一条真实时刻追加进只增件**（产品路径的唯一写点）。
 *
 * - 读旧账（注入的 `sink.readText`）→ 校验 → 算 `prevFingerprint`／`entryHash`（{@link appendAndAdvance}）→ 追加一行；
 * - 倒流的时刻**照原样记下**（`rewound=true`），锚点**不推进**（`advanceAnchor` 的「只增」语义）；
 * - 写失败原样抛（调用方决定：`core/main.ts` 在 `pump` 里抛 ⇒ 本条信号 `stopped='error'`、游标不前移）。
 */
export function sealTimeTrace(input) {
    assertValidAt(input.atEpochSeconds);
    if (input.source === '')
        throw new Error('写入口 id 不得为空（处处留痕：必须说明谁写）');
    const text = input.sink.readText(input.file);
    const ledger = parseTimeTraceLedger(text ?? '', input.file);
    const previous = stateOfLedger(ledger);
    // 空账本：以本条时刻为起始锚点（**不填 0**；`createTraceState` 也不许非正数）
    const base = previous ?? createTraceState(input.atEpochSeconds);
    const rewound = input.atEpochSeconds < base.lastAppliedAnchorAt;
    const merged = appendAndAdvance(input.hash, ledger, base, {
        atEpochSeconds: input.atEpochSeconds,
        source: input.source,
        actor: input.actor,
    });
    input.sink.appendText(input.file, `${JSON.stringify(merged.ledger[merged.ledger.length - 1])}\n`);
    return { state: merged.state, entry: merged.ledger[merged.ledger.length - 1], rewound };
}
/** **读侧**：解析账本、算出状态、跑回滚判定（只指名、不惩罚）。空账本 ⇒ `state`／`verdict` 为 `null`。 */
export function readTimeTrace(input) {
    const text = input.sink.readText(input.file);
    const ledger = parseTimeTraceLedger(text ?? '', input.file);
    const state = stateOfLedger(ledger);
    return { ledger, state, verdict: state === null ? null : detectRollback(input.hash, ledger, state) };
}
//# sourceMappingURL=time-trace.js.map