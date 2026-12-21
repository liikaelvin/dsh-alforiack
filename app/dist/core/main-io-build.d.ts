import type { MainDeps } from './main-deps.js';
import type { MainIo, MainIoReceipt } from './main-io-types.js';
/** 单一落盘队列的运行态（拆件前是 `createMain` 里的 `ioQueue`／`ioEntries`／`ioSeq`／`ioDayKey` 四格）。 */
export interface MainIoState {
    readonly queue: (() => MainIoReceipt)[];
    readonly entries: MainIoReceipt[];
    seq: number | null;
    dayKey: string;
}
/** 造 `MainIo` 要的注入面（落点由装配给；时间只从本轮 `roundAt` 来）。 */
export interface MainIoHost {
    readonly deps: MainDeps;
    readonly cursorFile: string;
    readonly cacheRoot: string;
    /** 取本轮 `roundAt`；不在泵里 ⇒ 抛并点名（`MainIo 分片日键`）。 */
    readonly requireRoundAt: (where: string) => number;
    readonly state: MainIoState;
}
/** 入队一件（同步返回）；`job` 在 drain 时按入队序执行。 */
export declare function enqueueIo(state: MainIoState, job: () => MainIoReceipt): void;
/** 排空：按入队序逐件原子写，读数列进 `entries`；某件抛 ⇒ 原样上抛（后面的不再写）。 */
export declare function drainIo(state: MainIoState): readonly MainIoReceipt[];
/**
 * 造落盘口：只排队、由 main 在一条信号的最后一步统一 `drain()`。
 * 每一格都先解析注入根：**缺注入 ⇒ 入队时当场抛并点名**（不拖到 drain、不静默丢）。
 */
export declare function createMainIo(host: MainIoHost): MainIo;
