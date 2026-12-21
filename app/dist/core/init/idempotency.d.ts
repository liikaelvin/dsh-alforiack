/** 三件不可逆物的 id（文案与自测按 id 取值，不按数组下标）。 */
export type InitArtifactId = 'dead-archive' | 'birth-turn' | 'memory-library';
/** 一件不可逆物的盘上读数（`exists` **只由 `existsSync` 决定**，不看任何函数返回值）。 */
export interface InitArtifact {
    readonly id: InitArtifactId;
    readonly label: string;
    readonly path: string;
    /** 为什么「已在」就不能再跑（逐条给因，不写「已存在」了事）。 */
    readonly why: string;
    readonly exists: boolean;
}
/** 初始化落点（三件不可逆物的路径；`turnsDir` 由调用方给，缺省口径在 `cli/init-first.ts`）。 */
export interface InitArtifactPaths {
    readonly archivePath: string;
    readonly memoryPath: string;
    readonly turnsDir: string;
}
/** 路径表 ⇒ 三件读数（顺序固定：死档案 → 出生基线 → 记忆库）。 */
export declare function initArtifactsOf(paths: InitArtifactPaths): readonly InitArtifact[];
/** 在盘的那几件（空数组＝三件都不在，初始化可以开始）。 */
export declare function occupiedInitArtifacts(paths: InitArtifactPaths): readonly InitArtifact[];
/** 幂等拒绝（`Error` 子类：调用方可按类型分流；消息里逐条列在盘者＋路径＋原因）。 */
export declare class InitAlreadyDoneError extends Error {
    readonly artifacts: readonly InitArtifact[];
    constructor(artifacts: readonly InitArtifact[]);
}
/**
 * **开跑前的幂等断言**：三件任一已在 ⇒ 抛 `InitAlreadyDoneError`（一条消息点名全部在盘者）。
 * 通过 ⇒ 返回三件读数（含 `exists=false` 的三条），供调用方回执。
 */
export declare function assertInitFresh(paths: InitArtifactPaths): {
    readonly artifacts: readonly InitArtifact[];
};
/**
 * **写出生基线前的就地断言**（`turns/0000.json` 只能写一次）：
 * 开跑前查过一次，但真正落盘在链尾 ⇒ 落盘前再查一次，缩小「中途被别人写了」的窗口；
 * 已在 ⇒ 抛（同一条原因文案），**不覆盖**。
 */
export declare function assertBirthTurnFree(turnsDir: string): string;
