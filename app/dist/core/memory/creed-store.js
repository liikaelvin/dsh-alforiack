/**
 * core/memory/creed-store.ts —— 〔H316〕**计票 → 立住／猜想 → 改写 → 升核心（纯函数，零 I/O）**
 *
 * ## 口径
 * `team/spec-creed-induction.md` §二④ §四 §五 §六：
 * ```
 * ④ 计票   支持 > 反对 ⇒ 立住，since = 征兆那一刻
 *          否则落选，记成「一次猜想」（留档，等下次再被推荐）
 * §五  creed { id, peg, claim, supports[], counters[], status, since, omen{kind,at,segmentId}, history[] }
 * §六  升核心：supports − counters ≥ 5 且 counters = 0 且 now − since ≥ 30 天 ⇒ 信念本体进 core.creedIds（≤5），
 *      撑住它的条目进 core.entryIds（兼容旧路径），其桩成为核心线；超 5 条 ⇒ 报错，不静默截断
 * 〔H317〕普适性：选举同时判「这句断言是一条规律，还是某一次的事」；判成某一次的事 ⇒ 整条 creed 不立，
 *      记「一次猜想」并写 reason='非规律'（计票结果照常留档）。
 * 〔R61b〕**核心信念＝面内选举**（所有者裁定逐字「不用管了：直接对应母题产生。12 条，也就不存在核心信念的缺失，
 *      只会产生看法的改变。这个改变要留痕就是了」「每个面一条，面内选举」）：
 *      核心位置＝15 个母题面（`app/data/motifs.json` 的 F01–F15），**每面 1 条**；`coreMax=5` 取消。
 *      面内选举的判据与程序在 `creed-face.ts`（本件只留数据结构与状态），换核时旧核转 `superseded`
 *      （不删），并写一条 `successions` 沿革记录。
 * ```
 * 同桩已有 standing 的 creed 时的三条（§四逐字）：
 * ```
 * 新事实支持 ⇒ 追加 supports
 * 新事实反对 ⇒ counters 追加，counters > 0 时 status = challenged
 * 新推荐出不同断言 ⇒ 旧 creed 进 history（改写），不并存
 * ```
 *
 * ## 两个池
 * ```
 * items   立住的（standing／challenged）与改写作废的（retired）信念，一桩最多一条非 retired
 * guesses 落选的「一次猜想」{peg, claim, votes, at}：留档，等下次再被推荐（不参与升核心、不进检索）
 * ```
 * 「不并存」的判法是**一桩最多一条 standing／challenged**；改写时旧记录落 `status:'retired'`（留痕，不删），
 * 同时在新 creed 的 `history` 里记一条 `{claim: 旧断言, changedAt, why}`（规格 §五 的 `history` 段就为这个）。
 *
 * ## 纪律
 * - 纯函数：不读文件／环境／时钟／随机；`now` 一律由调用方给。入参不动，返回冻结新对象。
 * - 不兜底：形状不对／同桩两条 standing／id 重复 ⇒ 抛并点名（不静默取第一条）。
 * - 不设门槛：一句话也能立（票数只看支持〉反对），本件不查「该桩下有几条事实」。
 */
import { CREED_GENERALITIES, CREED_VOTES } from './creed-elect.js';
function fail(message) {
    throw new Error(`[memory] ${message}`);
}
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
/** 同 `isRecord` 但**不作类型收窄**（给「入参已是具体类型、只想判一下形状」的地方用）。 */
const isRecordValue = (value) => isRecord(value);
/** 同 `Array.isArray` 但**不作类型收窄**（收窄成 `any[]` 会把后面的元素类型冲掉）。 */
const isArrayValue = (value) => Array.isArray(value);
/** 信念的状态（规格 §五逐字三个值 ＋〔R61b〕换核后的 `superseded`）。 */
export const CREED_STATUSES = Object.freeze(['standing', 'challenged', 'retired', 'superseded']);
/**
 * 〔R61b〕**这条信念还在场上吗**：`retired`（改写作废）与 `superseded`（换核让位）都不在。
 * 「一桩最多一条在场上」与「够格候选」都按这条判。
 */
