import { assertKnownMemory, assertUniqueWritable, CognitionRefusal, COG_REFUSE_BELIEF_SLOW_CHANGE, COG_REFUSE_INTERSECTION_WRITE, COG_REFUSE_OBJECTIVE_WRITE, COG_REFUSE_UNKNOWN_MEMORY, findStatement, isIntersectionEntry, } from './guard.js';
/** 拒绝码与闸门异常一并从本入口导出（调用方按码分流，不按文案匹配）。 */
export { CognitionRefusal, COG_REFUSE_BELIEF_SLOW_CHANGE, COG_REFUSE_INTERSECTION_WRITE, COG_REFUSE_OBJECTIVE_WRITE, COG_REFUSE_UNKNOWN_MEMORY, };
const copyStatements = (statements) => statements.map((statement) => ({ ...statement, basis: [...statement.basis] }));
const copySelections = (selections) => selections.map((selection) => ({ ...selection }));
/**
 * **读**认知层：返深拷贝（`statements`／`selections`／`current`），不暴露内部引用。
 * 不读记忆、不解析内容 —— 内容由 `resolveCurrent` 现取（§2「只存一份」）。
 */
export function readCognition(state) {
    return {
        statements: copyStatements(state.statements),
        selections: copySelections(state.selections),
        current: { ...state.current },
    };
}
/**
 * **写独有部分**（规矩／模板／立场）：按 id 覆盖或新增一条陈述，返新状态。
 *
 * 门槛（任一命中 ⇒ 抛 `CognitionRefusal` 并点名条目 id）：
 * ① id 属交集条目 ⇒ `COG-REFUSE-INTERSECTION-WRITE`；② `objective` ⇒ `COG-REFUSE-OBJECTIVE-WRITE`；
 * ③ `belief` 缺／不递增 `basisVersion` ⇒ `COG-REFUSE-BELIEF-SLOW-CHANGE`。
 * 记忆侧**不可达**：本函数不收 `MemoryReadView`，只校验 `basis` 引用的形状（字符串非空）。
 */
export function writeCognitionUnique(state, entry) {
    assertUniqueWritable(entry, { selections: state.selections, statements: state.statements });
    assertBasisShape(entry);
    const statements = copyStatements(state.statements);
    const index = statements.findIndex((statement) => statement.id === entry.id);
    const written = { ...entry, basis: [...entry.basis] };
    if (index >= 0)
        statements[index] = written;
    else
        statements.push(written);
    return { statements, selections: copySelections(state.selections), current: { ...state.current } };
}
/** `basis` 只能是记忆 id 的**引用列表**：每项必须是非空字符串，不许塞内容。 */
function assertBasisShape(entry) {
    if (!Array.isArray(entry.basis)) {
        throw new CognitionRefusal(COG_REFUSE_UNKNOWN_MEMORY, entry.id, 'basis 必须是记忆 id 的引用列表');
    }
    for (const ref of entry.basis) {
        if (typeof ref !== 'string' || ref.length === 0) {
            throw new CognitionRefusal(COG_REFUSE_UNKNOWN_MEMORY, entry.id, 'basis 含空的记忆 id 引用');
        }
    }
}
/**
 * **切"当前"引用**（＝"选用"）：把 `slot` 指向某条交集条目，返新状态。
 *
 * - 不存在的 `selectionId` ⇒ 抛 `COG-REFUSE-UNKNOWN-MEMORY` 并点名（不静默落空槽）；
 * - 给了 `view` 时，该条目引用的记忆 id 必须存在 ⇒ 否则同码抛错并点名；
 * - **只改 `current`**：`statements`／`selections` 逐字照旧（判据 C1 的"切前切后记忆指纹相同"）。
 */
export function selectCurrent(state, slot, selectionId, view) {
    const selection = state.selections.find((item) => item.id === selectionId);
    if (selection === undefined) {
        throw new CognitionRefusal(COG_REFUSE_UNKNOWN_MEMORY, selectionId, `当前引用只能指向已存在的交集条目；槽位 ${slot} 的候选不存在（spec §3）`);
    }
    if (view !== undefined)
        assertKnownMemory(view, selection.memoryId, selectionId);
    return {
        statements: copyStatements(state.statements),
        selections: copySelections(state.selections),
        current: { ...state.current, [slot]: selectionId },
    };
}
/**
 * **读穿**：按槽位取"当前"引用，再经记忆只读视图**现取**内容（认知侧无副本）。
 *
 * 槽位未设 ⇒ `null`（不兜底造条目）；当前引用查无此交集条目 ⇒ 抛 `COG-REFUSE-UNKNOWN-MEMORY`；
 * 记忆侧查无此文 ⇒ 抛 `COG-REFUSE-UNKNOWN-MEMORY`（记忆管生死，认知侧不替它编内容）。
 */
export function resolveCurrent(state, view, slot) {
    const selectionId = state.current[slot];
    if (selectionId === undefined)
        return null;
    const selection = state.selections.find((item) => item.id === selectionId);
    if (selection === undefined) {
        throw new CognitionRefusal(COG_REFUSE_UNKNOWN_MEMORY, selectionId, `槽位 ${slot} 的当前引用不在交集表里`);
    }
    const entity = view.get(selection.memoryId);
    if (entity === null) {
        throw new CognitionRefusal(COG_REFUSE_UNKNOWN_MEMORY, selectionId, `记忆 id ${selection.memoryId} 查无此文`);
    }
    return { slot, selectionId, memoryId: selection.memoryId, role: selection.role, text: entity.text };
}
/** 交集判定的再导出（供判据件/调用方只读判断，勿在此另立一套）。 */
export { findStatement, isIntersectionEntry };
//# sourceMappingURL=index.js.map