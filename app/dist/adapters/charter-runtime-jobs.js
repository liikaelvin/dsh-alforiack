/**
 * adapters/charter-runtime-jobs.ts —— 常驻章程 runtime 的公共形状：活／信号／读数／接口
 *
 * 只有类型与两个台账 `params` 键名；不含任何实现（实现见 `charter-runtime-context.ts` 及其调用方）。
 */
/** 台账 `params` 里放 job 的那一格名（B4 的续跑凭它把活重新造出来）。 */
export const CHARTER_RUN_JOB_PARAM = 'job';
/**
 * 〔B5e·RED-1〕台账 `params` 里放「一轮三条链」完整规格的那一格名。
 * 三份台账不是一次原子写的：崩溃落在第 2 份（期待）上时，盘上只剩挂桩那份。把这轮规格随每一份台账
 * 一起落盘（`round` 键），续跑时凭任一份就能把缺的挂桩／期待按同一轮**原样重建**（含调用方给的路径）。
 */
export const CHARTER_ROUND_SPEC_PARAM = 'round';
//# sourceMappingURL=charter-runtime-jobs.js.map