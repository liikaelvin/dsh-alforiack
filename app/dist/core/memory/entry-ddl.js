/**
 * core/memory/entry-ddl.ts —— 〔R70·wire〕**条目级遗忘 DDL：算 ＋ 扫**
 *
 * ## 为什么有这个件
 * `team/spec-forgetting-ddl.md` 的四档（1 小时／1 个时段／5 天／30 天）在代码里已经有两件：
 * `forget-ddl.ts:forgetDdlOf`（定档表）与 `association-rank.ts:forgetDdlOfEntry`（关联级 → 档位，纯函数）。
 * 但 `forgetDdlOfEntry` 一直 **0 调用点**，`app/data/forget-ddl.json` 只是张表：条目落桩后**没有人给它算过期时刻**，
 * 更没有人在到点时把它删掉。本件把这两步落成纯函数，接线（取料口／写口／时钟）在
 * `adapters/topic-store-file.ts`：
 * ```
 * 算：landedEntryDdlOf(...)      ⇒ expiresAt = 落桩时刻 + ttlMs（ttl 由 forgetDdlOfEntry 给，不改算式）
 *     assignEntryDdl(store, ...) ⇒ 给**还没算过**的条目逐条落 ddl（已在的**一律不动**，不续命）
 * 扫：sweepExpiredEntries(store, now) ⇒ 删 ddl.expiresAt <= now 的条目（真删，不是打标记）
 * ```
 *
 * ## 四档与判据（一个字都不改，全部转交既有纯函数）
 * ```
 * 同桩（桩 ∈ 核心线）   ⇒ 30 天     同面 ⇒ 5 天     异面 ⇒ 1 个时段
 * 无桩（太泛／不成条）   ⇒ 1 小时     ties 压过关联级（ties=1 ⇒ 1 个时段；ties≥2 ⇒ 1 小时）
 * ```
 * 档位与 `why`（为什么这档）逐字来自 `forgetDdlOfEntry` 返回的 `ddl.rowId`／`ddl.label`／`ddl.basis`
 * 与 `association-rank.ts` 的 `basis`（同桩／同面／异面／无桩）：本件**不重写**任何一条规则。
 *
 * ## 纪律
 * - 纯函数：不读盘／不读时钟／不用随机；`now` 由调用方给（`store`／`at` 一律 epoch 毫秒）。
 * - **缺表即抛，不兜底**：`pegTable` 或 `ddlTable` 没给（空／`null`）⇒ 抛并点名字段，**绝不**退回「1 小时」默认。
 * - **不续命**：已有 `ddl` 的条目在 `assignEntryDdl` 里原样保留（重算会每次整理都往后推，等于永不遗忘）。
 * - **只删条目**：`sweepExpiredEntries` 不动桩结点、不动摘要以外的字段、不动信念本体；
 *   被核心集引用的条目**不阻断删除**（给读数），核心集的 `entryIds` 里那几条派生读数一并摘掉
 *   （`topic-store.ts:toDiskShape` 会拒绝「核心集引用库外条目」，不摘就写不出去），按 `setCore` 重算 `pegIds`。
 */