export function isAliveStatus(status) {
    return status !== 'retired' && status !== 'superseded';
}
/** 空池（新库／旧库迁移的落点：没有信念＝空池，不是编造一条）。 */
export function emptyCreedPool() {
    return Object.freeze({ items: Object.freeze([]), guesses: Object.freeze([]), updatedAt: 0 });
}
/** creed 的 id（`creed:<桩>#<序号>`；序号＝该桩上已有记录数＋1，撞号往后顺延）。 */
export function creedIdOf(peg, seq) {
    if (typeof peg !== 'string' || peg === '')
        fail(`creedIdOf.peg 须为非空串：${JSON.stringify(peg)}`);
    if (!Number.isInteger(seq) || seq < 1)
        fail(`creedIdOf.seq 须为 ≥1 的整数：${JSON.stringify(seq)}`);
    return `creed:${peg}#${String(seq)}`;
}
/** **计票**（纯函数）：支持／反对／无关三堆 id；同一 id 重复投票 ⇒ 抛（票面不唯一时不猜）。 */
export function tallyVotes(votes) {
    if (!Array.isArray(votes))
        fail(`tallyVotes 入参须为数组：${JSON.stringify(votes)}`);
    const supports = [];
    const counters = [];
    const irrelevant = [];
    const seen = new Set();
    votes.forEach((vote, index) => {
        if (!isRecord(vote) || typeof vote.id !== 'string' || vote.id === '') {
            fail(`votes[${String(index)}] 须为 {id, vote}：${JSON.stringify(vote)}`);
        }
        if (!CREED_VOTES.includes(String(vote.vote))) {
            fail(`votes[${String(index)}].vote 须取自 ${CREED_VOTES.join('／')}：${JSON.stringify(vote.vote)}`);
        }
        if (seen.has(vote.id))
            fail(`同一个条目投了两票：${JSON.stringify(vote.id)}（不猜哪一票算）`);
        seen.add(vote.id);
        const target = vote.vote === '支持' ? supports : vote.vote === '反对' ? counters : irrelevant;
        target.push(vote.id);
    });
    return Object.freeze({
        supports: Object.freeze(supports),
        counters: Object.freeze(counters),
        irrelevant: Object.freeze(irrelevant),
    });
}
function unionInOrder(left, right) {
    const out = [...left];
    for (const item of right)
        if (!out.includes(item))
            out.push(item);
    return Object.freeze(out);
}
/** 该桩上非 retired／superseded 的那一条（一桩最多一条；多了就是坏数据 ⇒ 抛）。 */
export function creedOf(pool, peg) {
    if (!isRecord(pool) || !Array.isArray(pool.items))
        fail(`creedOf.pool 须为 creed 池：${JSON.stringify(pool)}`);
    const alive = pool.items.filter((item) => item.peg === peg && isAliveStatus(item.status));
    if (alive.length > 1) {
        fail(`同一桩上有 ${String(alive.length)} 条未作废的信念（${alive.map((item) => item.id).join('、')}）`
            + '——一桩只许一条 standing／challenged（规格 §四「不并存」），本件不猜用哪条');
    }
    return alive[0];
}
function requireClaim(claim) {
    if (typeof claim !== 'string')
        fail(`claim 须为字符串：${JSON.stringify(claim)}`);
    const text = claim.trim();
    if (text === '')
        fail('claim 为空串（空串＝没有断言，不该走到计票；请先判 recommendClaim 的 status）');
    return text;
}
/**
 * **计票与落库**（纯函数）：支持 > 反对 ⇒ 立住（since ＝ 征兆那一刻）；否则记一次猜想。
 *
 * 三种既有 creed 的处置（规格 §四）：
 * - 同桩同断言 ⇒ 追加 supports／counters（并集保序），counters > 0 ⇒ `challenged`；
 * - 同桩不同断言 ⇒ 旧 creed 落 `retired`，新 creed 的 `history` 记一条改写；
 * - 同桩无 creed ⇒ 新建。
 * 落选（支持 ≤ 反对，或普适性判成「某一次的事」）时**不动**既有 creed，只把这次猜想留档
 * （失败的猜想推翻不了已立住的信念）。两种落选的原因分开记：`reason='非规律'`／计票落选留空。
 */
