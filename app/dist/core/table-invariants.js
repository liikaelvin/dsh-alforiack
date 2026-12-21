const hit = (s, check, why, blocks, source) => ({ id: s.id, check, why: `${why}｜它挡住什么：${blocks}`, source });
/** 检查一（L411）：**D 不能出现在等号左边**（写入式左侧出现派生量）。 */
export function checkDerivedNotWritten(s) {
    return s.isDerived && s.writtenBy !== null ? hit(s, '一', '派生量出现在等号左边', '我们犯过三次的那类错', '变量关系表 L411') : null;
}
/** 检查二（L412）：**D 不能依赖自己**（自环与多跳环）。只给直接依赖时只能判自环——多跳要 `edges`。 */
export function checkNoDependencyCycle(s, edges = {}) {
    const reach = new Set(s.dependsOn);
    const stack = [...s.dependsOn];
    while (stack.length > 0) {
        const node = stack.pop() ?? '';
        if (node === s.id)
            return hit(s, '二', '依赖链回到自己（有环）', '正反馈失控', '变量关系表 L412');
        for (const next of edges[node] ?? [])
            if (!reach.has(next))
                (reach.add(next), stack.push(next));
    }
    return null;
}
/** 检查三（L413）：**每个量至少有一个消费者**（没人读＝装饰量）。 */
export function checkHasConsumer(s) {
    return s.consumers.length > 0 ? null : hit(s, '三', '没有任何消费者（装饰量）', '装饰量', '变量关系表 L413');
}
/** 检查四（L414）：**I 只能被初始化写**。 */
export function checkInitializedOnly(s) {
    return s.isInitialized && s.writtenBy === '运行时' ? hit(s, '四', 'I 类量被运行时写入', '运行时偷改出厂设定', '变量关系表 L414') : null;
}
/** 四类检查逐条跑一遍（**形状由调用方给**）。 */
export function tableViolations(shapes, edges = {}) {
    const out = [];
    for (const s of shapes) {
        const rows = [checkDerivedNotWritten(s), checkNoDependencyCycle(s, edges), checkHasConsumer(s), checkInitializedOnly(s)];
        for (const row of rows)
            if (row !== null)
                out.push(row);
    }
    return out;
}
/** 有违例 ⇒ **抛错**。 */
export function assertTableInvariants(violations) {
    if (violations.length === 0)
        return;
    const lines = violations.map((row) => `${row.id} 违反检查${row.check}：${row.why}（${row.source}）`);
    throw new Error(`四类机器可查检查被违反 ${String(violations.length)} 处：\n${lines.join('\n')}`);
}
//# sourceMappingURL=table-invariants.js.map