/**
 * adapters/ui-api-wired-self-act.ts —— 自主行动（`triggers.selfAct`）的装配：三样输入各回真来源。
 *
 * 从 `ui-api-wired.ts` 按职责拆出：数据件读取、同话题窗三步取数、张力键指认与 `buildSelfActWiring`；
 * 判定与错误文案逐字未改（本件只搬装配，不新造数值）。
 */
import { type IntentSnapshot, type IntentTopic, type SelfActConfig } from '../core/self-act.js';
import type { ProactiveAxes } from '../core/proactive-rate.js';
import type { TriggerWiringOptions } from '../core/main.js';
/** 自主行动判定要的三样（`config` 装配时定；`snapshot`／`topics` 每次判定现取）。 */
export interface SelfActSources {
    readonly config: SelfActConfig;
    readonly snapshot: () => IntentSnapshot;
    readonly topics: () => readonly IntentTopic[];
    /** 〔B-39〕四根人格轴（现取；缺 ⇒ 判定抛，不按 0.5 顶）。 */
    readonly axes: () => ProactiveAxes;
}
/** 装配自主行动时可换的来源（只给自跑／测试换路径；产品装配用缺省值）。 */
export interface SelfActInjection {
    readonly memoryFile?: string;
    readonly snapshotFile?: string;
    readonly lifecycleParamsFile?: string;
    readonly proactiveConfigFile?: string;
    /**
     * 同话题窗口（分钟）——缺省走三步取数（见上「同话题窗」）：注入 → `lifecycle-params.json` 同名键 →
     * 同文件已授权的 `proactiveCooldownMinutes`（口径＝冷却窗内不重复同一话题）。
     */
    readonly topicRepeatWindowMinutes?: number;
}
/** 自主行动的接线读数（随 `/tick`／`/app/open`／`/app/close` 的 `wiring` 块回交）。 */
export interface SelfActWiringReadout {
    /** 是否登记了模块 `self-act`（`false` ⇒ `intent` 产不出，`reason` 写为什么）。 */
    readonly registered: boolean;
    readonly reason: string;
    /** 记忆库条目数（读不到 ⇒ `null`，不填 0 冒充空库）。 */
    readonly memoryRows: number | null;
    /** 本次用的同话题窗口（三步都取不到 ⇒ `null`）。 */
    readonly topicRepeatWindowMinutes: number | null;
    /** 这个窗从哪来（`null`＝没取到）——「数据件条目／入口推导」在读数里分开，不给后续核验留歧义。 */
    readonly topicRepeatWindowMinutesSource: string | null;
}
export declare const isPlainObject: (value: unknown) => value is Record<string, unknown>;
/** 读一份数据件（缺／坏 JSON ⇒ 抛，不静默当空）。 */
export declare const readDataFile: (file: string) => Record<string, unknown>;
/**
 * 装出 `triggers.selfAct`：能装则装（`value` 是模块选项），装不出则 `value=false` 并把原因写清。
 * **不抛**：数据件读不了／断面读不了都折成 `registered:false`＋`reason`（三条生命周期路由照常 200，
 * 缺口在 `wiring.selfAct` 里读得到，不静默）。
 */
export declare function buildSelfActWiring(injection?: SelfActInjection): {
    readonly value: TriggerWiringOptions['selfAct'];
    readonly readout: SelfActWiringReadout;
};
/**
 * `config.selfAct` 三态 → 接线（缺省＝按真实数据件装；`false`＝调用方明确关掉，读数写清）。
 * 与 `createSignalBridge` 原先内联的那段同语义；拆出来只为让建桥本体 ≤80 行。
 */
export declare function selfActWiringOf(injection: SelfActInjection | false | undefined): {
    readonly value: TriggerWiringOptions['selfAct'];
    readonly readout: SelfActWiringReadout;
};