import { forgetDdlOfEntry } from './association-rank.js';
import { tidyEntryIdentityOf } from './topic-agent.js';
import { coreOf, entryIdOf, setCore } from './topic-store.js';
function fail(message) {
    throw new Error(`[memory] entry-ddl: ${message}`);
}
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
function requirePegTable(raw) {
    if (raw === undefined || raw === null) {
        fail('算条目 DDL 需要桩表 pegTable（topic-agent.ts:loadTidyPegTable() 的产物）——'
            + '本件不猜面、不默认无桩；置空即抛');
    }
    if (!isRecord(raw) || !(raw.byId instanceof Map)) {
        fail(`算条目 DDL 的 pegTable 形状不对（需要 byId(Map) 与 pegs(数组)）：${JSON.stringify(raw)}`);
    }
    return raw;
}
function requireDdlTable(raw) {
    // 负控制（R70 ④）：定档表置空**必须抛并点名**，不许退回「1 小时」默认。
    if (raw === undefined || raw === null) {
        fail('算条目 DDL 需要定档表 ddlTable（forget-ddl.ts:loadForgetDdlTable() 的产物）——'
            + '置空即抛，不默认最短档 1 小时；缺表说明取料口没接上，不是「这条记忆太泛」');
    }
    if (!isRecord(raw) || !Array.isArray(raw.tiers)) {
        fail(`算条目 DDL 的 ddlTable 形状不对（需要 forget-ddl.ts:loadForgetDdlTable() 的产物）：${JSON.stringify(raw)}`);
    }
    return raw;
}
/** 关联级／泛化程度 → 「为什么这档」那一句（档名与依据全部来自定档读数，不另写一套）。 */
function whyOf(reading, ties) {
    const byRank = reading.rank === 'infinity' ? null : `关联级 ${String(reading.rank)}（${reading.basis}）`;
    const generalization = reading.generalization === 0
        ? `具体（ties=${String(ties)}）`
        : reading.generalization === 3
            ? '无桩（太泛，最短档）'
            : reading.generalization === 1
                ? `泛化+1（ties=${String(ties)}，压过关联级）`
                : `泛化+2（ties=${String(ties)}，压过关联级）`;
    const head = byRank === null ? generalization : `${generalization}·${byRank}`;
    return `${head} ⇒ ${reading.ddl.label}（定档行 ${reading.ddl.rowId}；依据 ${reading.ddl.basis}）`;
}
/**
 * **一条落桩条目的 DDL**（纯函数）：`expiresAt = landedAt + ttlMs`，`ttlMs` 由
 * `association-rank.ts:forgetDdlOfEntry` 按「关联级 ＋ ties」定（四档不改判据、不改算式）。
 *
 * @throws 缺 `pegTable`／`ddlTable` ⇒ 抛并点名字段；桩 id 不在桩表 ⇒ 由 `forgetDdlOfEntry` 抛（不猜面）。
 */
export function landedEntryDdlOf(request) {
    if (!isRecord(request))
        fail(`landedEntryDdlOf 入参须为对象：${JSON.stringify(request)}`);
    const pegTable = requirePegTable(request.pegTable);
    const ddlTable = requireDdlTable(request.ddlTable);
    if (typeof request.landedAt !== 'number' || !Number.isFinite(request.landedAt)) {
        fail(`landedEntryDdlOf.landedAt 须为有限数（epoch 毫秒）：${JSON.stringify(request.landedAt)}`);
    }
    if (!isRecord(request.core) || !Array.isArray(request.core.pegIds)) {
        fail(`landedEntryDdlOf.core 须为核心集（含 pegIds）：${JSON.stringify(request.core)}`);
    }
    const reading = forgetDdlOfEntry({ peg: request.peg ?? null, ties: request.ties, core: request.core }, pegTable, ddlTable);
    const ddl = Object.freeze({
        expiresAt: request.landedAt + reading.ddl.ttlMs,
        ttlMs: reading.ddl.ttlMs,
        tierId: reading.ddl.tierId,
        tierLabel: reading.ddl.label,
        why: whyOf(reading, request.ties),
    });
    return Object.freeze({ ddl, reading });
}
function rowOf(entryId, peg, ties, ddl) {
    return Object.freeze({
        entryId,
        peg,
        ties,
        expiresAt: ddl.expiresAt,
        ttlMs: ddl.ttlMs,
        tierId: ddl.tierId,
        tierLabel: ddl.tierLabel,
        why: ddl.why,
    });
}
/**
 * **给库里的条目补算 DDL**（纯函数）：逐条走 `landedEntryDdlOf`，**只补 `ddl` 缺席的条目**。
 *
 * - 已有 `ddl` ⇒ 原样保留（`kept` 计数）：重算会把寿命一直往后推 ⇒ 永不遗忘，那是错的；
 * - 桩条目按自己的 `ties` 与所属桩算；未成条池的条目**无桩** ⇒ 走「太泛」最短档（1 小时）；
 * - 什么都不补 ⇒ 原样返回入参库（逐字节稳定：重跑同一批结果不动盘上任何一个字节）。
 *
 * @throws 缺 `pegTable`／`ddlTable`／`now` 非法 ⇒ 抛并点名字段（不兜底）。
 */
