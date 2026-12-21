/**
 * adapters/turn-time-stamp.ts —— **轮档的时间源留痕**（产品侧中性件；不认识"开发者模式"这个词）
 *
 * ## 它为什么单独一个文件（R48 · 契约 §二「面：代码」）
 * 契约要求「观察窗是独立文件……**产品不 import 它**」。而"这一轮的 now 是真实墙钟还是被偏移过的钟"
 * 这件事，落盘时必须留痕（契约 §七 ②：`timeSource`／`offsetSeconds`／`atReal` 写进既有轮档）。
 * 于是把**判据**放在本件（只认 `ports/clock.ts` 的端口 ＋ 一个可选能力探针），
 * 让产品侧（`adapters/ui-api-wired.ts`）只依赖本件，而**不认识** `adapters/dev-window.ts`：
 * 删掉观察窗那三个文件，产品照样编译、照样跑。
 *
 * ## 它做什么（只有一件事）
 * 钟**带** `timeSource()` 能力 ⇒ 往轮档对象**末尾追加**三格并返回新对象；
 * 钟**不带**这个能力（＝产品默认的真实墙钟）⇒ **原对象原样返回**（同一个引用）。
 * 于是「不设 `PRODUCT_DEV` 时产品输出逐字相同」不是靠 if 判断，而是靠"没有这个能力"这一事实。
 *
 * ## 它不做什么
 * 不改轮档里既有的任何键、不改它们的顺序、不改产品算出的任何值；不读文件、不写文件、不看 env。
 */
/** 探一次钟的口径：不带能力 ⇒ `null`（**不猜**成 `real`）。 */
export function readTimeSource(clock) {
    const probe = clock.timeSource;
    if (typeof probe !== 'function')
        return null;
    const reading = probe.call(clock);
    return {
        source: reading.source,
        offsetSeconds: reading.offsetSeconds,
        atEpochSeconds: reading.atEpochSeconds,
        atRealEpochSeconds: reading.atRealEpochSeconds,
    };
}
/**
 * 轮档留痕：钟带 `timeSource()` 能力时往 `payload` **末尾**追加 `timeSource`／`offsetSeconds`／`atReal`；
 * 否则返回**同一个对象**（落盘字节与加这层之前逐字相同）。
 */
export function stampTimeSource(payload, clock) {
    const reading = readTimeSource(clock);
    if (reading === null)
        return payload;
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload))
        return payload;
    return {
        ...payload,
        timeSource: reading.source,
        offsetSeconds: reading.offsetSeconds,
        atReal: reading.atRealEpochSeconds,
    };
}
//# sourceMappingURL=turn-time-stamp.js.map