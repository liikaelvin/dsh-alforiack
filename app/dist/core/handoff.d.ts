/**
 * core/handoff.ts —— **三方交接**（她 → 该档案指定的 DSH 会话 → 回话）· 纯函数、零 I/O
 *
 * ## 口径（不在本件）
 * `team/spec-work-detach.md` §二／§三／§七 ＋ `team/DECISIONS-xinyun.md` #81：
 * - 三方各自独立（用户／她／那个会话里的 agent），**只靠说话传递**；
 * - 她先留一句（「你等一下，我找人帮帮忙。」）⇒ 平台把她要办的事**转述**过去；
 * - 对方的回话**作为一条消息进她的对话**（与用户说话同性质，可触发一轮）；
 * - 回话可以来回几轮；每个档案指定**自己的**那个会话；用哪个 agent 无所谓。
 *
 * ## 本件只做「形状」
 * 不读盘、不写盘、不取钟、不联网：会话 id 的取法、转述怎么措辞、回话怎么变成一条消息，
 * 全在这里；**真正把话送出去的通道**是 `adapters/handoff-session.ts` 的注入端口
 * （没有通道就抛点名错误，不假装送到了）。
 */
/**
 * 一次交接送过去的东西：**字 或 位置，二选一**（所有者 2026-11-28：
 * 「因为通道只传文字，文件或图片这种，两边都在电脑上，给个位置各自去读」）。
 */
export interface HandoffContent {
    readonly text?: string;
    readonly path?: string;
}
/** 一次交接：送去哪个会话、送什么。 */
export interface HandoffRelay {
    /** 档案指定的那个会话（DSH 里的 sessionId）。 */
    readonly sessionId: string;
    /** 要送过去的那一样（字或位置）。 */
    readonly content: HandoffContent;
}
/** 回话进入她对话时的形状（与「用户说了一句」同形：`role` 只有 user／assistant）。 */
export interface HandoffReplyMessage {
    readonly role: 'user';
    readonly content: string;
}
/** 转述的开头那句（给对面看的人话；不要求对面知道"她"是谁）。 */
export declare const HANDOFF_RELAY_PREFIX = "\u6211\u8FD9\u8FB9\u60F3\u8BF7\u4F60\u5E2E\u4E2A\u5FD9\uFF1A";
/** 转述的结尾那句（说明回话方式，免得对面写成长篇报告）。 */
export declare const HANDOFF_RELAY_TAIL = "\u529E\u5B8C\u4E4B\u540E\uFF0C\u7528\u4E00\u4E24\u53E5\u8BDD\u544A\u8BC9\u6211\u7ED3\u679C\u5C31\u884C\u3002";
/** 回话进对话时的前缀（对面是谁，她读得到；用户看不到这一条，见规格 §一③）。 */
export declare const HANDOFF_REPLY_PREFIX = "\uFF08\u6211\u627E\u7684\u4EBA\u56DE\u8BDD\u4E86\uFF09";
/**
 * 回话**能内联进消息**的字数上限（所有者 2026-11-28：「要是太长了就写进文件给路径让她读」）。
 * 超过它就必须落到文件、消息里只留路径＋开头一小段；**不静默截断**。
 */
export declare const HANDOFF_REPLY_INLINE_MAX = 1200;
/** 落文件时消息里保留的开头字数（她如今没有读文件的工具，这段是她能直接看见的部分）。 */
export declare const HANDOFF_REPLY_HEAD = 200;
/**
 * 从档案索引里取「该档案指定的会话 id」（`archives/index.json` 的 `list[*].handoffSessionId`）。
 *
 * - 档案不存在／没配／配了空串 ⇒ **`null`**（如实说「这个档案没指定人」，不编一个会话）；
 * - 索引形状坏 ⇒ 抛并点名（不静默当没配）。
 */
export declare function handoffSessionIdOf(index: unknown, archiveId: string): string | null;
/**
 * 组一次**转述**：她用自己的话说一遍要办的事。
 *
 * - `what`＝她要办的那件事（提示词意义上的"一句话说得清"）；
 * - `herLine`＝她留在界面上那句（可空；空了就只转述事由）——
 *   带上它是为了让对面知道"她是怎么跟用户交代的"，不改变要办的事。
 * - 两样都空 ⇒ 抛（不许转述一件没有内容的事）。
 */
export declare function handoffRelayTextOf(input: {
    readonly what: string;
    readonly herLine?: string;
}): string;
/**
 * 把回话变成**一条消息**（进她的对话）。
 *
 * 空回话 ⇒ `null`（不造一条空消息、也不是"他说了空的"）；空白裁剪后原样保留正文。
 *
 * **太长就落文件**（所有者原话：「要是太长了就写进文件给路径让她读」）：
 * - 超过 {@link HANDOFF_REPLY_INLINE_MAX} 字 ⇒ 必须给 `spill`（把正文写到盘上、返回路径）；
 * - 没给 `spill` ⇒ **抛并点名**（不静默截断、也不悄悄只给开头）；
 * - 落文件后消息＝前缀 ＋「正文太长，写在 <路径>」＋开头 {@link HANDOFF_REPLY_HEAD} 字（她现在没有读文件的工具，
 *   这段是她能直接看见的部分）。
 */
export declare function handoffReplyMessageOf(reply: string, spill?: (text: string) => string): HandoffReplyMessage | null;
/** 一次交接的完整入参（会话 id 已由调用方从档案配置取好）。 */
export interface HandoffRequest {
    readonly sessionId: string;
    /** 要送过去的那一样：字（她说的）或位置（文件／图片的绝对路径）。 */
    readonly content: HandoffContent;
}
/**
 * 校验「字 或 位置，二选一」：两个都给／都不给 ⇒ 抛并点名（不猜、不替她选）。
 * 给位置时必须是**绝对路径**（两边各自去读，相对路径没意义）。
 */
export declare function checkedContentOf(content: HandoffContent): HandoffContent;
/** 组出 `HandoffRelay`（没配会话 ⇒ 抛点名错误：不许拿一个空 id 去敲门）。 */
export declare function relayOf(request: HandoffRequest): HandoffRelay;
/**
 * 对面推回来的东西变成**一条消息**（进她的对话，与用户说话同路径）。
 *
 * - 字 ⇒ 前缀＋正文；太长（> {@link HANDOFF_REPLY_INLINE_MAX}）⇒ 必须给 `spill`（落文件、给路径）；
 * - 位置 ⇒ 前缀＋「东西在 <路径>」——**不读它、不搬字节**，两边都在同一台机器上，谁要谁自己去读。
 */
export declare function handoffInboundMessageOf(content: HandoffContent, spill?: (text: string) => string): HandoffReplyMessage | null;
