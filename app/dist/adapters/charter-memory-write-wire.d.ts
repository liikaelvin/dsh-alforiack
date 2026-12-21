/**
 * adapters/charter-memory-write-wire.ts —— 〔B1〕**`charter.memory-write` 的三个能力实现 ＋ 接线口**
 *
 * ## 出处
 * `docs/plan-memory-v2-mainline.md` §三（每步先原子写、再回信号）／§四（章程调能力，不调模块名）／
 * §五（`charter.memory-write`＝记录落盘 → 打包成块 → 索引链引用）／§十 B1。
 *
 * ## 本件只做三件事
 * 1. **注册三个能力**（名字由 `core/charter/memory-write.ts` 给死）：
 *    `memory.record.append`／`memory.block.pack`／`memory.index.chain`；
 * 2. **每步的落盘顺序写死**：先写产物（记录追加／区块写 `topic-store`／写 `memory-index`）→
 *    再**原子写**本步产出封套（`core/charter/output.ts`，带 `at/runId/stepId/prev`）→ 最后回信号；
 * 3. **接上一步的引用**：`prev` 一类只记**文件路径**（§三.4「因果从文件重建」），不传对象、不调别的模块。
 *
 * ## 幂等（`(runId, stepId)`；§三.3）
 * | 步 | 判据 |
 * |---|---|
 * | `record.append` | 封套已在且 `(runId,stepId)` 对 ⇒ 直接回成功，**不追加**；封套丢了也靠**内容判重**兜住：当天剧本末尾已有同一批 `(at, kind, text)` ⇒ 不重复追加 |
 * | `block.pack` | 封套同款；另加 `packIntoChain` 自带「同段已打过包 ⇒ `already-packed`，不重复追加」 |
 * | `index.chain` | 封套同款；`withChainRefOf` 是**幂等改写**（同 `ref` 同 `blockId` 再写一遍逐字相同） |
 * ⇒ 断电重跑同一步：**不重复记录、不重复块、不重复链引用**。
 *
 * ## 复用（不写第二套算法）
 * - 记录追加：`adapters/memory-record-file.ts:appendRecordLines`／`readRecordSourceLines`；
 * - 打包：`core/memory/pack.ts:packIntoChain`（`docs/memory-v2.md` §3-R1 的唯一实现，本件不改一行）；
 * - 区块落盘：`adapters/topic-store-file.ts:readTopicStore`／`writeTopicStore`；
 * - 索引：`core/memory/index-store.ts:withChainRefOf` ＋ `adapters/memory-index-file.ts`；
 * - 词元：`core/memory/token-index.ts:extractTokens`（与 `pack-wire.ts` 的缺省同一份；可注入）。
 *
 * ## 本件不做什么
 * 不判断「该不该跑这一章程」、不选步骤、不重试（重试是调度器执行章程的 `onError`）；
 * 不碰 `tidy`／`belief`／`merge`／`forget`（B2+ 的写域）；不改 `docs/memory-v2.md` 的任何口径。
 *
 * ## 已知边界（B1 只落写链，不改触发位置）
 * `packIntoChain` 的口径是「**同段只打一次包**」（`core/memory/pack.ts` 文件头第 3 条：追加即不可改）。
 * 派单给的触发是「每轮结束后」⇒ 一个时段**第一次**跑章程时就落块，同段后续轮次的行只进剧本、不再进块。
 * 正确的打包投递点是**时段收尾**（`docs/memory-v2-mainline.md` §五 的 tidy 链）：那里用**同一本章程**
 * ＋ **同一套能力**（`scheduler.run(runId)` 从台账续跑第 2／3 步即可），本批不改那个触发点（B2／B4 的写域）。
 * ⇒ 默认 legacy 不受影响；flag 开时这条口径差如实记在这里，不假装它是最终形态。
 */
