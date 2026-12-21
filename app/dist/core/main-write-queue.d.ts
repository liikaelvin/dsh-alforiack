/**
 * core/main-write-queue.ts —— **单写队列**：所有 `cache.write` 都经这里，一件一件按入队序执行；
 * 越界写当场拒收，失败只记第一件并在 `drain` 时抛出（点名到模块）。
 */
import type { CacheTrace } from './events.js';
import type { CachePort } from './main-contract.js';
/** 写队列里的一件活：谁要写（`moduleId`）、写谁的片区（`owner`，必须同 `moduleId`）、写什么、带哪条 trace。 */
export interface WriteJob {
    readonly moduleId: string;
    readonly owner: string;
    readonly data: Readonly<Record<string, unknown>>;
    readonly trace: CacheTrace;
}
export interface WriteQueue {
    /** 入队一件写活；`owner !== moduleId` ⇒ **同步抛**（越界不许进队列）。返回该件的完成 Promise。 */
    readonly enqueue: (job: WriteJob) => Promise<void>;
    /** 等队列排空；若有写失败 ⇒ 抛**第一件**失败的原错（不吞）。 */
    readonly drain: () => Promise<void>;
    readonly pending: () => number;
}
/**
 * **单写队列**：所有 `cache.write` 都经这里，一件一件按入队序执行（前一件的 `write` 返回后，下一件才开始）。
 * 于是「两个模块同时算完」也不会出现交错写；失败只记第一件，`drain` 时抛出（不静默当成功）。
 *
 * 〔H39·FB·B8〕**写失败点名到模块**（审计 `h39-B.md` B8：改前只把端口原话存进 `firstError`，
 * `[main] 写队列失败` 这一层没有模块 id，`pump().error` 里看不出是谁写不成）。
 * 改后：捕获时**当场包一层**——模块 id／片区 owner／信号 seq 全部进原文，端口原话**原样**接在后面（不吞、不改写原因）。
 */
export declare function createWriteQueue(cache: CachePort): WriteQueue;
