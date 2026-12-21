import { type CognitionState } from '../core/cognition/index.js';
import type { CognitionStatement } from '../types/cognition.js';
import type { Llm } from '../ports/llm.js';
import type { ClockSource } from '../ports/clock.js';
import { RENDER_SYSTEM_PROMPT, pronounOfSex, renderSystemPromptOf } from './init-render-prompt.js';
export { RENDER_SYSTEM_PROMPT, pronounOfSex, renderSystemPromptOf };
/** 认知层落点（认知层此前无持久化 ⇒ 本单新建的状态文件；schema 见下）。 */
export declare const COGNITION_STORE_FILE = "app/runtime/cognition.json";
export declare const COGNITION_STORE_SCHEMA = "cognition-store/v1";
/** 条目 `text` 的上限（**逐字取简报**：「≤80字」）。超了**截断并标记**（`truncated:true`），不静默。 */
export declare const RENDER_TEXT_MAX_CHARS = 80;
/** 提示词版本串（改动提示词就改它；读数里带出来）。 */
export declare const RENDER_PROMPT_VERSION = "r37-render/v4";
/** 一条草案（`id` 由内容派生 ⇒ 幂等）。 */
export interface RenderItem {
    readonly id: string;
    readonly kind: 'memory' | 'cognition';
    readonly text: string;
    readonly why: string;
    readonly about: 'user' | 'self' | 'world';
    /** `text` 原样超 80 字 ⇒ 截断并置 `true`（不静默）。 */
    readonly truncated?: boolean;
}
/** `POST /init/render` 的响应体。 */
export interface RenderResponse {
    readonly ok: true;
    readonly note: string;
    readonly items: readonly RenderItem[];
    readonly raw: string;
    readonly elapsedMs: number;
    readonly model: {
        readonly source: string;
        readonly promptVersion: string;
        readonly calls: number;
    };
    readonly notes: readonly string[];
}
/** 解析失败：**原文一起带走**（路由据此回 400 ＋ `raw`）。 */
export declare class RenderParseError extends Error {
    readonly raw: string;
    readonly code = "render-parse-failed";
    constructor(message: string, raw: string);
}
/** 坏请求（空长文／缺 deadline／条目形状不对）⇒ 400。 */
export declare class RenderBadRequest extends Error {
    readonly code = "render-bad-request";
    constructor(message: string);
}
/**
 * 条目身份键：`kind|about|text` 的 sha256 前 12 位（同一内容 ⇒ 同一 id ⇒ 重跑幂等）。
 *
 * 〔2026-12-09 所有者〕**记忆条目用种子前缀**（`mem-seed-r37-…`）：
 * 建档写下的「初始记忆」与 `core/init/memory-seed.ts` 产出的种子是同一类东西，
 * 而检索侧只对 `mem-seed-` 起头的条目启用 §5.2 那套「第一次被想起时现算 weight／arousal／at」
 * （`core/memory/inject.ts:seedCellsOf`）。
 * 改前这里用 `mem-r37-…` ⇒ 那些条目恒缺 `weight`／`at` ⇒ 被检索判「缺检索依据」整库半数不可用
 * ⇒ 用户写进「初始记忆」的东西**永远想不起来**，看起来就像「全都进了认知层」。
 */
export declare function itemIdOf(kind: string, about: string, text: string): string;
/**
 * 把模型回复解析成条目（**严格**：一行一个 JSON；任何一行不成形 ⇒ `RenderParseError`，带原文）。
 * 不修剪、不补字段、不猜：`kind`／`text`／`why`／`about` 少一样或取值不在枚举内 ⇒ 抛。
 */
export declare function parseRenderReply(raw: string): {
    readonly items: readonly RenderItem[];
    readonly notes: readonly string[];
};
/** `POST /init/render` 的读法：**恰好一次**模型调用；空长文／缺截止时刻前就拒，不进模型。 */
export declare function renderOf(input: {
    readonly llm: Llm;
    readonly clock: ClockSource;
    readonly body: unknown;
}): Promise<RenderResponse>;
/** 用户消息：自由描述原文 ＋（可选）档案摘要（只递字段，不改写）。 */
export declare function renderUserContent(freeText: string, profile: unknown): string;
/** `POST /init/render/confirm` 的入参条目（**可删减**：只写调用方给的那几条）。 */
export interface ConfirmItem {
    readonly id?: string;
    readonly kind: 'memory' | 'cognition';
    readonly text: string;
    readonly why?: string;
    readonly about: 'user' | 'self' | 'world';
}
export interface ConfirmResponse {
    readonly ok: true;
    readonly note: string;
    readonly written: readonly {
        readonly kind: string;
        readonly id: string;
        readonly where: Record<string, unknown>;
    }[];
    readonly skipped: readonly {
        readonly itemId: string;
        readonly code: string;
        readonly reason: string;
    }[];
    readonly stores: {
        readonly memory: string;
        readonly cognition: string;
    };
}
/** 认知层文件形状：`{schema, slots:{self:[…], user:[…], world:[…]}}`，条目就是冻结形状 `CognitionStatement`。 */
interface CognitionFile extends Record<string, unknown> {
    readonly schema: string;
    readonly slots: Readonly<Record<string, readonly CognitionStatement[]>>;
}
export declare function emptyCognitionFile(): CognitionFile;
/** 读认知层状态（缺文件 ⇒ 空；坏文件 ⇒ 抛，**不静默清空**）。 */
export declare function readCognitionFile(path: string): CognitionFile;
/** 认知层一个槽位的 `CognitionState`（认知层是纯函数：状态由调用方持有 ⇒ 这里就是那个持有者）。 */
export declare function cognitionStateOf(file: CognitionFile, slot: string): CognitionState;
/**
 * `POST /init/render/confirm`：**一条一条写**，失败的逐条报，重复提交幂等。
 * - `memory` ⇒ `writeMemoryEntries`（按 id 合并；已存在 ⇒ `skipped:already-present`，文件字节不变）；
 * - `cognition` ⇒ `writeCognitionUnique`（认知层唯一写入门）→ 整份 `slots` 原子落盘；
 *   已存在同 id ⇒ `skipped:already-present`（不改写、不新增历史）。
 */
export declare function confirmOf(input: {
    readonly body: unknown;
    readonly memoryPath?: string;
    readonly cognitionPath?: string;
    /** 确认这一刻（入口那只钟给；不给 ⇒ 取此刻）。 */
    readonly atSeconds?: number;
}): ConfirmResponse;
/** `GET /init/render/state`：两边各查回一次（证明真落进去了；页面确认后据此转正式条目）。 */
export declare function readStateOf(input: {
    readonly memoryPath?: string;
    readonly cognitionPath?: string;
}): Record<string, unknown>;
