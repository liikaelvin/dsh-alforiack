/**
 * core/awareness-heard.ts —— **「没醒 ⇒ 没听见」的唯一判定口**（A-25；`team/spec-clarity.md` L159–L162）
 *
 * ## 出处
 * - **L159–L162**：「没醒 ⇒ **没听见**」「之前的**仍当没听见**」；
 * - 判定算式**只有一份**：仍在 `core/reply.ts:awarenessReplyVerdict`（六档 ⇒ 回不回），本件**不复制第二份**，
 *   只 `re-export` 它，并把「听见／没听见」这件事整理成**机读读数**供管道（`core/pipeline.ts`）与出话层共用。
 * - `spec-clarity.md` L64：静默（睡着不回）与拒绝（她有权不说）**必须可区分**（守卫 `assertSilenceOrthogonal` 不动）。
 *
 * ## 本件做什么
 * - `heardReadingOf(reading, utterance)`：把「本轮听没听见」算成读数：
 *   `unheard`（没醒 ⇒ 没听见）／`silent`（不回，一个字不说）／`refusal`（她有权不说；**静默路径下恒 false**）／
 *   `text`（静默路径下恒空串）／`reason`（机读码）／`detail`（给人看）。
 * - **不打拒绝语义**：没醒 ⇒ `refusal:false`、`text:''`，且 `gaps` 里只出现「没听见」类事实，**没有**任何拒绝类文案
 *   （判据③：静默路径对拒绝类字样 0 命中，见 `app/scripts/h104-heard-check.mjs`）。
 * - **不回填**：本件**不排队、不缓存、不留补写任务**。没听见的那一轮，消息直接丢弃；后续轮次也不得补写
 *   （spec「之前的仍当没听见」。写入闸在 `core/pipeline.ts` 的 s8／回合末写入处用到本读数）。
 *
 * ## 本件不做什么
 * - 不判档位、不算觉醒度（那是 `numeric/awareness.ts`）；不拼提示词；不写盘。
 */
import { awarenessReplyVerdict } from './reply.js';
/** 唯一判定口（`core/reply.ts:awarenessReplyVerdict` 的**引用再导出**：不复制第二份算式）。 */
export function awarenessVerdictOf(reading, utterance) {
    return awarenessReplyVerdict(reading, utterance);
}
/**
 * **本轮听没听见**（纯函数）：没醒 ⇒ `unheard:true`／`silent:true`／`refusal:false`／`text:''`。
 * 醒着（或被叫醒）⇒ `unheard:false`／`silent:false`／`refusal:false`（拒绝由出话层的 s15 闸判，另有读数）。
 *
 * 读数只搬判定结论，不新造文案：`detail`／`gaps` 逐字来自唯一判定口。
 */
export function heardReadingOf(reading, utterance) {
    const verdict = awarenessVerdictOf(reading, utterance);
    if (verdict.responds) {
        return Object.freeze({
            unheard: false, silent: false, refusal: false, text: '',
            reason: verdict.reason, detail: verdict.detail, gaps: Object.freeze([...verdict.gaps]),
        });
    }
    // 没醒 ⇒ 没听见：静默路径（不是拒绝）。`text` 恒空串、`refusal` 恒 false。
    return Object.freeze({
        unheard: true, silent: true, refusal: false, text: '',
        reason: verdict.reason, detail: verdict.detail, gaps: Object.freeze([...verdict.gaps]),
    });
}
//# sourceMappingURL=awareness-heard.js.map