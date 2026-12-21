const round6 = (x) => Math.round(x * 1e6) / 1e6;
/** 单项合成。偏移行挂起 ⇒ 本项挂起；有值但缺基准／区间 ⇒ 真抛不兜底。 */
export function composeSlot(slot, offset) {
    if (offset.kind !== 'value')
        return { index: slot.index, id: slot.paramId, kind: 'held', status: offset.status, reason: offset.reason };
    const { low, high, value: base } = slot;
    if (base === null || low === null || high === null || !Number.isFinite(low) || !Number.isFinite(high) || low > high)
        throw new Error(`[s6-compose] #${slot.index} 无基准或区间非法：base=${String(base)}，[${String(low)}, ${String(high)}]`);
    const raw = base + offset.offset;
    const value = round6(Math.min(high, Math.max(low, raw)));
    return { index: slot.index, id: slot.paramId, kind: 'value', base, offset: offset.offset, value, clamped: Math.abs(raw - value) > 1e-9 };
}
/** 全类合成：按槽序出 29 行（有值＋挂起都占位，不留「未取值」空槽）。 */
export function composeClass(slots, offsets) {
    const byIndex = new Map(offsets.map((offset) => [offset.index, offset]));
    return slots.map((slot) => {
        const offset = byIndex.get(slot.index);
        if (offset === undefined)
            throw new Error(`[s6-compose] #${slot.index} 缺 S5 偏移行（合成无输入）`);
        if (offset.paramId !== slot.paramId)
            throw new Error(`[s6-compose] #${slot.index} paramId 不一致：「${offset.paramId}」≠「${slot.paramId}」`);
        return composeSlot(slot, offset);
    });
}
/** 对账：返回冲突清单（空＝对得上）；冲突行写明三处各自的读数。 */
export function reconcileWithS4(rows, slots, offsets) {
    const conflicts = [];
    const slotByIndex = new Map(slots.map((slot) => [slot.index, slot]));
    const offsetByIndex = new Map(offsets.map((offset) => [offset.index, offset]));
    if (rows.length !== slots.length)
        conflicts.push(`项数 ${rows.length} ≠ S4 槽数 ${slots.length}`);
    for (const row of rows) {
        const slot = slotByIndex.get(row.index), offset = offsetByIndex.get(row.index);
        if (slot === undefined || slot.paramId !== row.id) {
            conflicts.push(`#${row.index} S4 无对应槽或 paramId 不符`);
            continue;
        }
        if (offset === undefined) {
            conflicts.push(`#${row.index} 缺 S5 偏移行`);
            continue;
        }
        if (row.kind === 'held') {
            if (slot.value !== null || offset.kind === 'value')
                conflicts.push(`#${row.index} 挂起不一致：S6 held／S4 ${String(slot.value)}／S5 ${offset.kind}`);
            continue;
        }
        if (slot.value === null || slot.low === null || slot.high === null) {
            conflicts.push(`#${row.index} S6 有值但 S4 缺基准／区间`);
            continue;
        }
        const expected = round6(Math.min(slot.high, Math.max(slot.low, row.base + row.offset)));
        if (row.base !== slot.value || offset.kind !== 'value' || offset.value !== row.value || row.value !== expected || row.value < slot.low || row.value > slot.high) {
            conflicts.push(`#${row.index} 三处不一致：S4=${slot.value}／S5=${offset.kind === 'value' ? offset.value : 'held'}／S6=${row.value}（base ${row.base}＋偏移 ${row.offset} 应得 ${expected}，区间 [${slot.low}, ${slot.high}]）`);
        }
    }
    return conflicts;
}
//# sourceMappingURL=s6-compose.js.map