/**
 * 〔H39·FC〕**处理器看得见的那一份缓存**：`read`（＋端口的 `expire`，若端口有），**不带 `write`**。
 * - 单点构造：`pump()` 每条信号只造一次，两条道（本地串行／云端并行）共用同一份；
 * - `as unknown as CachePort` 的强制转换只为一件事：`HandlerContext.cache` 的静态类型暂时仍是 `CachePort`
 *   （收窄理由见 `CacheReadPort` 的申报）；**没有第二个地方**造这一份；
 * - 谁在处理器里调 `cache.write` ⇒ 运行时 `TypeError`（不是静默写盘）＋ 报错点名模块（写队列那层不受影响）。
 */
export function handlerCacheOf(cache) {
    const readOnly = {
        read: (owner) => cache.read(owner),
        ...(typeof cache.expire === 'function' ? { expire: (now) => cache.expire(now) } : {}),
    };
    return readOnly;
}
//# sourceMappingURL=main-contract.js.map