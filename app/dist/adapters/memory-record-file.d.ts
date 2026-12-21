import { type RecordAppendReading, type SourceLine } from '../core/memory/record.js';
/** 剧本目录（相对 cwd；与 `topic-store.json` 同一套相对路径口径）。 */
export declare const MEMORY_RECORD_DIR = "app/runtime/records";
/** `appendRecordLines` 的入参。 */
export interface MemoryRecordWriteInput {
    /** 这一批行发生的时刻（epoch 秒）：既用来**选当天的文件**，也写成每行的**行首时刻**（R1）。 */
    readonly atEpochSeconds: number;
    /** 已经拼好的行文本（`core/memory/record.ts` 的五个构造器给的成品；空串会被过滤掉）。 */
    readonly lines: readonly string[];
    /** 目录（缺省 `MEMORY_RECORD_DIR`；自检／夹具换盘用）。 */
    readonly dir?: string;
}
/**
 * 追加一批行到当天剧本；返回这一次的读数（写了几行、落在哪个文件）。
 *
 * 〔memory-v2 覆盖版·R1〕**每行都带时刻**：`atEpochSeconds` 会被写成行首的 `YYYY-MM-DD HH:MM:SS`。
 * 调用方不用自己拼时刻（行文本构造器只管行文本），打包（`core/memory/pack.ts`）按行首时刻分时段。
 */
export declare function appendRecordLines(input: MemoryRecordWriteInput): RecordAppendReading;
/** `appendSourceLines` 的入参：已经是输入行（`at` 逐行给，打包口径用这个）。 */
export interface MemorySourceLineWriteInput {
    /** 这一批的落点时刻（只用于**选当天的文件**；每行的时刻取 `lines[].at`）。 */
    readonly atEpochSeconds: number;
    readonly lines: readonly SourceLine[];
    readonly dir?: string;
}
/** 追加一批**输入行**（每行自带时刻，写成 `YYYY-MM-DD HH:MM:SS 行文本`）。 */
export declare function appendSourceLines(input: MemorySourceLineWriteInput): RecordAppendReading;
/** 读一份剧本的读数（`exists:false` ⇒ 没写过；`legacy` 是旧格式行，**不认、不迁移**）。 */
export interface MemoryRecordRead {
    readonly file: string;
    readonly exists: boolean;
    /** 按行序解析出来的输入行（已过滤空行）。 */
    readonly lines: readonly SourceLine[];
    /** 旧格式行（行首没有时刻）：原样留在这里供核查，**不进 `lines`**（§二：旧数据不读、不迁移）。 */
    readonly legacy: readonly string[];
    /** 行文本前缀不认识的行（坏行；同样不进 `lines`）。 */
    readonly broken: readonly string[];
}
/** 读当天的剧本并把每行解析成输入行（打包的取料口；坏行不静默丢弃，落在读数里）。 */
export declare function readRecordSourceLines(input: {
    readonly dayKey: string;
    readonly dir?: string;
}): MemoryRecordRead;
/**
 * 〔memory-v2·R7〕**一批**工具行：同一批里同一个工具只写一行（去重）。
 *
 * 为什么要去重：抄写子智能体一次回**十条** `propose_entry` 是常事（实测 `_tmp/g4/route-run` 的剧本里
 * 一次落过 10 行一模一样的 `角色[工作：propose_entry]`）。§9.1 的「行」是**一条记忆**的粒度，
 * 不是「一次子请求」的粒度 ⇒ 同一批同一个工具标识只留一行，排序按首次出现（可复现）。
 *
 * 失败不抛（同 `tryRecordToolLine` 的理由：主流程已经成功了）。
 */
export declare function tryRecordToolLines(input: {
    readonly tools: readonly string[];
    readonly atEpochSeconds: number;
    readonly dir?: string;
}): RecordAppendReading | null;
/**
 * 〔memory-v2·R7〕**只记一行、不发页面块**的工具行（`handoff`／`propose_entry` 这类）。
 *
 * 为什么单独一支：§9.3 要的是「当轮剧本里留一行（带工具标识），不能只当页面动画」；
 * 它**没有**要求这些工具也变成页面上的动画块。`emitToolBlock` 是**页面**通道
 * （`turn-progress.ts` 的「只读、不写盘」纪律），所以这两件工具**不往页面加块**，
 * 只往剧本里写一行 —— 页面行为一个字不变，剧本里却留得下痕迹。
 *
 * **失败不抛**：调它的地方都是「主流程已经成功了」的收尾（找人已送出／抄写已落库），
 * 丢一行记录不该让那件事反过来判失败。失败 ⇒ 返回 `null`，由调用方决定要不要记读数。
 */
export declare function tryRecordToolLine(input: {
    readonly tool: string;
    readonly atEpochSeconds: number;
    readonly dir?: string;
}): RecordAppendReading | null;
