/**
 * core/main-self-act.ts —— `self-act` 模块：打开即起算冷却 ＋ 感情段后判是否开口（T5 的纯判定）。
 */
import { type IntentSnapshot, type IntentTopic, type SelfActConfig } from './self-act.js';
import type { ProactiveAxes, RateMemory } from './proactive-rate.js';
import type { TriggerModuleSpec } from './main-trigger-types.js';
/** `self-act` 的片区名（＝模块 id ＝缓存片区）。 */ export declare const SELF_ACT_MODULE_ID = "self-act";
/** `self-act` 的模块本体（T5 的纯判定 ＋ 「打开后冷却起算」这一条硬口径）。 */
export declare function selfActModule(options: {
    readonly config: SelfActConfig;
    readonly snapshot: () => IntentSnapshot;
    readonly topics: () => readonly IntentTopic[];
    readonly memory?: () => readonly RateMemory[];
    /** 〔B-39〕四根人格轴（由装配点现取；缺 ⇒ 判定抛，不按 0.5 顶）。 */
    readonly axes: () => ProactiveAxes;
}): TriggerModuleSpec;
