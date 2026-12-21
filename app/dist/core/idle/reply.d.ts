import type { IdleAction } from './limits.js';
/** 一次解析成功的结果。 */
export interface IdleReply {
    readonly action: IdleAction;
    /** `action='message'` 时的 1–3 条（去掉首尾空白；每条非空）。其余动作 ⇒ `[]`。 */
    readonly messages: readonly string[];
    /** `action='diary'` 时的正文；其余动作 ⇒ `''`。 */
    readonly diary: string;
    /** 模型原文（留档用，不改写）。 */
    readonly raw: string;
}
export type IdleParseResult = {
    readonly ok: true;
    readonly reply: IdleReply;
} | {
    readonly ok: false;
    readonly reason: string;
    readonly raw: string;
};
/**
 * 解析她的那一句 JSON。
 * 规则见文件头；**任何不合规都返回 `{ok:false}` 带原因**，不抛、不猜、不替她改条数。
 */
export declare function parseIdleReply(raw: string): IdleParseResult;
