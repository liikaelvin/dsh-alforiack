/**
 * core/main-dialogue-module.ts —— **世界消息的对话模块**（登记归产品装配；出话体由入口注入；
 * 缺截止时刻 ⇒ 当场拒收并落显式回执，不静默断）。
 */
import type { Signal } from './events.js';
import type { CachePort } from './main-contract.js';
import { type DialogueRequest } from './main-dialogue.js';
import type { TriggerModuleSpec } from './main-trigger-types.js';
/** 对话模块的 id ＝ 它的缓存片区名（`patch.owner` 必须是它）。 */
export declare const DIALOGUE_MODULE_ID = "dialogue";
/** 一次出话的产出：**要说的话**（非空）＋ 用了哪几段／缺哪几段（本层只转述，不补默认值）。 */
export interface DialogueReply {
    readonly text: string;
    readonly used?: readonly string[];
    readonly gaps?: readonly string[];
}
/**
 * **出话体**（`user.said` 与 `world.said` 用**同一个函数实例**＝同一条链）：由入口注入
 * （产品入口的 `/turn` 链＝`runSnapshotTurn` ＋ `composeReplyFromReadings`）。本层不产话、不调模型。
 */
export type DialogueCompose = (input: {
    readonly request: DialogueRequest;
    readonly signal: Signal;
    readonly now: number;
    readonly cache: CachePort;
}) => Promise<DialogueReply> | DialogueReply;
/** 世界消息 → 回应的模块（按**触发器名**监听 `world.said`；折叠与分派归本层）。 */
export declare function worldDialogueModule(options: {
    readonly compose: DialogueCompose;
}): TriggerModuleSpec;
