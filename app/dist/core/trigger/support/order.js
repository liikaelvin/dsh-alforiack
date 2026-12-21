/**
 * 按显式顺序取出一串 spec：
 * - `order` 里每个名字必须能在登记器里查到（查无 ⇒ 抛，点名）；
 * - 登记器里每一条都必须在 `order` 里出现（漏 ⇒ 抛，点名）——两向都核，顺序表才不是「随便一张表」。
 */
export function inDeclaredOrder(registry, order) {
    const missing = registry.ids.filter((id) => !order.includes(id));
    if (missing.length > 0)
        throw new Error(`发出顺序表缺任务：${missing.join('、')}（登记器里的每一条都要在顺序表里显式出现）`);
    const extra = order.filter((id) => !registry.ids.includes(id));
    if (extra.length > 0)
        throw new Error(`发出顺序表里有登记器不认识的任务：${extra.join('、')}（不新造任务）`);
    return order.map((id) => registry.of(id));
}
//# sourceMappingURL=order.js.map