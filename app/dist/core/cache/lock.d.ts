/**
 * core/cache/lock.ts —— **片区／游标的进程级互斥**（P1 补件）
 *
 * ## 为什么需要（口径来源：核验方退单，不是我方自设）
 * `partition.put`／`dropExpired` 是「读整文件 → 追加或筛 → 整体重写」，**无互斥**：
 *   - 两个进程同时写同一片区 ⇒ **静默丢条目**（核验读数：同一文件 `entries` 由 4 变 2，13/14/15/16 消失）；
 *   - 游标同理会被后来者**踩回去**（核验读数：`cursor.json` seq 由 16 之后回退到 10）。
 * 本件把「一次读-改-写」包进一把**跨进程**锁：拿到锁才能动文件；拿不到就**真报错**，
 * 既不静默双写，也不阻塞等待（同步 fs 里等＝空转，本件不做）。
 *
 * ## 协议：先建后扫（不留「建了还没写 pid」的空窗）
 * 锁＝同目录下一个**把 pid 写进文件名**的文件 `<target>.lock.<pid>`（文件名原子可见，无需写内容）：
 *   1. 先建自己的锁文件（`open` 用 `wx`，目标已存在即失败 ⇒ 这次不看）；
 *   2. 再扫同目录的 `<target>.lock.*`：除自己外——
 *      - 持有者 **pid 还活着** ⇒ 删自己的锁、**抛 `CacheError`**（这就是「单进程独占」的拒绝口径）；
 *      - 持有者 **pid 已死** ⇒ 删掉那条陈锁（陈锁判定只靠 pid 存活，**不需要超时阈值**）；
 *   3. 活干完（含抛错）删自己的锁文件。
 * 两个进程都「先建后扫」⇒ 至少一方会看到另一方并让路，不会双双写进同一个文件。
 *
 * ## 数值纪律
 * 本件**没有任何数值阈值**：不设等待时长、不设重试次数、不设陈锁超时；也不取钟。
 * 唯一判据是「文件是否存在」与「pid 是否存活」。
 */
import { type AtomicIo } from './atomic.js';
declare module 'node:fs' {
    function openSync(path: string, flags: 'wx'): number;
    function writeSync(fd: number, text: string, encoding: 'utf8'): void;
    function closeSync(fd: number): void;
}
/** 一个已持有的锁（`path` 为锁文件路径；`release` 幂等）。 */
export interface FileLock {
    readonly path: string;
    readonly released: () => boolean;
    readonly release: () => void;
}
/**
 * 取锁：**建自己的锁文件 → 扫同目录竞争锁 → 别人的 pid 活着就抛**。
 * 抛出的错原文以 `[cache] 并发写被拒：` 起头（调用方与核验方都按这段原文判「拒绝」而不是「静默丢了」）。
 */
export declare function acquireFileLock(target: string, io?: AtomicIo): FileLock;
/** 持锁执行一段同步读-改-写；无论抛不抛都释放（异常原样上抛，不吞）。 */
export declare function withFileLock<T>(target: string, run: () => T, io?: AtomicIo): T;
