/** 统一抛法（同仓风格：前缀标模块，不兜底）。 */
function fail(message) {
    throw new Error(`[cognition] ${message}`);
}
/**
 * **读当前身份值**（只读；只取认知层 `state.statements`）。
 *
 * - `id` 非非空串 ⇒ 抛并点名；
 * - `state.statements` 不是数组 ⇒ 抛并点名（不把坏状态当空库）；
 * - 查无此条 ⇒ 抛并点名（**不返回 `null`**：空态会被下游误读成「她没有身份」）；
 * - 命中 ⇒ 返冻结副本 `{id,text,mutability}`（不解析 `text`、不算任何数值）。
 */
export function readCurrentIdentity(state, id) {
    if (typeof id !== 'string' || id.trim() === '') {
        fail(`当前身份 id 须为非空串：${JSON.stringify(id)}`);
    }
    if (state === null || typeof state !== 'object' || !Array.isArray(state.statements)) {
        fail(`认知层状态缺 statements 数组：${JSON.stringify(state)}`);
    }
    const statement = state.statements.find((item) => item !== null && typeof item === 'object' && item.id === id);
    if (statement === undefined) {
        fail(`当前身份 ${JSON.stringify(id)} 不在认知层 statements 里（本件不读记忆侧、不拿空值顶）`);
    }
    if (typeof statement.text !== 'string' || statement.text === '') {
        fail(`当前身份 ${JSON.stringify(id)} 的 text 须为非空串：${JSON.stringify(statement.text)}`);
    }
    return Object.freeze({ id: statement.id, text: statement.text, mutability: statement.mutability });
}
//# sourceMappingURL=identity-current.js.map