/**
 * core/handoff-request.ts —— 她「找人」的那一句怎么被读成一次交接（纯函数、零 I/O）
 *
 * ## 口径
 * 她的工具通道就是**台词里单独一行**（与 `〔检索〕工具｜关键词` 同一套先例，见 `retrieval-round.ts`）。
 * 找人这一件写成：
 *
 * ```
 * 〔找人〕要把这件事说给它听的话
 * 〔找人〕D:\某个\文件.png          ← 给位置也行：两边各自去读
 * ```
 *
 * ## 本件只做「读她的意思」，不做「送」
 * 送是 `adapters/handoff-session.ts` 的事（只送不等；回话由门铃推回产品入口）。
 * 本件不读盘、不写盘、不取钟；解不出来的一律进 `rejected` 并点名，**不猜**。
 */
import { type HandoffContent } from './handoff.js';
/** 她的台词里用来点名「找人」的那一行开头（与 `〔检索〕` 并列，互不混淆）。 */
export declare const HANDOFF_REQUEST_MARK = "\u3014\u627E\u4EBA\u3015";
/** 一句请求：要送过去的那一样（字或位置）。 */
export interface HandoffRequestLine {
    /** 原样那行（留档用）。 */
    readonly raw: string;
    readonly content: HandoffContent;
}
/** 解不出来的那一行＋原因（不静默丢）。 */
export interface RejectedHandoffLine {
    readonly raw: string;
    readonly reason: string;
}
/**
 * 从她的台词里解出「找人」请求：**按出现顺序**、一行一条。
 *
 * - 只认以 `〔找人〕` 开头的行（允许行首空白）；其余行一律不算；
 * - 正文空 ⇒ 拒（不派一件没有内容的事）；
 * - 正文里出现换行不会被拆开（一行就是一条）；
 * - 位置必须是绝对路径（校验在 `core/handoff.ts:checkedContentOf`）。
 */
export declare function parseHandoffLines(modelText: string): {
    readonly requests: readonly HandoffRequestLine[];
    readonly rejected: readonly RejectedHandoffLine[];
};
/**
 * 她的台词里**去掉**「找人」那几行（那些是给工具看的，不是给她说给对方听的话）。
 * 其余逐字保留（含空行），不做美化。
 */
export declare function withoutHandoffLines(modelText: string): string;
/**
 * 〔DECISIONS #81〕提示词里的**「找人」那一段**（只在通道接上时进 system）。
 *
 * 为什么必须有它：她的工具表里写着「找人／写 一句话，或者一个位置」，但**字面标记**（`〔找人〕`）
 * 只活在她的台词协议里，不教她她不可能凭空写对——而解不出来的一行只会留在对话里，等于这个功能不存在。
 *
 * 逐条对应本件的解析规则（`parseHandoffLines`）：单独一行、一行一件、绝对路径当位置、不念给用户听。
 */
export declare function handoffAskSection(): string;