import type { CharterRequest, CharterResponse, CharterIo } from '../core/charter/index.js';
import type { MemoryWriteCharterInput, MemoryWriteFiles } from '../core/charter/memory-write.js';
import type { RunOutcome } from '../core/charter/index.js';
import type { SourceLine } from '../core/memory/record.js';
import type { CharterWire, CharterWireOptions } from './charter-wire.js';
/** 产品落点（与既有写口同一份字面量；自检指到 `_tmp/**`）。 */
export declare const MEMORY_WRITE_RECORDS_DIR = "app/runtime/records";
export declare const MEMORY_WRITE_STORE_FILE = "app/runtime/topic-store.json";
export declare const MEMORY_WRITE_INDEX_FILE = "app/runtime/memory-index.json";
/**
 * 新路径 flag 的两个字面量。
 * - `'v2'`：`charter-wire.ts:CHARTER_RUNTIME_FLAG` 定的值（B0 的唯一口径，本件转调它）；
 * - `'charter'`：B1 派单原文 `MEMORY_RUNTIME=charter` 的字面量。
 * 两个都开新路径；**其余任何值（含不设／`legacy`／`1`／`on`）一律走 legacy**——口径窄，免得产品里悄悄双跑。
 */
export declare const MEMORY_WRITE_FLAG_VALUES: readonly string[];
/** 新路径开关（默认关）。 */
export declare function memoryWriteCharterEnabled(envTable?: Readonly<Record<string, string | undefined>>): boolean;
/** 三步的能力实现在这里收口（`io`／`tokensOf`／`now` 可注入：自检要模拟断电与确定性时钟）。 */
export interface MemoryWriteHandlerOptions {
    readonly io?: CharterIo;
    readonly now?: () => number;
    readonly tokensOf?: (line: SourceLine) => readonly string[];
}
/**
 * **造三个能力实现**（不注册；注册交给 `registerMemoryWriteCapabilities`）。
 * 三个 handler 都只做「读声明过的文件 → 干活 → 原子写 → 回信号」，不互相调用。
 */
export declare function createMemoryWriteHandlers(options?: MemoryWriteHandlerOptions): Readonly<Record<string, (request: CharterRequest) => CharterResponse>>;
/** 往一套 wire 里注册三个能力（重名 ⇒ 抛：不静默覆盖）。 */
export declare function registerMemoryWriteCapabilities(wire: CharterWire, options?: MemoryWriteHandlerOptions): CharterWire;
/** 一份已经注册好「三个能力 ＋ 本章程」的 wire（自检／产品共用）。 */
export interface MemoryWriteWireOptions extends CharterWireOptions, MemoryWriteHandlerOptions {
}
/** 组装：空能力表 ＋ 调度器 → 注册三能力 → 返回 wire（章程在 `registerMemoryWriteCharterOf` 里按 run 注册）。 */
export declare function createMemoryWriteWire(options?: MemoryWriteWireOptions): CharterWire;
/** 注册一本 `charter.memory-write` 实例（同一 wire 只注册一次；换 run 就换一套 wire）。 */
export declare function registerMemoryWriteCharter(wire: CharterWire, input: MemoryWriteCharterInput): CharterWire;
/** 一轮的读数（`run` 的返回值；三步的产出封套里的 `body` 也读回来给读数用）。 */
export interface MemoryWriteRunReading {
    readonly runId: string;
    readonly outcome: RunOutcome;
    readonly files: MemoryWriteFiles;
    readonly record: unknown;
    readonly block: unknown;
    readonly index: unknown;
}
/** `runMemoryWriteCharter` 的入参（路径缺省＝产品落点；自检一律显式指到 `_tmp/**`）。 */
export interface MemoryWriteRunInput {
    readonly recordLines: readonly string[];
    readonly atEpochSeconds: number;
    /** run id（缺省按「时刻＋进程内序号」造一个：`mw-<at>-<n>`，满足台账目录名的字符限制）。 */
    readonly runId?: string;
    readonly runsDir?: string;
    readonly recordsDir?: string;
    readonly storeFile?: string;
    readonly indexFile?: string;
    readonly io?: CharterIo;
    readonly now?: () => number;
    readonly tokensOf?: (line: SourceLine) => readonly string[];
    readonly log?: (message: string) => void;
}
/** 造一个能当台账目录名的 run id（不用随机：同一进程内单调，便于读数对齐）。 */
export declare function memoryWriteRunIdOf(atEpochSeconds: number): string;
/**
 * **跑一轮 `charter.memory-write`**（产品路径唯一入口；legacy 路径一个字都不碰本函数）。
 * 三步顺序、失败处理全部来自章程（`core/charter/memory-write.ts`），本函数不判断、不选路。
 */
export declare function runMemoryWriteCharter(input: MemoryWriteRunInput): Promise<MemoryWriteRunReading>;