export function applyElection(pool, request) {
    if (!isRecord(pool) || !Array.isArray(pool.items) || !Array.isArray(pool.guesses)) {
        fail(`applyElection.pool 须为 creed 池：${JSON.stringify(pool)}`);
    }
    if (!isRecord(request))
        fail(`applyElection.request 须为对象：${JSON.stringify(request)}`);
    const peg = request.peg;
    if (typeof peg !== 'string' || peg === '')
        fail(`applyElection.peg 须为非空串：${JSON.stringify(peg)}`);
    const claim = requireClaim(request.claim);
    const now = request.now;
    if (typeof now !== 'number' || !Number.isFinite(now))
        fail(`applyElection.now 须为有限数：${JSON.stringify(now)}`);
    if (!isRecord(request.omen) || typeof request.omen.at !== 'number' || typeof request.omen.segmentId !== 'string'
        || !['情绪冲击', '表态', '对方强情绪'].includes(String(request.omen.kind))) {
        fail(`applyElection.omen 须为 {kind, at, segmentId}：${JSON.stringify(request.omen)}`);
    }
    if (!CREED_GENERALITIES.includes(String(request.generality))) {
        fail(`applyElection.generality 须取自 ${CREED_GENERALITIES.join('／')}：${JSON.stringify(request.generality)}`);
    }
    const tally = tallyVotes(request.votes);
    // ④ 计票：支持 > 反对 ⇒ 立住；否则记一次猜想。
    // 〔H317〕普适性先判：断言说的是「某一次的事」⇒ 整条 creed 不立，记「一次猜想」并写 reason='非规律'
    //（计票结果照常留在 guesses 里，便于核查「是票不够，还是这句压根不是规律」）。
    const notGeneral = request.generality === '某一次的事';
    if (notGeneral || tally.supports.length <= tally.counters.length) {
        const guess = Object.freeze({
            peg,
            claim,
            votes: Object.freeze([...request.votes]),
            at: now,
            ...(notGeneral ? { reason: '非规律' } : {}),
        });
        return Object.freeze({
            pool: Object.freeze({
                items: pool.items,
                guesses: Object.freeze([...pool.guesses, guess]),
                updatedAt: now,
            }),
            reading: Object.freeze({
                status: 'guess', tally, creedId: null, reason: notGeneral ? '非规律' : '计票',
                rewritten: false, retiredId: null,
            }),
        });
    }
    const current = creedOf(pool, peg);
    const omen = Object.freeze({
        kind: request.omen.kind, at: request.omen.at, segmentId: request.omen.segmentId,
    });
    if (current !== undefined && current.claim === claim) {
        const supports = unionInOrder(current.supports, tally.supports);
        const counters = unionInOrder(current.counters, tally.counters);
        const status = counters.length > 0 ? 'challenged' : 'standing';
        const updated = Object.freeze({
            id: current.id, peg, claim: current.claim, supports, counters, status,
            since: current.since, omen: current.omen, history: current.history,
        });
        return Object.freeze({
            pool: Object.freeze({
                items: Object.freeze(pool.items.map((item) => (item.id === current.id ? updated : item))),
                guesses: pool.guesses,
                updatedAt: now,
            }),
            reading: Object.freeze({
                status: 'standing', tally, creedId: current.id, reason: null, rewritten: false, retiredId: null,
            }),
        });
    }
    const seq = pool.items.filter((item) => item.peg === peg).length + 1;
    let id = creedIdOf(peg, seq);
    while (pool.items.some((item) => item.id === id))
        id = creedIdOf(peg, seq + pool.items.length);
    const history = current === undefined
        ? []
        : [...current.history, Object.freeze({
                claim: current.claim,
                changedAt: now,
                why: '新推荐出不同断言 ⇒ 旧断言进 history（改写），不并存',
            })];
    const created = Object.freeze({
        id,
        peg,
        claim,
        supports: tally.supports,
        counters: tally.counters,
        status: tally.counters.length > 0 ? 'challenged' : 'standing',
        since: omen.at,
        omen,
        history: Object.freeze(history),
    });
    const items = current === undefined
        ? [...pool.items, created]
        : [...pool.items.map((item) => (item.id === current.id
                ? Object.freeze({ ...item, status: 'retired' })
                : item)), created];
    return Object.freeze({
        pool: Object.freeze({ items: Object.freeze(items), guesses: pool.guesses, updatedAt: now }),
        reading: Object.freeze({
            status: 'standing',
            tally,
            creedId: id,
            reason: null,
            rewritten: current !== undefined,
            retiredId: current === undefined ? null : current.id,
        }),
    });
}
/**
 * **后续事实对既有信念的一票**（规格 §四前两条：新事实支持 ⇒ 追加 supports；反对 ⇒ counters 追加并 challenged）。
 *
 * @throws 该桩没有 standing／challenged 的 creed —— 抛（没有信念就谈不上「追加支持」，不静默新建）
 */
