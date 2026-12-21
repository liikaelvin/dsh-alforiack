/**
 * adapters/expectation-continuation-wire.ts —— 〔memory-v2·B5a〕**期待独立链的 I/O 编排**
 *
 * ## 它是什么
 * `core/memory/expectation-continuation.ts` 是纯函数（材料／提示词装配／解析／落链／过期，零 I/O）；
 * 本件是它唯一的 I/O 外壳：
 * ```text
 * ① 读提示词正文 prompts/expectation-continuation.v1.md（单一事实源，经 adapters/prompt-files.ts 取料）
 * ② 读参数件 app/data/belief-params.json 的 daySeconds／expiryDays（阈值只在这件数据里，代码零阈值）
 * ③ 材料：本段原文 ＋ 每条开链的段点 refs 回块取原文（调用方交进来的 `library`）＋ 事件标签（只作索引）
 * ④ 调一次模型（现有 `Llm` 端口 `ports/llm.ts`；本件不自己拼 HTTP）
 * ⑤ 严格解析 ＋ 落链（core 的 apply；续＝withPointOf、闭合＝closeChainOf、新事件＝新建链）
 * ⑥ 链文件原子写（复用 `adapters/expectation-chain-wire.ts` 的读写口）＋ 读数落盘
 * ```
 *
 * ## 纪律（逐条对应 §11.2／§11.3）
 * - **不读 peg、不读索引、不读摘要**：本件的入参里**没有**索引／桩／摘要这些字段；
 *   它 import 的模块只有 `core/memory/expectation-continuation.ts`（原文材料）、
 *   `core/memory/expectation-chain.ts`（链结构）、`adapters/expectation-chain-wire.ts`（链文件读写）、
 *   `adapters/prompt-files.ts`（提示词取料）——**静态可查**（`app/scripts/check-expectation-continuation.mjs` T6）；
 * - **不静默失败**：模型／解析／落链失败一律抛（这一步是时段打包后的一段独立整理，吞掉会让「为什么没接上」无从查）；
 * - **不写别的件**：本件只写链文件与读数文件，不改块、不改索引、不产摘要；
 * - **不读时钟**：`at`／`now`／`deadline` 一律由调用方给。
 *
 * ## 自检怎么跑（不真调模型）
 * `app/scripts/check-expectation-continuation.mjs` 注入桩 `Llm`（`complete()` 回一段固定 JSON），
 * 续接／闭合／新事件／幂等／过期／不读 peg 的判据全部离线可判，读数写 `_tmp/expectation-continuation/readings.json`。
 */
import { type ChainParams, type ExpectationChain, type ExpectationChainStore } from '../core/memory/expectation-chain.js';
import { type ContinuationAnswer, type ContinuationApplyReading, type ContinuationEntry, type ContinuationEventTag, type ContinuationSegment } from '../core/memory/expectation-continuation.js';
import type { Llm } from '../ports/llm.js';
import type { Timestamp } from '../types/time.js';
/** 提示词（单一事实源；正文一个字不内联进本件）。 */
export declare const CONTINUATION_PROMPT_PATH = "prompts/expectation-continuation.v1.md";
/** 参数件（唯一数值源：`daySeconds`／`expiryDays`；与期待链同一份，不另造阈值）。 */
export declare const CONTINUATION_PARAMS_FILE = "app/data/belief-params.json";
/** 链文件（与 `expectation-chain-wire.ts` 同一份；本件不另立第二本账）。 */
export declare const CONTINUATION_CHAIN_STORE_FILE = "app/runtime/expectation-chains.json";
/** 每次判定一行的读数（落盘形状见 {@link writeContinuationReadings}）。 */
export declare const CONTINUATION_READINGS_FILE = "app/runtime/readings/expectation-continuation.json";
/** 读数文件的 kind／version（双重指纹；改形状必须改版本）。 */
export declare const CONTINUATION_READINGS_KIND = "expectation-continuation-readings";
export declare const CONTINUATION_READINGS_VERSION = "expectation-continuation-readings/v1";
/**
 * **读提示词正文**（`prompts/expectation-continuation.v1.md` 逐字）。
 * 取料口径与 `topic-agent.ts:loadTidyPromptBody`／`creed-config.ts:loadCreedPrompt` 同一处
 * （`adapters/prompt-files.ts`：cwd 起上溯 ≤4 层），**不另立一套路径猜测**。
 */
