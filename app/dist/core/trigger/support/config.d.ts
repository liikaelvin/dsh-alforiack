import { type SignalId } from '../../events.js';
import { type TriggerTaskId } from '../types.js';
/** 数据件路径（工作区根相对，与 `core/main.ts:CURSOR_FILE` 同一口径）。 */
export declare const TRIGGER_CONFIG_FILE = "app/data/trigger-config.json";
/** 数据件版本（读时对不上 ⇒ 抛，不静默当新版读）。 */
export declare const TRIGGER_CONFIG_SCHEMA = "trigger-config/1";
/** 一类任务的数据格。 */
export interface TriggerTaskConfig {
    readonly id: TriggerTaskId;
    /** 翻成哪条**既有**信号（`SIGNAL_IDS` 里的 id，不新造）。 */
    readonly carrier: SignalId;
    /** 数值出处（团队构造·待确认）。 */
    readonly provenance: string;
    readonly note: string;
    /** 阈值（键名归各任务的判定件；全部为有限数，正负由判定件自己再判）。 */
    readonly params: Readonly<Record<string, number>>;
}
/** 整份数据件（`ordered` 是已按 `order` 排好的任务表——发出顺序只认它）。 */
export interface TriggerConfig {
    readonly schema: typeof TRIGGER_CONFIG_SCHEMA;
    readonly provenance: string;
    /** 每格任务记住多少个去重键（尾截断）。 */
    readonly seenLimit: number;
    readonly order: readonly TriggerTaskId[];
    readonly tasks: readonly TriggerTaskConfig[];
    readonly ordered: readonly TriggerTaskConfig[];
}
/** 把未知值读成 `TriggerConfig`（严格；就地校验，不做任何补救）。 */
export declare function parseTriggerConfig(parsed: unknown): TriggerConfig;
/** 读数据件（缺文件／坏 JSON／不合格 ⇒ 抛，点名路径；不补默认值）。 */
export declare function readTriggerConfig(file?: string): TriggerConfig;
/** 取某类任务的数据格（查无 ⇒ 抛；不从别处补）。 */
export declare function taskConfigOf(config: TriggerConfig, id: TriggerTaskId): TriggerTaskConfig;
