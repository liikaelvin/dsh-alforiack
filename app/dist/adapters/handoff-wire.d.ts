import { type DoorbellGet, type DoorbellPost } from './handoff-doorbell.js';
import type { HandoffSend } from './handoff-session.js';
/** 门铃基址（DSH 侧薄桥的缺省口；`product/desktop/handoff-plugin` 的 `cordis.patch.yml` 里同值）。 */
export declare const DOORBELL_BASE_URL = "http://127.0.0.1:19390";
/** 档案索引（相对产品根；后端 cwd＝`product/`）。 */
export declare const ARCHIVES_INDEX_FILE = "archives/index.json";
/** 单次 HTTP 的超时（毫秒）：本机回环，够用；超了如实抛给循环记缺口。 */
export declare const DOORBELL_TIMEOUT_MS = 5000;
/** 装配入参（全部可空；缺省即产品现役口径）。 */
export interface HandoffWireOptions {
    readonly baseUrl?: string;
    readonly archivesIndexFile?: string;
    /** 门铃共享 token（门铃侧 `token: ''` 时不校验 ⇒ 缺省不传）。 */
    readonly token?: string;
    readonly timeoutMs?: number;
    /** 读文件口（自检注入；缺省真读盘）。 */
    readonly readFile?: (file: string) => string;
    readonly post?: DoorbellPost;
    readonly get?: DoorbellGet;
}
/** 出话层要的那一格：送到哪个会话、怎么送。 */
export interface HandoffPort {
    readonly sessionId: string;
    readonly send: HandoffSend;
}
/** 一次装配的结果：端口或缺口（二选一；两者都空＝没尝试／被显式关掉）。 */
export interface HandoffWire {
    readonly port: HandoffPort | null;
    readonly gap: string | null;
}
/**
 * 装配一次「找人」端口。
 *
 * 返回 `{ port: null, gap: <原因> }` 的三条路都在文件头写明了；**不抛**（一轮对话不该因为索引坏而 500）。
 */
export declare function handoffWireOf(options?: HandoffWireOptions): HandoffWire;
/**
 * 装配层用的一格：**有缺口就写一行读数**（`log` 由调用方给，本件不碰 stdout／stderr）。
 * - `options === false`（配置里显式关掉）⇒ 什么都不做、返回 `null`；
 * - 其余同 {@link handoffWireOf}。
 */
export declare function handoffPortOf(options: (HandoffWireOptions & {
    readonly disabled?: boolean;
}) | undefined, log?: (line: string) => void): HandoffPort | null;