export declare function loadContinuationPromptBody(file?: string): string;
/**
 * **读期待链参数**（`app/data/belief-params.json` 的 `daySeconds`／`expiryDays`）。
 *
 * 为什么本件自己读这几行、而不 import `belief-wire.ts:loadBeliefParams`：
 * `belief-wire.ts` 的进口里带着 `core/memory/index-store.ts`（索引／挂桩）——期待链是**独立链**，
 * 它连「索引」这个词都不该出现在 import 图上（§11.3；check 的 T6 静态查这一条）。
 * 数值源仍是同一份数据件、校验仍走 `core/memory/expectation-chain.ts:chainParamsOf`，**没有第二份阈值**。
 */
export declare function loadContinuationParams(file?: string): ChainParams;
/** `judgeContinuationSegment` 的入参（注意：**没有** peg／index／summary 字段）。 */
export interface ContinuationJudgeInput {
    readonly llm: Llm;
    readonly deadline: Timestamp;
    /** 新段原文（ref/at/说话人/text）。 */
    readonly segment: ContinuationSegment;
    /** 全链（本件只判 `open`；闭合／废弃的不再判）。 */
    readonly chains: readonly ExpectationChain[];
    /** 回块取原文用的原文库（段点 refs ＋ 本段 refs 都从这里取；缺的照实报「缺原文」）。 */
    readonly library: readonly ContinuationEntry[];
    /** 事件标签（只作索引，不当事实；可省）。 */
    readonly tags?: readonly ContinuationEventTag[];
    /** 提示词正文（可省 ⇒ 读 `prompts/expectation-continuation.v1.md`）。 */
    readonly promptBody?: string;
    readonly params: ChainParams;
}
/** 一次判定的读数（写进 readings.json 的那一格）。 */
export interface ContinuationRoundReading {
    readonly seg: string;
    readonly at: number;
    /** 参与判定的开链数（0 ⇒ 只看新事件）。 */
    readonly openChains: number;
    readonly continued: ContinuationApplyReading['continued'];
    readonly closed: readonly string[];
    readonly created: readonly string[];
    readonly skipped: readonly string[];
    readonly unchanged: readonly string[];
    readonly gaps: readonly string[];
    /** 材料里缺原文的（逐条照实报）。 */
    readonly missingRefs: readonly string[];
    /** 这次判定后整份链（可直接落盘）。 */
    readonly chains: readonly ExpectationChain[];
    /** 模型原文（证据在适配层，不在自述）。 */
    readonly raw: string;
    /** 严格解析后的判定（`null`＝这一段没有条目、没调模型）。 */
    readonly answer: ContinuationAnswer | null;
    /** 材料文本（模型看到的全部输入）。 */
    readonly material: string;
    /** 提示词正文的摘要（只留痕：字符数，不落整段提示词）。 */
    readonly promptChars: number;
    /** 这次调了几次模型（0／1；本件一批只调一次）。 */
    readonly llmCalls: number;
}
export declare function judgeContinuationSegment(input: ContinuationJudgeInput): Promise<ContinuationRoundReading>;
/** 读链文件（缺文件 ⇒ 空链；坏形状 ⇒ 抛）。与 `expectation-chain-wire.ts` 同一份实现。 */
export declare function readContinuationChains(params: ChainParams, file?: string): ExpectationChainStore;
/** 写链文件（原子写；逐条校验后再落）。 */
export declare function writeContinuationChains(file: string, chains: readonly ExpectationChain[], at: number, params: ChainParams): ExpectationChainStore;
/** 过期读数（落盘用）。 */
export interface ContinuationExpiryFileReading {
    readonly chains: readonly ExpectationChain[];
    readonly expired: readonly string[];
    readonly file: string;
    readonly written: boolean;
}
/**
 * **R8 过期（落盘）**：读链 → `expireContinuationChainsOf(now)` → 有废弃才写盘。
 * 没有废弃 ⇒ 一个字节都不写（`written:false`）。
 */
export declare function expireContinuationChainsInFile(input: {
    readonly now: number;
    readonly params: ChainParams;
    readonly file?: string;
    readonly at?: number;
}): ContinuationExpiryFileReading;
/** 读数文件的落盘形状。 */
export interface ContinuationReadingsFile {
    readonly kind: typeof CONTINUATION_READINGS_KIND;
    readonly version: string;
    readonly readings: readonly ContinuationRoundReading[];
}
/**
 * **写读数**（原子写：先 `.tmp` 再 rename；临时名只用这批读数的 `at`，**不读系统钟**）：
 * 形状 `{kind, version, readings:[…]}`，每条是一次判定的读数（材料／判定／落链读数都在里面）。
 */
export declare function writeContinuationReadings(file: string, readings: readonly ContinuationRoundReading[]): ContinuationReadingsFile;
