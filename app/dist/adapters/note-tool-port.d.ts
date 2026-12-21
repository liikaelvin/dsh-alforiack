/**
 * adapters/note-tool-port.ts —— 把「便签」的四个动作包成 `core/tools/model-tools.ts` 要的 port
 *
 * 分层：core 的工具调度不碰 fs；真正落盘走 `cognition-side-store`（它内部已接唯一写入口
 * `core/persist/store.ts`，写者 `model:character`）。本件只做适配：错误形状统一成 `{ok, reason}`。
 *
 * 时间：`at` 由调用方给（这一拍的时刻，来自请求/触发器）；本件不读钟。
 */
import type { NoteToolPort } from '../core/tools/model-tools.js';
/** 一次工具批次的 port（`at` 固定为这一拍）。 */
export declare function createNoteToolPort(at: number, sidePath?: string): NoteToolPort;