export function applyVote(pool, request) {
    if (!isRecord(request))
        fail(`applyVote.request 须为对象：${JSON.stringify(request)}`);
    if (typeof request.entryId !== 'string' || request.entryId === '') {
        fail(`applyVote.entryId 须为非空串：${JSON.stringify(request.entryId)}`);
    }
    if (!CREED_VOTES.includes(request.vote)) {
        fail(`applyVote.vote 须取自 ${CREED_VOTES.join('／')}：${JSON.stringify(request.vote)}`);
    }
    if (typeof request.now !== 'number' || !Number.isFinite(request.now)) {
        fail(`applyVote.now 须为有限数：${JSON.stringify(request.now)}`);
    }
    const current = creedOf(pool, request.peg);
    if (current === undefined) {
        fail(`桩 ${JSON.stringify(request.peg)} 上没有立住的信念，无从追加这一票（${request.entryId}／${request.vote}）`);
    }
    if (request.vote === '无关') {
        return Object.freeze({ pool, creed: current });
    }
    const supports = request.vote === '支持' ? unionInOrder(current.supports, [request.entryId]) : current.supports;
    const counters = request.vote === '反对' ? unionInOrder(current.counters, [request.entryId]) : current.counters;
    const updated = Object.freeze({
        ...current,
        supports,
        counters,
        status: counters.length > 0 ? 'challenged' : 'standing',
    });
    return Object.freeze({
        pool: Object.freeze({
            items: Object.freeze(pool.items.map((item) => (item.id === current.id ? updated : item))),
            guesses: pool.guesses,
            updatedAt: request.now,
        }),
        creed: updated,
    });
}
/**
 * **升核心（面内选举）**〔R61b〕：核心位置＝15 个母题面，每面 `coresPerFace` 条；同面够格的多条按
 * 「supports−counters 高者胜 → counters 少者胜 → since 早者胜」比较，取第一为核。
 *
 * 门槛一行未改（规格 §六）：`supports − counters ≥ 5`、`counters = 0`、`now − since ≥ 30 天`。
 * 实现与逐面读数在 `core/memory/creed-face.ts`（本文件只 re-export，保持旧 import 路径不断链）。
 */
