/** 建档播种的回执（`written:false` ⇔ 已有更晚的 `lastSeenAt`，一个字没写）。 */
export interface LifecycleSeedReceipt {
    readonly written: boolean;
    readonly path: string;
    readonly at: number;
    readonly reason: string;
    /** 写完之后台账里读到的 `lastSeenAt`（回读，不假装写成了）。 */
    readonly lastSeenAt: number | null;
}
/**
 * **把建档时刻写进 `lifecycle.lastSeenAt`**（与断面 `at` 同一个数）。
 *
 * @param input.at 建档那一刻（epoch 秒；`/init/confirm` 的 `resolvedAt`）
 * @param input.cacheRoot 缓存片区根（缺省＝产品根，由调用方传 `config.cacheRoot ?? MAIN_CACHE_ROOT`）
 * @throws `at` 不是有限数（不猜一个时刻）
 */
export declare function seedLifecycleLastSeenAt(input: {
    readonly at: number;
    readonly cacheRoot: string;
    readonly trigger?: string;
}): LifecycleSeedReceipt;