export function assignEntryDdl(request) {
    if (!isRecord(request))
        fail(`assignEntryDdl 入参须为对象：${JSON.stringify(request)}`);
    const pegTable = requirePegTable(request.pegTable);
    const ddlTable = requireDdlTable(request.ddlTable);
    if (typeof request.now !== 'number' || !Number.isFinite(request.now)) {
        fail(`assignEntryDdl.now 须为有限数（epoch 毫秒）：${JSON.stringify(request.now)}`);
    }
    const store = request.store;
    if (!isRecord(store) || !Array.isArray(store.pegs))
        fail(`assignEntryDdl.store 须为库（含 pegs）：${JSON.stringify(store)}`);
    if (!isRecord(store.unpegged) || !Array.isArray(store.unpegged.items)) {
        fail(`assignEntryDdl.store 缺 unpegged.items：${JSON.stringify(store.unpegged)}`);
    }
    const typed = store;
    const core = request.core ?? coreOf(typed, 'assignEntryDdl');
    const readings = [];
    let kept = 0;
    let total = 0;
    const pegs = typed.pegs.map((node, nodeIndex) => {
        if (!isRecord(node) || typeof node.peg !== 'string' || !Array.isArray(node.entries)) {
            fail(`assignEntryDdl.store.pegs[${String(nodeIndex)}] 形状不对：${JSON.stringify(node)}`);
        }
        const entries = node.entries.map((entry) => {
            total += 1;
            if (entry.ddl !== undefined) {
                kept += 1;
                return entry;
            }
            const landed = landedEntryDdlOf({
                peg: node.peg,
                ties: entry.ties,
                landedAt: request.now,
                core,
                pegTable,
                ddlTable,
            });
            readings.push(rowOf(entryIdOf(node.peg, entry), node.peg, entry.ties, landed.ddl));
            return Object.freeze({ ...entry, ddl: landed.ddl });
        });
        return Object.freeze({ ...node, entries: Object.freeze(entries) });
    });
    const items = typed.unpegged.items.map((item) => {
        total += 1;
        if (item.ddl !== undefined) {
            kept += 1;
            return item;
        }
        const landed = landedEntryDdlOf({
            peg: '',
            ties: 0,
            landedAt: request.now,
            core,
            pegTable,
            ddlTable,
        });
        readings.push(rowOf(tidyEntryIdentityOf({ segmentId: item.segmentId, sentences: item.sentences }), '', 0, landed.ddl));
        return Object.freeze({ ...item, ddl: landed.ddl });
    });
    const changed = readings.length > 0;
    const next = changed
        ? Object.freeze({
            ...typed,
            pegs: Object.freeze(pegs),
            unpegged: Object.freeze({ items: Object.freeze(items), expireAt: typed.unpegged.expireAt }),
        })
        : typed;
    return Object.freeze({
        assigned: readings.length,
        kept,
        entries: total,
        readings: Object.freeze(readings),
        changed,
        store: next,
    });
}
function creedIdsSupporting(store, entryId) {
    const creeds = store.creeds;
    if (creeds === undefined || !Array.isArray(creeds.items))
        return Object.freeze([]);
    const ids = [];
    for (const item of creeds.items) {
        if (!Array.isArray(item.supports))
            continue;
        if (item.supports.includes(entryId))
            ids.push(item.id);
    }
    return Object.freeze(ids);
}
/**
 * **扫除到期条目**（纯函数）：`ddl.expiresAt <= now` ⇒ 从库里**真删**（条目不再存在，不是打标记）。
 *
 * - 只删条目：桩结点、桩上的其它条目、太泛池、原始记录、信念本体一概不动；
 * - 没有 `ddl` 的条目**不删**（还没算过，不是「已经到期」）；
 * - 被核心集引用的条目**照样删**（遗忘是判据，不因被引用而豁免），删除读数里 `coreReferenced:true` ＋ `creedIds`；
 *   核心集的 `entryIds` 里那几条派生读数同时摘掉（不摘就写不出去：`toDiskShape` 拒绝引用库外条目），
 *   `pegIds` 按 `topic-store.ts:setCore` 重算；**信念本体（creeds）一字不动**——下一轮 `promoteCore`
 *   会按 `creed.supports` 重新派生核心条目（这是「保留引用」的写明策略）；
 * - 幂等：同一 `now` 连跑两次，第二次 `deletedCount=0`、`changed=false`。
 */
