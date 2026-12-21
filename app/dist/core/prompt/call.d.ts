import { type PromptKind, type WakeForm } from './kinds.js';
import type { TrimKind, RenderedPrompt } from './render.js';
import type { AtomicIo } from '../cache/atomic.js';
import type { Llm } from '../../ports/llm.js';
import type { LlmMessage } from '../../types/llm.js';
import type { Timestamp } from '../../types/time.js';
import type { MillisecondSource } from '../../types/model-wiring.js';
/** 调用记录落哪个缓存片区（§3.6 原字）。 */
export declare const PROMPTS_PARTITION = "prompts";
/** 一条调用记录：**恰好这九个键**（§3.6 所列，不多不少）。 */
export interface PromptRecord {
    readonly kind: PromptKind;
    readonly model: string;
    readonly inputChars: number;
    readonly budget: number;
    readonly trimmed: readonly TrimKind[];
    readonly ms: number;
    readonly raw: string;
    readonly ok: boolean;
    readonly error: string | null;
}
/** 落记录的写口（`at`＝本次调用开始时刻，由注入时钟给，不取 `Date.now()`）。 */
export type PromptRecordWriter = (record: PromptRecord, at: number) => void;
/** 缓存 `prompts` 片区的写口（用缓存层既有的唯一写 API `openPartition().put()`，不新开写入口）。 */
export declare function promptPartitionWriter(root: string, io?: AtomicIo): PromptRecordWriter;
/** **C2 · 记录自洽尺子**（写侧与读侧共用一条，`ok` 与 `error` 必须成对）：
 *  - `ok:true` ⇒ `error` 必须是 `null`；
 *  - `ok:false` ⇒ `error` 必须是**非空原文串**（抛错原文／尺子原文／`skipped：<原因>`）。
 *  为什么要有这条：一次调用**失败**却落了「`ok:false` 且 `error` 空」的记录，读回来与成功无从区分，
 *  于是「判了该压却没人压／失败了没人看得见」这种静默形态照样成立。此尺子过不了就**抛**，不静默归类。
 *  （口径见 `core/memory/compress.ts` 的「C2」小节：三态＝`ok`／`skipped：<原因>`／`error：<原文>`。） */
export declare function assertRecordCoherent(record: PromptRecord, where: string): void;
/** 读回 `prompts` 片区（核验／自验用；逐条按记录形状**＋自洽尺子**校验，坏条目点名抛）。 */
export declare function readPromptRecords(root: string, io?: AtomicIo): readonly PromptRecord[];
/** 调用失败（统一层抛这个；消息点名 kind，且记录已先落）。 */
export declare class PromptCallError extends Error {
    constructor(message: string);
}
/** 一次调用的输入。 */
export interface CallOptions {
    readonly llm: Llm;
    /** 毫秒源（适配层给；本层不取 `Date.now()`、不起定时器）。 */
    readonly clock: MillisecondSource;
    readonly writer: PromptRecordWriter;
    readonly deadline: Timestamp;
    /** 覆盖渲染产物里的 user 消息（缺省＝产物自带的那条）。 */
    readonly messages?: readonly LlmMessage[];
    /** 〔H93·cw〕`wake` 的形态（`asleep` 只收单值／`dream` 只收两值；不给＝两形态皆可）。 */
    readonly wakeForm?: WakeForm;
}
/** 一次调用的结果（`raw` 与记录里同一份）。 */
export interface CallResult {
    readonly text: string;
    readonly raw: string;
    readonly ms: number;
    readonly record: PromptRecord;
    readonly maxReplyChars: number;
}
/**
 * 调一次模型并落一条记录。**不重试**：
 * - `complete` reject ⇒ 记录 `ok:false`／`error`／`raw:''` ⇒ 抛 `PromptCallError`（点名 kind 与 model）；
 * - 输出过不了统一层校验 ⇒ 记录 `ok:false`／`error`／**`raw` 原文** ⇒ 抛 `PromptCallError`；
 * - 合规 ⇒ 记录 `ok:true`／`raw` 原文 ⇒ 返回**校验后的正文**（首尾空白已去）。
 */
export declare function callModel(kind: PromptKind, rendered: RenderedPrompt, opts: CallOptions): Promise<CallResult>;
/**
 * 〔R97〕给**已经发生过**的一次调用补一条成功记录（唯一用途：检索循环第一段**直接给了台词**那条路）。
 *
 * 为什么需要它：第一段走的是裸 `complete`（它的回答可能是结构化请求，过不了台词校验），所以那一次调用
 * 不经过 `callModel`；可是当那一句就是台词时，**记录仍要落**（§3.6：每次调用必须留记录）。
 * 记录形状与 `callModel` 成功支**同一份** `recordOf`（本件不另写第二份），调用方只在真拿它当台词时才掉用。
 */
export declare function recordCompletedCall(kind: PromptKind, rendered: RenderedPrompt, raw: string, ms: number, writer: PromptRecordWriter, at: number): PromptRecord;
