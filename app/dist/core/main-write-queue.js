/**
 * **单写队列**：所有 `cache.write` 都经这里，一件一件按入队序执行（前一件的 `write` 返回后，下一件才开始）。
 * 于是「两个模块同时算完」也不会出现交错写；失败只记第一件，`drain` 时抛出（不静默当成功）。
 *
 * 〔H39·FB·B8〕**写失败点名到模块**（审计 `h39-B.md` B8：改前只把端口原话存进 `firstError`，
 * `[main] 写队列失败` 这一层没有模块 id，`pump().error` 里看不出是谁写不成）。
 * 改后：捕获时**当场包一层**——模块 id／片区 owner／信号 seq 全部进原文，端口原话**原样**接在后面（不吞、不改写原因）。
 */
export function createWriteQueue(cache) {
    let tail = Promise.resolve();
    let waiting = 0;
    let firstError = null;
    const enqueue = (job) => {
        if (job.owner !== job.moduleId) {
            throw new Error(`越界写：模块「${job.moduleId}」只能写自己的片区，patch.owner=「${job.owner}」（写队列拒收，不代它转手）`);
        }
        waiting += 1;
        const run = tail.then(() => {
            try {
                cache.write(job.owner, job.data, job.trace);
            }
            catch (error) {
                if (firstError === null) {
                    const message = error instanceof Error ? error.message : String(error);
                    firstError = new Error(`写队列失败：模块「${job.moduleId}」写片区「${job.owner}」没落成`
                        + `（信号 seq=${String(job.trace.seq)}／trigger=${job.trace.trigger}）：${message}`);
                }
            }
            finally {
                waiting -= 1;
            }
        });
        tail = run;
        return run;
    };
    const drain = async () => {
        await tail;
        if (firstError !== null) {
            const error = firstError;
            firstError = null;
            throw error instanceof Error ? error : new Error(`写队列失败：${String(error)}`);
        }
    };
    return { enqueue, drain, pending: () => waiting };
}
//# sourceMappingURL=main-write-queue.js.map