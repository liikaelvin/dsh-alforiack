/**
 * adapters/ui-api-chat-log.ts —— **`GET /chat/log`**（聊天记录回放；只读）
 *
 * ## 端点契约
 * ```
 * GET /chat/log?limit=<行数，可选>
 *   ⇒ { code:'ok', result:{ lines:[{at, who:'user'|'her', text}], gaps:[…], source } }
 * ```
 *
 * ## 三条口径
 * 1. **只读**：本路由不写盘、不改状态（写侧在 `adapters/chat-log-wire.ts:appendChatLines`，
 *    调用点是既有的 `POST /turn` 内部 ⇒ `WRITE_ACTIONS` 一字未动，仍恰 5 条）。
 * 2. **一档案一份**：落点默认 `app/runtime/chat-log.json`；档案隔离靠运行时目录（一档案一个 runtime 目录），
 *    本路由不认得"档案"这个概念，也不该认得。
 * 3. **文件不在不是错**：新档案没有聊天记录 ⇒ `lines:[]`、200（不 500、不造文件）。
 *
 * ## 与「你不在的时候」的分工
 * 本路由只回**这一轮一轮说过的话**。她独自待着时的动作留痕与主动消息走既有的
 * `GET /absence/traces`（`adapters/ui-api-absence.ts`）——页面把两支按时刻并成一条对话流。
 */
import type { ServiceRoute } from './local-service.js';
/** 路由名（页面脚本用它，不由调用方另写字符串）。 */
export declare const CHAT_LOG_PATH = "/chat/log";
/** 路由配置（全部可选；缺省＝产品落点）。 */
export interface ChatLogRouteConfig {
    /** 聊天记录文件（缺省 `app/runtime/chat-log.json`）。 */
    readonly file?: string;
    /** 最多回多少行（缺省不限；页面自己带 `?limit=`）。 */
    readonly limit?: number;
    /** 「她在等人回话」那枚状态（缺省 `app/runtime/handoff/pending.json`）。 */
    readonly pendingFile?: string;
}
/** **`GET /chat/log`**（只读）。 */
export declare function buildChatLogRoutes(config?: ChatLogRouteConfig): readonly ServiceRoute[];