export { promoteCore } from './creed-face.js';
// ─────────────────────────────────────────────────────────────────────────────
// 磁盘形状（`topic-store.ts` v4 起的 `creeds` 段；读写都只在这里做校验，topic-store 只调用）
// ─────────────────────────────────────────────────────────────────────────────
function requireText(value, path) {
    if (typeof value !== 'string' || value === '')
        fail(`字段缺或非空串：${path}＝${JSON.stringify(value)}`);
    return value;
}
function requireTime(value, path) {
    if (typeof value !== 'number' || !Number.isFinite(value))
        fail(`字段缺或非有限数：${path}＝${JSON.stringify(value)}`);
    return value;
}
function requireIds(value, path) {
    if (!Array.isArray(value))
        fail(`字段缺或非数组：${path}＝${JSON.stringify(value)}`);
    const out = [];
    value.forEach((item, index) => {
        const id = requireText(item, `${path}[${String(index)}]`);
        if (out.includes(id))
            fail(`条目 id 重复：${path}[${String(index)}]＝${JSON.stringify(id)}`);
        out.push(id);
    });
    return Object.freeze(out);
}
/** 读一条 creed（磁盘与内存同口径；只抛不修）。 */
function readCreedRecord(raw, path, source, pegIds) {
    if (!isRecord(raw))
        fail(`字段须为对象：${path}（${source}）`);
    const peg = requireText(raw.peg, `${path}.peg`);
    if (pegIds !== undefined && !pegIds.has(peg)) {
        fail(`桩 id 不在 app/data/motifs.json：${path}.peg＝${JSON.stringify(peg)}（${source}）`);
    }
    const status = requireText(raw.status, `${path}.status`);
    if (!CREED_STATUSES.includes(status)) {
        fail(`status 须取自 ${CREED_STATUSES.join('／')}：${path}.status＝${JSON.stringify(status)}（${source}）`);
    }
    if (!isRecord(raw.omen))
        fail(`字段缺或非对象：${path}.omen（${source}）`);
    const kind = requireText(raw.omen.kind, `${path}.omen.kind`);
    if (!['情绪冲击', '表态', '对方强情绪'].includes(kind)) {
        fail(`omen.kind 须取自 情绪冲击／表态／对方强情绪：${path}.omen.kind＝${JSON.stringify(kind)}（${source}）`);
    }
    if (!Array.isArray(raw.history))
        fail(`字段缺或非数组：${path}.history（${source}）`);
    const history = raw.history.map((item, index) => {
        const itemPath = `${path}.history[${String(index)}]`;
        if (!isRecord(item))
            fail(`字段须为对象：${itemPath}（${source}）`);
        return Object.freeze({
            claim: requireText(item.claim, `${itemPath}.claim`),
            changedAt: requireTime(item.changedAt, `${itemPath}.changedAt`),
            why: requireText(item.why, `${itemPath}.why`),
        });
    });
    const supports = requireIds(raw.supports, `${path}.supports`);
    const counters = requireIds(raw.counters, `${path}.counters`);
    for (const id of counters) {
        if (supports.includes(id))
            fail(`同一条目既是支撑又是反例：${path}（${JSON.stringify(id)}，${source}）`);
    }
    return Object.freeze({
        id: requireText(raw.id, `${path}.id`),
        peg,
        claim: requireText(raw.claim, `${path}.claim`),
        supports,
        counters,
        status: status,
        since: requireTime(raw.since, `${path}.since`),
        omen: Object.freeze({
            kind: kind,
            at: requireTime(raw.omen.at, `${path}.omen.at`),
            segmentId: requireText(raw.omen.segmentId, `${path}.omen.segmentId`),
        }),
        history: Object.freeze(history),
        ...readLifecycleFields(raw, path, source),
    });
}
/**
 * 〔H318〕信念生命周期字段的读校验（全部**可选**：旧库没有这些字段 ⇒ 不出现，不是补 0）。
 * `affectionPush` 只校验形状（每维有限数、键非空）；±0.3 的上限归 `creed-growth.ts`（那要读参数件，本件零 I/O）。
 * 〔H319〕`growthAppliedAt` 已删：底色是重算的，没有「已应用」这个状态可读可写。
 * 〔R61b〕`supersededAt`／`supersededBy`：换核让位的留痕（旧核不删，只标状态与让位给谁）。
 */
