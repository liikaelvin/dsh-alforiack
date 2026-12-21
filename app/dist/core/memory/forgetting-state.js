/**
 * core/memory/forgetting-state.ts —— 管道 10 的**产品读口**：真实 Δt → 遗忘度 →（可为空）模糊态
 *
 * 出处：`team/PIPE-CHECK.md` §二 第 10 行；`记忆系统.md` L215（遗忘度 0–100、随时间上升）／L319（艾宾浩斯曲线）／
 * L321（超阈值进模糊）／L705（基于真实时间戳）／L713–715（常规检索只收未模糊）。
 * 读文件的产品先例＝`core/numeric/affection-state.ts`（同为「产品读口」，本件照该形办）。
 *
 * 数值纪律：本件**不写任何数值**——
 * - 曲线三参取自批准文件 `app/data/approved-values-memory.json` 的 `mem.forgetting_curve`（PO-18）；
 * - **模糊阈值不在 `app/data` 登记**（唯一出处 `参数清单.md` #55「遗忘度超 70 → 模糊」）⇒ **由调用方传入**；
 *   缺 ⇒ `fuzzyState` 的 `undetermined` 原样上抛（`fuzzy: null` ＋ 原因），**本件不写 70**。
 * - 遗忘度读数只经 `forgettingSampleOf`／`forgettingFuzzyOf`（本件不另写曲线式，也不收调用方直传的遗忘度）。
 */
import { readFileSync } from 'node:fs';
import { buildApprovedMemoryConfig } from '../numeric/mem-approved.js';
import { forgettingFuzzyOf, forgettingSampleOf } from './cross-day.js';
/** 批准文件路径（**唯一**数据源；工作目录须为工作区根）。 */
export const APPROVED_MEMORY_FILE = 'app/data/approved-values-memory.json';
function readApproved(path) {
    try {
        return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/u, ''));
    }
    catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        throw new Error(`${path}：读不到／解析失败（工作目录须为工作区根）：${detail}`);
    }
}
/** 曲线三参的读口（缺／坏 ⇒ **真抛**，不兜底、不填默认值）。 */
export function loadForgettingCurve(path = APPROVED_MEMORY_FILE) {
    const built = buildApprovedMemoryConfig(readApproved(path));
    if (built.status !== 'resolved')
        throw new Error(`遗忘曲线读不到：${built.reason}`);
    return built.value.curve;
}
/**
 * 逐条读遗忘度（`at < 条目写入时刻` ⇒ `forgettingReading` 真抛，时间单调）；阈值给了才判模糊。
 * 度数调用**无条件**（这就是「真实 Δt → 遗忘度」这一跳的产品落点）。
 */
export function forgettingOfLibrary(library, atEpochSeconds, curve = loadForgettingCurve(), threshold) {
    const rows = [];
    const blurredIds = [];
    for (const entry of library) {
        const since = entry.createdAtEpochSeconds;
        const sample = forgettingSampleOf(entry.id, since, atEpochSeconds, curve);
        const fuzzy = forgettingFuzzyOf(entry.id, since, atEpochSeconds, curve, threshold);
        if (fuzzy.status === 'resolved' && fuzzy.value.fuzzy.fuzzy)
            blurredIds.push(entry.id);
        rows.push({
            id: entry.id,
            forgetting: sample.forgetting,
            retention: sample.retention,
            fuzzy: fuzzy.status === 'resolved' ? fuzzy.value.fuzzy.fuzzy : null,
            reason: fuzzy.status === 'resolved' ? null : fuzzy.reason,
        });
    }
    return { atEpochSeconds, curve, rows, blurredIds };
}
//# sourceMappingURL=forgetting-state.js.map