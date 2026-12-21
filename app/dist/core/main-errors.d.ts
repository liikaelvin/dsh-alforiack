/**
 * core/main-errors.ts —— main 的**缺注入／缺本轮时刻**抛错与校验（点名即止，不兜底、不读配置）。
 */
/** 「缺注入」的抛错标记（与 `core/modules/due-settlement.ts` 同一前缀口径，便于装配侧/判据逐字识别）。 */
export declare const MISSING_INJECTION_MARK = "[main] \u7F3A\u6CE8\u5165 ";
/**
 * 〔H35·F1〕**缺注入 ⇒ 抛，点名缺哪一格**（不兜底、不读配置文件、不拼默认值）。
 * `field` 只用于报错点名，不参与逻辑。
 */
export declare class MissingMainInjectionError extends Error {
    /** 缺的是哪一格（`MainDeps.<键>`）。 */
    readonly field: string;
    constructor(message: string, field: string);
}
export declare function requireInjected<T>(value: T | null | undefined, field: string): T;
/** 〔B-30〕「缺本轮时刻」的抛错标记（判据／负控制逐字识别用）。 */
export declare const MISSING_ROUND_AT_MARK = "[main] \u7F3A roundAt ";
/**
 * 〔B-30〕**公开口没给本轮时刻 ⇒ 抛，点名缺在哪一处**（#67「时间就是从触发器给的」）。
 *
 * `field` 只用于报错点名（例：`pump.roundAt`／`enqueue.roundAt`／`MainIo 分片日键`），不参与逻辑。
 * 与 `MissingMainInjectionError` 分开：那不是「装配漏了一格端口」，是「这一轮没有时刻」。
 */
export declare class MissingRoundAtError extends Error {
    /** 缺的是哪一处（`pump.roundAt`／`enqueue.roundAt`／`Main.io` 的分片日键）。 */
    readonly field: string;
    constructor(message: string, field: string);
}
/**
 * 〔B-30〕**校验入口给的本轮时刻**：有限数才收；缺／`null`／非数／`NaN`／`Infinity` ⇒ 抛并点名。
 * 本件**不读钟、不取 0、不拿 `at` 顶**——时间只有一条来路（触发器）。
 */
export declare function roundAtOf(options: {
    readonly roundAt?: unknown;
} | null | undefined): number;
/** 〔B-30〕`EnqueueRequest.roundAt` 的同一套校验（点名落在 `enqueue.roundAt`）。 */
export declare function roundAtOfEnqueue(request: {
    readonly roundAt?: unknown;
}): number;
/**
 * 泵内取本轮 `roundAt`（`pump` 进门写进运行态）：不在泵里（`null`）⇒ 抛并点名
 * （不拿系统钟顶、不拿 0 或上一次的时刻顶）。
 */
export declare function requireRoundAtValue(roundAt: number | null, where: string): number;
