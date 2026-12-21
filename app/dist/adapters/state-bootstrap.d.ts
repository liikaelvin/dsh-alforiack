declare module 'node:fs' {
    function renameSync(from: string, to: string): void;
}
declare module 'node:path' {
    function dirname(path: string): string;
}
/** 状态文件里表达六维的**正式键名**（顺序即注入顺序；与 `adapters/file-inputs.ts:DIMENSION_NAMES` 同一组）。 */
export declare const STATE_EXPRESSION_KEYS: readonly ["句长", "动作密度", "比喻温度", "自我暴露", "主动", "称呼"];
/** 一次冷启补建的读数（给 `/init/confirm` 的回执与报告当证据）。 */
export interface StateBootstrapResult {
    /** 造了没有（`false`＝文件本来就在，本件一个字没写）。 */
    readonly created: boolean;
    /** 造／看的那份文件（＝既有 `statePath`）。 */
    readonly path: string;
    /** 表达六维的**来源**（恒为派生基线那一个出口）。 */
    readonly expressionSource: string;
    /** 情绪值的来源：`snapshot`＝断面 `character.emotion`（当前值）／`resting`＝`emotionInitOfBits(bits).base`。 */
    readonly emotionSource: 'snapshot' | 'resting' | null;
    /** 情绪写了几维（`created:false` 时为 `null`）。 */
    readonly emotionDims: number | null;
    /** 表达六维的键（写盘的那一组；`created:false` 时为 `null`）。 */
    readonly expressionKeys: readonly string[] | null;
}
/**
 * **冷启补建状态文件**：`statePath` 不存在 ⇒ 用断面＋既有派生出口造出它；存在 ⇒ 什么都不做。
 *
 * @param input.statePath `/turn` 读的那份状态文件（＝`UiWriteApiConfig.statePath`）。
 * @param input.snapshotPath 刚被 `/init/confirm` 补全过的断面（`classId`／`character.emotion` 从这里取）。
 */
export declare function bootstrapStateAtConfirm(input: {
    readonly statePath: string;
    readonly snapshotPath: string;
}): StateBootstrapResult;
