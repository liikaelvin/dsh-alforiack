export const S4_DATA_FILE = 'app/data/s4-defaults.json';
export const S4_SLOT_COUNT = 29;
/** 8 类（`C1`–`C8`），与 `app/data/s4-defaults.json` 的 `classId` 同名（原锚 `preset-library.json` 的八类块已整块删除）。 */
export const S4_CLASS_IDS = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8'];
function fail(message) {
    throw new Error(`S4 表（${S4_DATA_FILE}）：${message}`);
}
/** 查表：某类 → 29 槽。形状不符（槽数／序号／空 id／非数值）**逐条真抛**，不静默跳过。 */
export function s4ClassDefaults(table, classId) {
    if (table === null || typeof table !== 'object' || !Array.isArray(table.rows))
        fail('rows 不是数组');
    if (!S4_CLASS_IDS.includes(classId))
        fail(`类 ${classId} 不在名单（${S4_CLASS_IDS.join('/')}）`);
    const slots = [];
    for (const row of table.rows) {
        if (row === null || typeof row !== 'object' || row.classId !== classId)
            continue;
        slots.push({ index: row.index, paramId: row.paramId, band: row.band, status: row.status, value: row.value });
    }
    if (slots.length !== S4_SLOT_COUNT)
        fail(`类 ${classId} 的槽数 ${slots.length} ≠ ${S4_SLOT_COUNT}`);
    slots.sort((left, right) => left.index - right.index);
    slots.forEach((slot, position) => {
        if (slot.index !== position + 1)
            fail(`类 ${classId} 的槽位序号应为 ${position + 1}，实得 ${slot.index}（重／漏／乱序）`);
        if (typeof slot.paramId !== 'string' || slot.paramId === '')
            fail(`类 ${classId}／idx ${slot.index} 的 paramId 为空`);
        if (slot.value !== null && typeof slot.value !== 'number')
            fail(`类 ${classId}／idx ${slot.index} 的 value 既非 null 也非数`);
    });
    return { classId, slots };
}
/** 接线：编译产出 × 某类 S4 表 → 29 行「初始值（缺省）」。对不上（缺格／paramId 不一致）**真抛**。 */
export function wireS4Defaults(output, s4) {
    const byIndex = new Map(s4.slots.map((slot) => [slot.index, slot]));
    const rows = [];
    for (const parameter of output.parameters) {
        const slot = byIndex.get(parameter.index);
        if (slot === undefined)
            continue;
        if (slot.paramId !== parameter.id) {
            fail(`类 ${s4.classId}／idx ${parameter.index} 的 paramId「${slot.paramId}」≠ 参数表「${parameter.id}」`);
        }
        rows.push({
            index: parameter.index, id: parameter.id, value: slot.value,
            valueReason: slot.value === null ? `S4 表该格挂起（status=${slot.status}）⇒ 缺省值仍为 null（不自造；依 ${S4_DATA_FILE}）`
                : `S4 默认值表 ${s4.classId}／idx ${parameter.index}（band=${slot.band}，status=${slot.status}）`,
        });
    }
    if (rows.length !== s4.slots.length)
        fail(`接上的项数 ${rows.length} ≠ 表内 ${s4.slots.length} 槽（类 ${s4.classId}）`);
    return rows;
}
//# sourceMappingURL=s4-defaults.js.map