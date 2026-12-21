/** 七段状态断面 → 渲染器要的材料（**只搬，不改写**；`memory` 一概不给）。 */
export function firstRoundMaterials(sections) {
    return {
        persona: sections.persona,
        emotion: sections.emotion,
        affection: sections.affection,
        derived: sections.derived,
        expression: sections.expression,
        world: sections.world,
        sentence: sections.sentence,
    };
}
/** ② 块 → `PromptMemory`（只有 `long`；`short` 是长期库，不是「她检索来的」，不给）。 */
export function retrievedPromptMemoryOf(block) {
    if (block === null)
        return undefined;
    const long = block.items.map((item, index) => ({ id: item.id, text: item.text, rank: index + 1 }));
    if (long.length === 0)
        return undefined;
    return { long, short: [] };
}
/** 检索后材料：固定部分 ＋ ②（② 为空 ⇒ 与第一轮相同的固定部分，渲染器写「（本轮无）」，不编条目）。 */
export function afterRetrievalMaterials(sections, block) {
    const memory = retrievedPromptMemoryOf(block);
    return memory === undefined ? firstRoundMaterials(sections) : { ...firstRoundMaterials(sections), memory };
}
//# sourceMappingURL=cycle-materials.js.map