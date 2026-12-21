/** 裁定给的 `kind` 字面（不是 `MemoryKind` 三值之一：它是**特殊记忆**）。 */
export const WORLD_BACKGROUND_KIND = 'world-background';
function leak(message) {
    throw new Error(`[world-memory] ${message}`);
}
/** 世界形状 ⇒ 一条背景记忆（同一 `shape` ＋ 同一 `seed` ⇒ 逐字同一条）。 */
export function worldBackgroundMemory(shape, seed) {
    if (shape === null || typeof shape !== 'object')
        leak('缺世界形状：不补默认值（世界两维必填，世界标签库.md L264）');
    if (typeof shape.nature !== 'string' || shape.nature.trim() === '')
        leak('世界形状缺自然维：不补默认值');
    if (typeof shape.civ !== 'string' || shape.civ.trim() === '')
        leak('世界形状缺人文维：不补默认值');
    if (typeof shape.description !== 'string' || shape.description.trim() === '')
        leak('世界形状缺描述：不硬造（十六格逐格有描述）');
    if (typeof seed !== 'string' || seed.trim() === '')
        leak('缺种子：同一个种子必须得到同一个世界（初始化清单.md L78）');
    return {
        kind: WORLD_BACKGROUND_KIND,
        text: `自然＝${shape.nature}；人文＝${shape.civ}；${shape.description}`,
        decayRate: 0,
        activation: '高',
        recall: '按相关性',
        seed,
    };
}
function isWorldBackground(item) {
    return typeof item === 'object' && item !== null && item.kind === WORLD_BACKGROUND_KIND;
}
/** 库里那条背景记忆（没有 ⇒ `undefined`；多条 ⇒ 真抛）。 */
export function worldBackgroundOf(library) {
    const found = library.filter(isWorldBackground);
    if (found.length > 1)
        leak(`记忆库里有多条 ${WORLD_BACKGROUND_KIND}（${String(found.length)} 条）：只该有一条`);
    return found[0];
}
/** **初始化确认时写入记忆库**（幂等）：无 ⇒ 追加；已有一条且逐字相同 ⇒ 原样返回；不同 ⇒ 真抛（不覆盖、不追加）。 */
export function admitWorldBackground(library, entry) {
    const existing = worldBackgroundOf(library);
    if (existing === undefined)
        return [...library, entry];
    const same = existing.text === entry.text && existing.seed === entry.seed && existing.decayRate === entry.decayRate
        && existing.activation === entry.activation && existing.recall === entry.recall;
    if (!same)
        leak(`已有另一条 ${WORLD_BACKGROUND_KIND}（seed＝${existing.seed}）：不覆盖、不追加`);
    return library;
}
//# sourceMappingURL=world-memory.js.map