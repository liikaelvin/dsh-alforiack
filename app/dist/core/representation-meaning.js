export const MEANING_SPECS = [
    { family: '注入的', slotMeaning: '给模型的指导 —— 高了低了该往哪走', criterion: '推不出来', reader: 'AI', source: '定义层 L221–L225／L230–L233' },
    { family: '派生的', slotMeaning: '它被谁读 —— 没有消费者就是装饰', criterion: '有人读', reader: '代码', source: '定义层 L221–L225／L230–L233' },
    { family: '观测的', slotMeaning: '可检查的行为 —— 怎么判定', criterion: '可计数 / 可二分', reader: '人', source: '定义层 L221–L225／L230–L233' },
];
/** 「表现」三态处置（`定义层.md` L175–L179：留／删／移到 `obs_`）。 */
export const DISPOSITIONS = [
    { handling: '留', criterion: '它携带了量推不出来的东西' },
    { handling: '删', criterion: '它只是把某个注入量换个说法' },
    { handling: '移到 obs_', criterion: '它是"该被检查的行为"：可计数、可判定' },
];
export function specFor(family) {
    return MEANING_SPECS.find((item) => item.family === family) ?? null;
}
/**
 * 按**类别的判据**判定「表现」合不合格（观测类的判据原文是「可计数 / 可二分」——**只比字面**，
 * 不替文档决定什么叫可计数）。类别未知 ⇒ `null`。
 */
export function judgeRepresentation(family, evidence = {}) {
    const spec = specFor(family);
    if (spec === null)
        return null;
    const rows = {
        注入的: [evidence.inferable === false, '推不出来', '只是把某个注入量换个说法'],
        派生的: [(evidence.readerCount ?? 0) > 0, '有人读', '没有消费者就是装饰'],
        观测的: [evidence.countable === true, '可计数 / 可二分', '不可计数也不可二分'],
    };
    const [satisfied, pass, fail] = rows[spec.family];
    return { family: spec.family, criterion: spec.criterion, satisfied, reason: satisfied ? pass : fail };
}
/** 不合格 ⇒ **抛错**（判据要能真拦）。 */
export function assertRepresentation(row) {
    if (row === null)
        throw new Error('「表现」的类别未知：不推定（定义层 L217 三类重载）');
    if (row.satisfied)
        return;
    throw new Error(`「${row.family}」的合格判据「${row.criterion}」不满足：${row.reason}`);
}
//# sourceMappingURL=representation-meaning.js.map