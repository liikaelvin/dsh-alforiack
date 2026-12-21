/**
 * lib/opening-placeholder.js —— 开场占位轮（让新建会话脱离 DSH 的 blank 状态）
 *
 * 背景（2026-12-17 讨论）：
 *   DSH 把「尚未开始任何 turn」的会话判定为 blank（`turnBoundary.lastTurn === 0`）。
 *   blank 会话不落内容、在会话列表里不可用（重启后挂在未命名分组、切换就消失）。
 *   所以建档后要让它真的「有过一轮」——但这一轮不应属于她，也不应属于用户。
 *
 * 做法（两段）：
 *   1. 建档成功后由 onboarding 发一条占位 prompt（`OPENING_PROMPT_TEXT`）发起首轮，
 *      让 DSH 的 turn 边界成立（lastTurn ≥ 1）。
 *   2. loop-bridge 认出这是占位轮：**不提交**（不进 chat-log/记忆/状态/回合），
 *      并在该轮结束时用 DSH 官方 surface `replace` 把 user/assistant 两条消息从
 *      surface 里遮掉，只留一条系统提示占位（`OPENING_SYSTEM_NOTICE_TEXT`）——
 *      下一轮 deriveMessages() 看不到这轮的回复，两边视角都当它没发生。
 */

/** 发起占位轮时送出的 prompt 文本；loop-bridge 用它识别占位轮。 */
export const OPENING_PROMPT_TEXT = '（新的对话）';

/** 用 surface replace 换上的系统占位提示文本。 */
export const OPENING_SYSTEM_NOTICE_TEXT = '（新的对话）';

/** 判断一条 user 消息文本是否就是占位 prompt。 */
export function isOpeningPromptText(text) {
  return typeof text === 'string' && text.trim() === OPENING_PROMPT_TEXT;
}
