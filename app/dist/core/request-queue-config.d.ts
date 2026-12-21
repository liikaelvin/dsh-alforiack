/** 数据件路径（工作区根相对，与 `core/trigger/support/config.ts:TRIGGER_CONFIG_FILE` 同一口径）。 */
export declare const REQUEST_QUEUE_CONFIG_FILE = "app/data/request-queue.json";
/** 数据件的 `kind`（对不上 ⇒ 抛）。 */
export declare const REQUEST_QUEUE_CONFIG_KIND = "request-queue";
/** 读出来的配置（只有上限与其出处；排序规则不在数据件里）。 */
export interface RequestQueueConfig {
    readonly kind: typeof REQUEST_QUEUE_CONFIG_KIND;
    /** 队列上限（条，正整数）。 */
    readonly capacity: number;
    /** 上限的出处（非空串，读数原样带出）。 */
    readonly source: string;
    /** 数据件自己的说明（可空串；不参与判定）。 */
    readonly note: string;
}
/** 读并校验数据件；缺／坏 ⇒ 抛（带路径与字段名，不补默认值）。 */
export declare function readRequestQueueConfig(file?: string): RequestQueueConfig;
