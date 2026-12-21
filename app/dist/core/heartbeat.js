const fail = (message) => { throw new Error(message); };
/** 取一个必须存在的正有限数（缺键／非数／≤0 ⇒ 抛，消息带字段路径）。 */
const positive = (value, path) => (typeof value === 'number' && Number.isFinite(value) && value > 0)
    ? value : fail(`heartbeat 配置字段缺失或非正数：${path}=${JSON.stringify(value) ?? 'undefined'}（不补默认值，见 app/data/proactive-config.json）`);
/** 配置面校验：档位非空且 `arousalUpTo` 严格递增、间隔全正；兜底阈值须显式 `null` 或有限数；冷却须 ≥0。 */
export function assertHeartbeatConfig(config) {
    if (!Array.isArray(config.bands) || config.bands.length === 0)
        fail('heartbeat.bands 缺失或为空（不补默认档位）');
    let previous = -Infinity;
    config.bands.forEach((band, index) => {
        const upTo = band.arousalUpTo;
        if (typeof upTo !== 'number' || !Number.isFinite(upTo) || !(upTo > previous))
            fail(`heartbeat.bands[${String(index)}].arousalUpTo 非数或非严格递增：${JSON.stringify(upTo) ?? 'undefined'}`);
        previous = upTo;
        positive(band.intervalMs, `bands[${String(index)}].intervalMs`);
    });
    const fallback = config.rateFallback;
    if (typeof fallback !== 'object' || fallback === null)
        fail('heartbeat.rateFallback 缺失（阈值未载时须写 threshold:null）');
    positive(fallback.intervalMs, 'rateFallback.intervalMs');
    if (!(fallback.threshold === null || (typeof fallback.threshold === 'number' && Number.isFinite(fallback.threshold))))
        fail(`heartbeat.rateFallback.threshold 必须显式写 null 或有限数：${JSON.stringify(fallback.threshold) ?? 'undefined'}`);
    const cooldown = config.downgradeCooldownMs;
    if (typeof cooldown !== 'number' || !Number.isFinite(cooldown) || cooldown < 0)
        fail(`heartbeat.downgradeCooldownMs 非数或为负：${JSON.stringify(cooldown) ?? 'undefined'}`);
}
/** 唤醒命中的档位：第一个 `arousal <= arousalUpTo` 的档；超出全档 ⇒ 末档（末档＝最急，不夹到 0）。 */
export function heartbeatBand(arousal, config) {
    assertHeartbeatConfig(config);
    return config.bands.find((band) => arousal <= band.arousalUpTo) ?? config.bands[config.bands.length - 1];
}
/** **目标间隔**＝`min(身体节律(唤醒), 开口兜底(率))`；兜底阈值未载（`null`）⇒ 该腿不出（取 `Infinity` 参与 min，不代填阈值）。 */
export function nextIntervalMs(arousal, rate, config) {
    const bodyMs = heartbeatBand(arousal, config).intervalMs;
    const threshold = config.rateFallback.threshold;
    const rateMs = threshold === null || !(rate > threshold) ? Number.POSITIVE_INFINITY : config.rateFallback.intervalMs;
    return Math.min(bodyMs, rateMs);
}
/** **一拍**：升档（目标间隔更短）立即生效；降档（目标更长）须距上次变档满 `downgradeCooldownMs`，否则维持原间隔（防抖）。 */
export function stepHeartbeat(state, input, config) {
    const targetMs = nextIntervalMs(input.arousal, input.rate, config);
    const moved = (reason) => ({ intervalMs: targetMs, targetMs, changed: true, state: { intervalMs: targetMs, changedAt: input.now }, reason });
    const keep = (reason) => ({ intervalMs: state.intervalMs, targetMs, changed: false, state: state, reason });
    if (state === null)
        return moved('首拍无前一间隔 ⇒ 直接取目标间隔');
    if (targetMs === state.intervalMs)
        return keep(`间隔不变（${String(targetMs)}ms）`);
    if (targetMs < state.intervalMs)
        return moved(`升档立即：${String(state.intervalMs)}→${String(targetMs)}ms`);
    // 单位：`now`／`changedAt` 都是**秒**，冷却配置是**毫秒** ⇒ 比较前先换成毫秒。
    // （改前直接拿秒比毫秒：60 秒冷却被放大成 60000 秒 ≈ 16.7 小时，唤醒度降下来也一直按最快档打。）
    const waitedMs = (input.now - state.changedAt) * 1000;
    if (waitedMs >= config.downgradeCooldownMs)
        return moved(`降档：距上次变档 ${String(Math.round(waitedMs))}ms ≥ 冷却 ${String(config.downgradeCooldownMs)}ms，${String(state.intervalMs)}→${String(targetMs)}ms`);
    return keep(`降档被冷却挡下：距上次变档 ${String(Math.round(waitedMs))}ms < 冷却 ${String(config.downgradeCooldownMs)}ms ⇒ 维持 ${String(state.intervalMs)}ms`);
}
//# sourceMappingURL=heartbeat.js.map