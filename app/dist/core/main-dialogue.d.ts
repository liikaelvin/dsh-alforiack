/**
 * core/main-dialogue.ts —— **对话链的唯一入参形状**：`user.said` 与 `world.said` 同一条链、同形状归一
 * （缺正文／缺「谁说的」⇒ 当场抛，不排空回合）。
 */
import type { EmitRequest } from './main-contract.js';
/** 对话链认的两个事件：用户说的（`user.said`）与世界说的（`world.said`）——**同一条链**。 */
export declare const DIALOGUE_EVENTS: readonly ["user.said", "world.said"];
export type DialogueEvent = (typeof DIALOGUE_EVENTS)[number];
/** 是不是对话事件（收窄；未知串一律 false，不猜）。 */
export declare function isDialogueEvent(value: unknown): value is DialogueEvent;
/** 对话链的**唯一入参形状**（`user.said` 与 `world.said` 逐字段同义；来源见 `R2` 段注释）。 */
export interface DialogueRequest {
    readonly event: DialogueEvent;
    /** 这句话（世界消息＝世界那条提示的**逐字原文**；用户消息＝用户打的那句）。 */
    readonly sentence: string;
    /** 谁说的（用户＝`{speaker:'user',kind:'user'}`；世界＝`{speaker:'world',kind:'world'}`）。 */
    readonly from: {
        readonly speaker: string | null;
        readonly kind: string | null;
    };
    /** 她的回应记进记忆时的 `who`（世界消息那条＝`{speaker:'她',kind:'role'}`；用户那条没有这个键）。 */
    readonly replyWho: {
        readonly speaker: string;
        readonly kind: string;
    } | null;
    /** 宿主给的**绝对**截止时刻（epoch 秒）；缺 ⇒ `null`（不发明预算）。 */
    readonly deadlineEpochSeconds: number | null;
    /** 世界消息的类型（`sleep`／`wake`）；用户消息 ⇒ `null`。 */
    readonly worldKind: string | null;
}
/**
 * 一条对话信号 → `DialogueRequest`。**缺关键项就抛**（点名缺什么，不排空回合）：
 * - 事件不在 `DIALOGUE_EVENTS` ⇒ 抛；
 * - `sentence` 不是非空串 ⇒ 抛（世界消息与用户那句都必须有正文）；
 * - `who` 不是对象或 `speaker` 不是非空串 ⇒ 抛（「谁说的」不许缺）。
 */
export declare function dialogueRequestOf(input: {
    readonly event: DialogueEvent;
    readonly payload: Readonly<Record<string, unknown>>;
}): DialogueRequest;
/** 一条 emit 若是对话事件，就按**同一入参形状**校验（缺正文 ⇒ 抛，不排空回合）。 */
export declare function assertDialogueEmit(moduleId: string, emit: EmitRequest): void;
