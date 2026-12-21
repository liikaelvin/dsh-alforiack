/**
 * **系统钟**：唯一读墙钟处。
 * `Math.floor` 把毫秒折成整秒——同一秒内的多次调用给出同一个数（去重口径按秒算，不至于因毫秒抖动换键）。
 */
export function systemClock() {
    return { now: () => ({ __kind: 'timestamp', epochSeconds: Math.floor(Date.now() / 1000) }) };
}
/**
 * **固定钟**（测试／判据用）：给一个数就永远是那个数，读钟次数可数。
 * 它不是「第二条时间源」——它一个墙钟字节都不读。
 */
export function fixedClock(epochSeconds) {
    if (!Number.isFinite(epochSeconds))
        throw new Error(`固定钟必须给有限数（epoch 秒）：${String(epochSeconds)}`);
    let reads = 0;
    return {
        now: () => {
            reads += 1;
            return { __kind: 'timestamp', epochSeconds };
        },
        reads: () => reads,
    };
}
//# sourceMappingURL=clock.js.map