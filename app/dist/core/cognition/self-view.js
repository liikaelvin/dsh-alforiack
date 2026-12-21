import { readCurrentIdentity } from './identity-current.js';
/** 统一抛法（同仓风格：前缀标模块，不兜底）。 */
function fail(message) {
    throw new Error(`[cognition:self-view] ${message}`);
}
/** 槽位条目形状：`{id,text,mutability,basis}`（`readCurrentIdentity` 只认 `id`／`text`／`mutability`，`basis` 补齐状态形状）。 */
function entriesOf(raw) {
    if (!Array.isArray(raw))
        fail(`self 槽位须为数组：${JSON.stringify(raw)}`);
    return raw.map((row, index) => {
        if (typeof row !== 'object' || row === null)
            fail(`self[${String(index)}] 不是对象：${JSON.stringify(row)}`);
        const record = row;
        if (typeof record['id'] !== 'string' || record['id'].trim() === '')
            fail(`self[${String(index)}].id 须为非空串：${JSON.stringify(record['id'])}`);
        return row;
    });
}
/**
 * **组「她怎么看自己」**：`self` 槽位 → `{self, line, ids}`。
 *
 * 每条都过 `readCurrentIdentity`（只读投影，不解析内容、不判可变性档）；一条都没有 ⇒ `{self:null,line:null,ids:[]}`。
 */
export function selfViewOfStatements(raw) {
    const statements = entriesOf(raw);
    if (statements.length === 0)
        return Object.freeze({ self: null, line: null, ids: Object.freeze([]) });
    // 认知层状态的**只读**持有者（交集与当前引用为空：本件不读它们，只借 identity-current 的只读投影）。
    const state = { statements, selections: [], current: {} };
    const texts = [];
    const ids = [];
    for (const statement of statements) {
        const identity = readCurrentIdentity(state, statement.id);
        texts.push(identity.text);
        ids.push(identity.id);
    }
    const self = texts.join('；');
    return Object.freeze({ self, line: `你觉得自己是：${self}。`, ids: Object.freeze(ids) });
}
//# sourceMappingURL=self-view.js.map