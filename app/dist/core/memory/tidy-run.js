/**
 * core/memory/tidy-run.ts —— 〔memory-v2·R4〕**单跑直采**（投票退役的第一步：先有等价实现）
 *
 * ## 背景
 * 所有者 2026-11-29 已裁定「**单跑直采**」：`app/data/tidy-vote.json:params.runs = 1`，
 * 于是 `core/memory/tidy-vote.ts:voteTidy` 每次都在「只有一跑有效」那一支里跑一遍对齐与计票，
 * 结果恒等于「这一跑自己」——682 行的投票机对一个退化输入。
 * 规格 §11.2 要求 `tidy-vote` **整体废弃**，本件是退役的第一步：
 * **把单跑结果直接算出来**（不经过对齐／计票），与 `voteTidy([run])` 逐字段等价（由自检断言），
 * 下一步才能安全删掉 `tidy-vote.ts`。
 *
 * ## 为什么不在这一轮直接删
 * 删模块要连带改 `daypart-close-tidy` 的形状、`h308`（50 条投票语义自检）、`h312`（TTL 十处比对）与读数消费方。
 * 分两步走：**先证明等价**（本件＋自检），再删（下一轮）。半删会留下两条投票路径，比不删更糟。
 *
 * ## 等价口径（逐条抄 `voteTidy` 的单跑那一支）
 * - 一跑 ⇒ 每条观测自成一「处」（跨跑对齐不可能发生）；
 * - `requiredAppearances = 1`、`minVotes = 1` ⇒ **一票即采纳**；
 * - 面／桩都取该观测自己的值（含空串＝不成条）；**不成条也算 resolved**（它本身就是结论）；
 * - `ties`／`summary`／`sentences`／`sourceRun` 取该观测；
 * - `votes` 是「一条票」的分布；`stats` 与 `voteTidy` 同形。
 */
/** 句群区间键（`tidy-vote.ts:groupKeyOf` 同一算式：句号升序去重后 `,` 连接）。 */
export function groupKeyOf(sentences) {
    const unique = [...new Set(sentences)];
    unique.sort((a, b) => a - b);
    return unique.join(',');
}
/**
 * **单跑直采**：把一跑观测直接折成结果（不做跨跑对齐、不投票）。
 *
 * 与 `voteTidy([run])` 等价——不是"差不多"，是逐字段相等（自检 `check-memory-tidy-run.mjs` 用真夹具对拍）。
 * 一跑**无效**（观测为空／`failure` 非 null）⇒ `validRuns = 0`，`stats.requiredAppearances` 仍按 1（与 voteTidy 同）。
 */
export function singleRunOf(run) {
    if (run === null || typeof run !== 'object') {
        throw new Error(`[tidy-run] run 须为对象：${JSON.stringify(run)}`);
    }
    if (typeof run.runId !== 'string' || run.runId === '') {
        throw new Error(`[tidy-run] run.runId 须为非空串：${JSON.stringify(run.runId)}`);
    }
    if (!Array.isArray(run.observations)) {
        throw new Error(`[tidy-run] run.observations 须为数组：${JSON.stringify(run.observations)}`);
    }
    const perGroup = run.observations.map((observation) => {
        const faceTally = Object.freeze({ [observation.face]: 1 });
        const pegTally = Object.freeze({ [observation.peg]: 1 });
        return Object.freeze({
            groupKey: observation.groupKey === undefined || observation.groupKey === ''
                ? groupKeyOf(observation.sentences)
                : observation.groupKey,
            face: observation.face,
            peg: observation.peg,
            ties: observation.ties,
            votes: Object.freeze({ face: faceTally, peg: pegTally }),
            resolved: true,
            needsReview: false,
            reason: null,
            sourceRun: run.runId,
            summary: observation.summary,
            sentences: Object.freeze([...observation.sentences]),
            observations: Object.freeze([observation]),
        });
    });
    const validRuns = run.observations.length > 0 && run.failure === null ? 1 : 0;
    const resolved = perGroup.length;
    return Object.freeze({
        perGroup: Object.freeze(perGroup),
        stats: Object.freeze({
            runs: 1,
            validRuns,
            groups: perGroup.length,
            resolved,
            needsReview: 0,
            faceTies: 0,
            pegTies: 0,
            insufficient: 0,
            observations: perGroup.length,
            requiredAppearances: 1,
            resolution: perGroup.length === 0 ? 0 : 1,
        }),
    });
}
/**
 * 太泛池条目：与 `tooGenericItemsOf` 同一口径（**只取没定的群**）。
 * 单跑直采下所有群都 resolved ⇒ 恒返回空数组——这不是"忘了写"，是那条路本来就没有输入。
 */
export function tooGenericItemsOfSingle(result, segmentId, at, ttlMs) {
    if (typeof segmentId !== 'string' || segmentId === '') {
        throw new Error(`[tidy-run] segmentId 须为非空串：${JSON.stringify(segmentId)}`);
    }
    if (!Number.isFinite(at))
        throw new Error(`[tidy-run] at 须为有限数：${JSON.stringify(at)}`);
    if (!Number.isInteger(ttlMs) || ttlMs < 1)
        throw new Error(`[tidy-run] ttlMs 须为 ≥1 的整数：${JSON.stringify(ttlMs)}`);
    const items = [];
    for (const group of result.perGroup) {
        if (group.resolved)
            continue;
        const first = group.observations[0];
        items.push(Object.freeze({
            segmentId,
            groupKey: group.groupKey,
            summary: first.summary,
            sentences: Object.freeze([...first.sentences]),
            at,
            expireAt: at + ttlMs,
            runs: Object.freeze(group.observations.map((obs) => Object.freeze({ face: obs.face, peg: obs.peg, ties: obs.ties }))),
        }));
    }
    return Object.freeze(items);
}
//# sourceMappingURL=tidy-run.js.map