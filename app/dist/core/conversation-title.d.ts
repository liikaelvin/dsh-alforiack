/**
 * core/conversation-title.ts —— **会话标题**（③，照 `chat-demo` 的 title 拿来，纯函数）
 *
 * 出处：`chat-demo` 用 API 的 `title: {enabled:true}` 让服务端顺带生成标题（`message_delta` 里回 `title`）。
 * 我们走 OpenAI 兼容口没有这个参数 ⇒ 两支：
 *   ① `buildTitlePrompt()` 交给一次小模型调用（**提示词短、只读对话摘要**）；
 *   ② `fallbackTitle()` 规则兜底（模型没给／超时／空 ⇒ 用第一句用户话裁成短标题）。
 *
 * 纪律：纯函数（不读时钟、不读盘）；标题**不参与后续对话上下文**（只是列表上给人看的）；
 * 不许包含换行、引号、markdown 记号；长度按"字"算（中文一字算一个）。
 */
export declare const TITLE_MAX_CHARS = 20;
/** 交给小模型的那段提示词（短、只要一件事，别学百科）。 */
export declare function buildTitlePrompt(input: {
    readonly firstUser: string;
    readonly firstReply: string;
}): string;
/** 规则兜底：拿第一句用户话裁标题（模型没给时用；不编内容）。 */
export declare function fallbackTitle(firstUser: string): string;
export interface TitleReading {
    /** 最终采用（清洗＋裁字＋保底）。 */
    readonly title: string;
    /** 来源：模型给的／规则兜底。 */
    readonly source: 'model' | 'fallback';
    /** 模型给了但不合格的原因（合格时为 null）。 */
    readonly rejected: string | null;
}
/** 收模型给的标题：清洗、裁字；空或过长到离谱 ⇒ 回退兜底并说明原因。 */
export declare function readTitle(modelTitle: string | null | undefined, firstUser: string): TitleReading;