function readLifecycleFields(raw, path, source) {
    const out = {};
    for (const key of ['lastUsedAt', 'demotedAt', 'supersededAt']) {
        if (raw[key] === undefined)
            continue;
        out[key] = requireTime(raw[key], `${path}.${key}`);
    }
    for (const key of ['growthWhy', 'demotedWhy', 'supersededBy']) {
        if (raw[key] === undefined)
            continue;
        out[key] = requireText(raw[key], `${path}.${key}`);
    }
    if (raw.affectionPush !== undefined) {
        if (!isRecord(raw.affectionPush))
            fail(`字段须为对象：${path}.affectionPush（${source}）`);
        const push = {};
        for (const [dim, value] of Object.entries(raw.affectionPush)) {
            if (dim === '')
                fail(`字段键须为非空串：${path}.affectionPush（${source}）`);
            if (typeof value !== 'number' || !Number.isFinite(value)) {
                fail(`字段须为有限数：${path}.affectionPush.${dim}＝${JSON.stringify(value)}（${source}）`);
            }
            push[dim] = value;
        }
        out.affectionPush = Object.freeze(push);
    }
    return out;
}
/** 〔R61b〕读一条沿革记录（换核的留痕；字段缺／类型不对 ⇒ 抛，不补、不猜）。 */
function readCreedSuccession(raw, path, source) {
    if (!isRecord(raw))
        fail(`字段须为对象：${path}（${source}）`);
    return Object.freeze({
        at: requireTime(raw.at, `${path}.at`),
        face: requireText(raw.face, `${path}.face`),
        oldId: requireText(raw.oldId, `${path}.oldId`),
        oldClaim: requireText(raw.oldClaim, `${path}.oldClaim`),
        oldSupports: requireTime(raw.oldSupports, `${path}.oldSupports`),
        oldCounters: requireTime(raw.oldCounters, `${path}.oldCounters`),
        newId: requireText(raw.newId, `${path}.newId`),
        newClaim: requireText(raw.newClaim, `${path}.newClaim`),
        why: requireText(raw.why, `${path}.why`),
    });
}
/** 读一次猜想。 */
function readCreedGuess(raw, path, source) {
    if (!isRecord(raw))
        fail(`字段须为对象：${path}（${source}）`);
    if (!Array.isArray(raw.votes))
        fail(`字段缺或非数组：${path}.votes（${source}）`);
    const votes = raw.votes.map((vote, index) => {
        const votePath = `${path}.votes[${String(index)}]`;
        if (!isRecord(vote))
            fail(`字段须为对象：${votePath}（${source}）`);
        const kind = requireText(vote.vote, `${votePath}.vote`);
        if (!CREED_VOTES.includes(kind)) {
            fail(`vote 须取自 ${CREED_VOTES.join('／')}：${votePath}.vote＝${JSON.stringify(kind)}（${source}）`);
        }
        return Object.freeze({ id: requireText(vote.id, `${votePath}.id`), vote: kind });
    });
    const reason = raw.reason === undefined ? undefined : requireText(raw.reason, `${path}.reason`);
    return Object.freeze({
        peg: requireText(raw.peg, `${path}.peg`),
        claim: requireText(raw.claim, `${path}.claim`),
        votes: Object.freeze(votes),
        at: requireTime(raw.at, `${path}.at`),
        ...(reason === undefined ? {} : { reason }),
    });
}
/** **读 `creeds` 段**（磁盘 → 池；`topic-store.ts:fromDiskShape` 调用；只抛不修）。 */
export function readCreedPool(raw, source, pegIds) {
    if (!isRecord(raw))
        fail(`字段须为对象：creeds（${source}）`);
    if (!Array.isArray(raw.items))
        fail(`字段缺或非数组：creeds.items（${source}）`);
    if (!Array.isArray(raw.guesses))
        fail(`字段缺或非数组：creeds.guesses（${source}）`);
    const items = raw.items.map((item, index) => readCreedRecord(item, `creeds.items[${String(index)}]`, source, pegIds));
    const ids = new Set();
    for (const item of items) {
        if (ids.has(item.id))
            fail(`creed id 重复：${JSON.stringify(item.id)}（${source}）`);
        ids.add(item.id);
    }
    const alive = new Map();
    for (const item of items) {
        if (!isAliveStatus(item.status))
            continue;
        const seen = alive.get(item.peg);
        if (seen !== undefined) {
            fail(`同一桩上有两条在场上（未作废／未让位）的信念：${seen} 与 ${item.id}（${source}）`
                + '——一桩只许一条 standing／challenged（规格 §四「不并存」）');
        }
        alive.set(item.peg, item.id);
    }
    const guesses = raw.guesses.map((item, index) => readCreedGuess(item, `creeds.guesses[${String(index)}]`, source));
    // 〔R61b〕沿革记录：旧库没有这个键 ⇒ 不出现（不补空数组，免得往旧文件里塞新键）。
    const successions = raw.successions === undefined
        ? undefined
        : (() => {
            if (!Array.isArray(raw.successions))
                fail(`字段须为数组：creeds.successions（${source}）`);
            return Object.freeze(raw.successions.map((item, index) => readCreedSuccession(item, `creeds.successions[${String(index)}]`, source)));
        })();
    return Object.freeze({
        items: Object.freeze(items),
        guesses: Object.freeze(guesses),
        ...(successions === undefined ? {} : { successions }),
        updatedAt: requireTime(raw.updatedAt, `creeds.updatedAt`),
    });
}
/** **写 `creeds` 段**（池 → 磁盘；字段逐项抄，顺序即池的现状）。 */
export function writeCreedPool(pool) {
    if (!isRecordValue(pool) || !isArrayValue(pool.items) || !isArrayValue(pool.guesses)) {
        fail(`writeCreedPool 入参须为 creed 池：${JSON.stringify(pool)}`);
    }
    return Object.freeze({
        items: Object.freeze(pool.items.map((item) => Object.freeze({
            id: item.id,
            peg: item.peg,
            claim: item.claim,
            supports: Object.freeze([...item.supports]),
            counters: Object.freeze([...item.counters]),
            status: item.status,
            since: item.since,
            omen: Object.freeze({ kind: item.omen.kind, at: item.omen.at, segmentId: item.omen.segmentId }),
            history: Object.freeze(item.history.map((entry) => Object.freeze({
                claim: entry.claim, changedAt: entry.changedAt, why: entry.why,
            }))),
            // 〔H318〕生命周期字段：有就写、缺就不写键（旧库读进来再写出去不多个空字段）。
            ...(item.lastUsedAt === undefined ? {} : { lastUsedAt: item.lastUsedAt }),
            ...(item.affectionPush === undefined ? {} : { affectionPush: Object.freeze({ ...item.affectionPush }) }),
            ...(item.growthWhy === undefined ? {} : { growthWhy: item.growthWhy }),
            ...(item.demotedAt === undefined ? {} : { demotedAt: item.demotedAt }),
            ...(item.demotedWhy === undefined ? {} : { demotedWhy: item.demotedWhy }),
            // 〔R61b〕换核让位：有就写、缺就不写键（没换过核的信念不带这两个键）。
            ...(item.supersededAt === undefined ? {} : { supersededAt: item.supersededAt }),
            ...(item.supersededBy === undefined ? {} : { supersededBy: item.supersededBy }),
        }))),
        guesses: Object.freeze(pool.guesses.map((guess) => Object.freeze({
            peg: guess.peg,
            claim: guess.claim,
            votes: Object.freeze(guess.votes.map((vote) => Object.freeze({ id: vote.id, vote: vote.vote }))),
            at: guess.at,
            ...(guess.reason === undefined ? {} : { reason: guess.reason }),
        }))),
        // 〔R61b〕沿革记录：有就写、缺就不写键（旧池没有这个键 ⇒ 写出去也不多个空数组）。
        ...(pool.successions === undefined
            ? {}
            : {
                successions: Object.freeze(pool.successions.map((item) => Object.freeze({
                    at: item.at,
                    face: item.face,
                    oldId: item.oldId,
                    oldClaim: item.oldClaim,
                    oldSupports: item.oldSupports,
                    oldCounters: item.oldCounters,
                    newId: item.newId,
                    newClaim: item.newClaim,
                    why: item.why,
                }))),
            }),
        updatedAt: pool.updatedAt,
    });
}
//# sourceMappingURL=creed-store.js.map