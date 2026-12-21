/**
 * core/refusal.ts —— **拒答标识**（⑤，纯函数）
 *
 * 出处：DeepSeek API「构建 Chatbot」的模型内容安全与 `chat-demo` 的处理方式——
 * 命中后 `stop_reason: "refusal"`，**界面用你自己的拒答文案替换已展示的回答**
 * （`chat-demo` 读的是 `message_delta` 里的 `stop_reason`）。
 *
 * 我们走 OpenAI 兼容口，对应字段是 `choices[0].finish_reason`（`content_filter` 等）——
 * 本件只做**判据**：把服务端给的原因翻成"要不要替换、替换成什么"；读回执、改文案是适配层的事。
 *
 * 纪律：
 * - 不读时钟、不读盘；文案可注入（产品口径不写死在这里）；
 * - **只认服务端的原因**，不靠关键词猜"这句话像不像拒答"（猜错的代价是把她正常的话吞掉）；
 * - 原因不认识 ⇒ `refused:false` 并留原文，不假装是拒答。
 */
/**
 * 默认提示语：**沿用次元壁那一句**（世界系统.md L841，一字不改）。
 *
 * 所有者口径（2026-11-27）：安全层是「所有保护角色与用户的机制」的统称；
 * **被模型供应商安全审查拦住，在本设计里就算被次元壁拦住** —— 两者是同一份逻辑，
 * 所以对外只出现一句，不另造「服务商拒绝」这种第三类文案。
 */
export declare const DEFAULT_REFUSAL_COPY = "\u7528\u6237\u7684\u6D88\u606F\u88AB\u4E16\u754C\u62D2\u7EDD\u4E86\u3002";
export interface RefusalReading {
    readonly refused: boolean;
    /** 命中时该显示的文案；没命中为 `null`。 */
    readonly copy: string | null;
    /** 服务端原样给的原因（没给为 `null`）。 */
    readonly reason: string | null;
}
/** 判一条回执是不是拒答。 */
export declare function readRefusal(input: {
    readonly finishReason?: string | null;
    readonly copy?: string;
}): RefusalReading;
/** 把已展示的回答换成拒答文案（命中时）；没命中原样返回。 */
export declare function applyRefusal(text: string, reading: RefusalReading): string;
