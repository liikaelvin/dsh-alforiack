/** 统一抛法（同仓风格：前缀标模块，不兜底）。 */
function fail(message) {
    throw new Error(`[cognition] ${message}`);
}
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
/**
 * **不是抽象源**的那几格：心云今天确实有的产物（细节／涌现／概念点／意群／云）。
 * 注入源带这些键却没有 `abstracts()` ⇒ 有人想「拿细节冒充抽象」⇒ 抛并点名（`spec-cognition-todo.md:59`）。
 */
const NON_ABSTRACT_KEYS = ['details', 'emergent', 'points', 'concepts', 'senseGroups', 'scenes'];
/**
 * **产品口径的空抽象源**：心云当前不产抽象（`spec-cognition-todo.md:59`）⇒ 产品侧就注入这一份。
 *
 * ★ 它是「声明没有生产者」，不是「伪造一批空条目」：`abstracts()` 返空数组，读接口据此返
 *   `{available:false, items:[], reason:<非空串>}`。等心云真的产抽象了，装配层换一份源即可（读接口不变）。
 */
export const PRODUCT_XINYUN_ABSTRACT_SOURCE = Object.freeze({
    abstracts: () => Object.freeze([]),
});
/** 空结果的**原因**（逐字，供核验方 grep；点名「心云当前不产抽象」，不写「无抽象」这种含糊话）。 */
export const XINYUN_ABSTRACT_EMPTY_REASON = '心云当前不产抽象（team/spec-cognition-todo.md:59「现在心云只会供细节/涌现」）⇒ 本层如实返空，不从细节／涌现／概念点拼抽象';
/** 有结果时的**原因**（说明条目来自注入源，不是本层造的）。 */
export const XINYUN_ABSTRACT_AVAILABLE_REASON = '条目取自注入的心云抽象源（本层只读，不造条目）';
/**
 * **读**第 4 层（唯一的对外能力）。
 *
 * - 有抽象 ⇒ `{ available: true, items: [...], reason: XINYUN_ABSTRACT_AVAILABLE_REASON }`（**正控制**用）；
 * - 没有抽象 ⇒ `{ available: false, items: [], reason: XINYUN_ABSTRACT_EMPTY_REASON }`（产品口径：**如实返空**）；
 * - 源缺 `abstracts()`、或拿细节／涌现／概念点冒充抽象、或条目形状不合法 ⇒ **抛并点名**（不编、不兜底）。
 */
export function readXinyunAbstracts(source) {
    if (!isRecord(source))
        fail(`第 4 层抽象源不是对象：${JSON.stringify(source)}`);
    if (typeof source['abstracts'] !== 'function') {
        const impostors = NON_ABSTRACT_KEYS.filter((key) => key in source);
        if (impostors.length > 0) {
            fail(`第 4 层只收心云抽象源（abstracts()）；注入源里的 ${impostors.join('/')} 是细节／涌现／概念点，`
                + '不是抽象（team/spec-cognition-todo.md:59「现在心云只会供细节/涌现」）⇒ 不拿它冒充抽象');
        }
        fail('第 4 层抽象源缺 abstracts()（心云抽象的唯一取件口；本层不自带数据、不兜底造空）');
    }
    const raw = source['abstracts']();
    if (!Array.isArray(raw))
        fail(`抽象源 abstracts() 须返回数组：${JSON.stringify(raw)}`);
    const seen = new Set();
    const items = [];
    for (const [index, entry] of raw.entries()) {
        if (!isRecord(entry))
            fail(`抽象条目 abstracts()[${String(index)}] 不是对象：${JSON.stringify(entry)}`);
        const id = entry['id'];
        const text = entry['text'];
        if (typeof id !== 'string' || id.trim() === '')
            fail(`抽象条目 abstracts()[${String(index)}].id 须为非空串：${JSON.stringify(id)}`);
        if (typeof text !== 'string' || text.trim() === '')
            fail(`抽象条目 abstracts()[${String(index)}].text 须为非空串：${JSON.stringify(text)}`);
        if (seen.has(id))
            fail(`抽象源含重复 id ${JSON.stringify(id)}（不静默去重）`);
        seen.add(id);
        items.push(Object.freeze({ id, text }));
    }
    if (items.length === 0) {
        return Object.freeze({
            available: false,
            items: Object.freeze([]),
            reason: XINYUN_ABSTRACT_EMPTY_REASON,
        });
    }
    return Object.freeze({
        available: true,
        items: Object.freeze(items),
        reason: XINYUN_ABSTRACT_AVAILABLE_REASON,
    });
}
//# sourceMappingURL=xinyun-abstract.js.map