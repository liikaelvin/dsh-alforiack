/**
 * core/refresh-config.ts —— **结算配置的严格读法**（纯函数 · 不读文件 · 不读钟）
 *
 * 口径 `team/spec-refresh.md`＋`app/data/refresh-config.json`：结算用到的**每个阈值**只有一个数值源（该 JSON），
 * `core/refresh.ts` 里**没有默认值**；本件把「读进来的对象」验成 `RefreshConfig` 的数值面：
 * **缺字段／非数 ⇒ 抛**（不按 0 顶、不补默认值、不静默跳过 —— RULES §0.4）。
 * 两个可空项（`proactiveCrossThreshold`／`emotionSettleTolerance`）**必须显式写 null**；漏键也算缺字段。
 */
import type { RefreshConfig } from './refresh.js';
/** 配置文件名（`rateConfigFile`／`memoryFile` 指向 `app/data/proactive-config.json` 与 `app/runtime/memory.json`）。 */
export declare const REFRESH_CONFIG_FILE = "app/data/refresh-config.json";
/** 本件只验数值面；`rate`／`memory` 由调用方按两个指针文件注入（此处不复制数值）。 */
export type RefreshNumbers = Pick<RefreshConfig, 'dayCut' | 'skip' | 'consolidation' | 'proactiveCrossThreshold'>;
/** 验过的配置：数值面 ＋ 两个指针文件 ＋ 本件不消费但**必在**的容差（`settle` 不产 `emotion_settle`，键仍须显式写 null）。 */
export interface RefreshConfigFile {
    readonly numbers: RefreshNumbers;
    readonly rateConfigFile: string;
    readonly memoryFile: string;
    readonly emotionSettleTolerance: number | null;
}
/** 把 `app/data/refresh-config.json` 的解析结果验成结算数值面（**缺字段⇒抛**；周期必须 >0，否则回放死循环）。 */
export declare function parseRefreshConfig(raw: unknown): RefreshConfigFile;