export function sweepExpiredEntries(request) {
    if (!isRecord(request))
        fail(`sweepExpiredEntries 入参须为对象：${JSON.stringify(request)}`);
    const { store, now } = request;
    if (!isRecord(store) || !Array.isArray(store.pegs))
        fail(`sweepExpiredEntries.store 须为库（含 pegs）：${JSON.stringify(store)}`);
    if (!isRecord(store.unpegged) || !Array.isArray(store.unpegged.items)) {
        fail(`sweepExpiredEntries.store 缺 unpegged.items：${JSON.stringify(store.unpegged)}`);
    }
    if (typeof now !== 'number' || !Number.isFinite(now)) {
        fail(`sweepExpiredEntries.now 须为有限数（epoch 毫秒）：${JSON.stringify(now)}`);
    }
    const core = coreOf(store, 'sweepExpiredEntries');
    const coreIdSet = new Set(core.entryIds);
    const deleted = [];
    let keptCount = 0;
    const note = (ddl, entryId, peg, bucket) => {
        deleted.push(Object.freeze({
            entryId,
            peg,
            bucket,
            expiresAt: ddl.expiresAt,
            ttlMs: ddl.ttlMs,
            tierId: ddl.tierId,
            tierLabel: ddl.tierLabel,
            why: ddl.why,
            coreReferenced: coreIdSet.has(entryId),
            creedIds: creedIdsSupporting(store, entryId),
        }));
    };
    const pegs = store.pegs.map((node) => {
        const entries = [];
        for (const entry of node.entries) {
            const ddl = entry.ddl;
            if (ddl !== undefined && ddl.expiresAt <= now) {
                note(ddl, entryIdOf(node.peg, entry), node.peg, 'peg');
                continue;
            }
            keptCount += 1;
            entries.push(entry);
        }
        return Object.freeze({ ...node, entries: Object.freeze(entries) });
    });
    const items = [];
    for (const item of store.unpegged.items) {
        const ddl = item.ddl;
        if (ddl !== undefined && ddl.expiresAt <= now) {
            note(ddl, tidyEntryIdentityOf({ segmentId: item.segmentId, sentences: item.sentences }), '', 'unpegged');
            continue;
        }
        keptCount += 1;
        items.push(item);
    }
    if (deleted.length === 0) {
        return Object.freeze({
            store,
            deleted: Object.freeze([]),
            deletedCount: 0,
            keptCount,
            corePrunedEntryIds: Object.freeze([]),
            coreChanged: false,
            changed: false,
        });
    }
    const deletedIds = new Set(deleted.map((row) => row.entryId));
    const remainingEntryIds = core.entryIds.filter((entryId) => !deletedIds.has(entryId));
    const corePrunedEntryIds = Object.freeze(core.entryIds.filter((entryId) => deletedIds.has(entryId)));
    const swept = Object.freeze({
        ...store,
        pegs: Object.freeze(pegs),
        unpegged: Object.freeze({ items: Object.freeze(items), expireAt: store.unpegged.expireAt }),
    });
    // 核心集引用了被删条目 ⇒ 摘掉那几条派生读数（信念本体不动；`setCore` 会按剩下的条目重算 pegIds）。
    const next = corePrunedEntryIds.length === 0
        ? swept
        : setCore(swept, remainingEntryIds, now, { creedIds: core.creedIds, source: 'sweepExpiredEntries' });
    return Object.freeze({
        store: next,
        deleted: Object.freeze(deleted),
        deletedCount: deleted.length,
        keptCount,
        corePrunedEntryIds,
        coreChanged: corePrunedEntryIds.length > 0,
        changed: true,
    });
}
//# sourceMappingURL=entry-ddl.js.map