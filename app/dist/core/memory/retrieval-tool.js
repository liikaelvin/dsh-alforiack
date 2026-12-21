/**
 * core/memory/retrieval-tool.ts —— **出口一：检索（模型主动问）**〔H268〕
 *
 * 口径：`team/spec-xinyun-tool.md` §一（心云是常驻工具，出声只有两种时候）、§三（检索：输入 query＋可选范围，
 * 输出命中列表逐条 `{事件, 当时情绪词, 强度档, 多久以前, 为什么被检索到}`；每次检索落一条轨迹；检索不到 ⇒ 空，不编、不推荐相近的）。
 *
 * ## 心云常态静默（本件只实现「被问才答」的那一半）
 * 本件**没有**任何「按最近／按权重补位」的路径：只返回 `rankMemories` 里 `matched` 非空的条目——
 * 与 `core/retrieval-tools.ts:searchMemory`（H105 的既有检索工具面）同一口径，不另立第二个判据。
 * 0 命中 ⇒ `hits: []` ＋ 轨迹里写原因；**不推荐相近项、不编条目**。
 *
 * ## 数值全部照既有已定值，本件不新造任何阈值
 * - 候选池＝**全部未归档长期记忆**、**不设门槛**、**不设条数上限**、六路配分、名次 ≤5：
 *   `team/spec-memory.md` §9.10／M-10（取代 §4 全节；§4 旧行的「分数 < 2 不注入」「取前 5 条」**已删，本件不引用**）。
 * - 归档线（模糊度 ≥ 0.90 ⇒ 退出检索）：§9.5／M-05。
 * - 上面两条**都不在本件重写**：名次／候选池／归档判定全在 `memory/recall.ts:rankMemories`（唯一实现），
 *   本件只取它的产出，`limits.maxRank` 的缺省值就是 `RECALL_TOP_K`（＝5，M-10 的既有值）。
 *
 * ## 「强度档」的现状（不新造边界）
 * 仓内**没有**「记忆条目的 arousal → 档」的已定档表（`team/spec-emotion-bins.md` 分的是**推动量**，不是条目强度）
 * ⇒ 本件按纪律**不新造分档边界**，只交该条**写入时的 `arousal`**（`team/spec-memory.md` §9.3／M-03「情感标签强度取该条写入时的 arousal」）。
 * 档表一旦定稿，只改 `strengthTierOf` 一处。
 *
 * ## 纯函数
 * 不读盘（词根表可由 `limits.table` 完全免盘）、不写盘、不碰 `app/runtime/*`。
 */
import { rankMemories, RECALL_TOP_K } from './recall.js';
import { extractTokens } from './token-index.js';
/** 强度档取法（唯一一处；档表未定 ⇒ 只给写入时 arousal，见文件头）。 */
const strengthTierOf = (entry) => typeof entry.arousal === 'number' && Number.isFinite(entry.arousal) ? entry.arousal : null;
/** 条目的「事件」原文：`text` 与本轮无关地原样交付；空 ⇒ 不进命中（没有事件可给，不编）。 */
const eventOf = (entry) => (typeof entry.text === 'string' && entry.text !== '' ? entry.text : null);
/** 条目时刻：`at`／`lastAt` 任一（与 `recall.ts` 的清晰／时间两路同一取法）。 */
const timeOf = (entry) => entry.at ?? entry.lastAt;
/**
 * **出口一：检索**。`query` → 名次结果 → 命中事实列表 ＋ 一条轨迹。
 * 检索不到 ⇒ `hits: []`（不编、不推荐相近的）。
 */
export function recallAsTool(input) {
    const query = typeof input.query === 'string' ? input.query.trim() : '';
    const askedBy = input.askedBy ?? 'model';
    const scope = input.scope ?? null;
    const base = { askedBy, query, scope, now: input.now };
    const empty = (candidates, emptyReason) => ({ hits: [], trail: { ...base, candidates, hits: 0, emptyReason } });
    if (query === '')
        return empty(0, '检索词为空 ⇒ 无从检索（本件不替你选检索词）');
    if (!Number.isFinite(input.now) || input.now < 0)
        throw new Error(`检索时刻非法：now=${String(input.now)}（M-10 的清晰／时间两路要用它；不拿 0 顶）`);
    // 范围过滤（只按类型；`tier` 不放宽：M-10 的池恒为未归档长期记忆）。
    const kinds = scope?.kinds;
    const inScope = kinds === undefined ? input.store : input.store.filter((entry) => typeof entry.kind === 'string' && kinds.includes(entry.kind));
    if (inScope.length === 0) {
        return empty(0, kinds === undefined
            ? '记忆库未注入或为空（0 条候选）⇒ 如实返空'
            : `范围内 0 条候选（scope.kinds=${kinds.join('／')}；库里没有这类条目）⇒ 如实返空`);
    }
    const limits = input.limits ?? {};
    // 词元：条目自带 `tokens` 就用它，缺则按**既有**分词器现算（`memory/token-index.ts:extractTokens`；
    // 与读侧总装 `inject.ts` 的取法逐字同一支——真库的 `entries[]` 本来就不带 `tokens` 格）。
    const table = limits.table;
    const pool = inScope.flatMap((entry) => {
        const event = eventOf(entry);
        if (event === null)
            return []; // 没有事件可给 ⇒ 不进池（不编）
        const tokens = Array.isArray(entry.tokens) ? entry.tokens : extractTokens(event, table);
        return [{ ...entry, tokens, text: event }];
    });
    const options = {
        now: input.now,
        maxRank: limits.maxRank ?? RECALL_TOP_K,
        ...(limits.mood === undefined ? {} : { mood: limits.mood }),
        ...(table === undefined ? {} : { table }),
    };
    const ranked = rankMemories(query, pool, options);
    const byId = new Map(pool.map((entry) => [entry.id, entry]));
    const hits = [];
    for (const hit of ranked) {
        // 命中判据＝相关路上真命中了查询词元（`RecallHit.matched` 非空；同 `retrieval-tools.ts:searchMemory`）。
        if (hit.matched.length === 0)
            continue;
        const entry = byId.get(hit.id);
        const event = entry === undefined ? null : eventOf(entry);
        if (entry === undefined || event === null)
            continue; // 有 id 没原文 ⇒ 不补、不编
        const then = timeOf(entry);
        hits.push({
            memoryId: hit.id,
            event,
            emotionWords: Array.isArray(entry.feeling) && entry.feeling.length > 0 ? [...entry.feeling] : null,
            strengthTier: strengthTierOf(entry),
            agoSeconds: then === undefined ? null : input.now - then,
            whyRetrieved: { rank: hit.rank, score: hit.score, level: hit.level, matched: hit.matched, parts: hit.parts, degraded: hit.degraded },
        });
    }
    if (hits.length === 0) {
        return empty(inScope.length, `检索词「${query}」在 ${String(inScope.length)} 条候选里 0 条命中（不按「最近条目」补位、不推荐相近项）`);
    }
    return { hits, trail: { ...base, candidates: inScope.length, hits: hits.length, emptyReason: null } };
}
//# sourceMappingURL=retrieval-tool.js.map