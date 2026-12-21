/**
 * adapters/belief-wire.ts —— 〔memory-v2 覆盖版·R4／R5〕**信念：模型接管（读参数件／读库／组材料／调一次模型／落库）**
 *
 * ## 它是什么
 * `core/memory/belief.ts` 是纯函数（门／材料／替换留痕，零 I/O）；本件是它唯一的 I/O 编排：
 * ```text
 * ① 读参数件 app/data/belief-params.json        —— 阈值不写死在代码里
 * ② 读信念库 app/runtime/beliefs.json            —— 信念 ＋ 门的备忘（同放一件，避免两条真相）
 * ③ 按索引里的挂桩逐桩组材料（core/memory/belief.ts:beliefMaterialOf）
 *      —— 条目原文取块（R9 遗忘了原文 ⇒ text:null，不编）；情绪／标记／次数取索引；
 *         期待链按「涉及该桩的条目」筛（core/memory/expectation-chain.ts:fullPegRefsOf）
 * ④ 代码门（core/memory/belief.ts:beliefGateOf）—— 四条信号一条都没有的桩**不调模型**
 * ⑤ 只对「可能产生信念」的桩各调一次模型（现有 `Llm` 端口，`ports/llm.ts`；不自己拼 HTTP）
 * ⑥ 模型判定 → 形状校验（{@link parseBeliefDecisionOf}）→ applyBelief（替换留痕）→ 落库
 * ```
 *
 * ## 纪律（逐条对应判据）
 * - **门在代码、判定在模型**（§0-6）：本件不自己判「有没有信念」，也不把模型的话当成门；
 * - **不静默失败**：某个桩的模型调用／解析失败 ⇒ 记进 `errors`（带原文），其余桩照常；**一条都没成功就不写盘**；
 * - **失败不重试**：一次调用一次判定（与 `core/prompt/call.ts` 的「不重试」同口径）；
 * - **不写别的东西**：本件只读写信念库；期待链的结账（`settleChainOf`）由 T5 按读数里的 `settleChainIds` 落，
 *   本件不越界改链文件；
 * - **提示词版本进读数**：`promptVersion` 来自数据件（只留痕，不参与判定）。
 *
 * ## 自检怎么跑（不真调模型）
 * `app/scripts/check-memory-belief-expectation.mjs` 注入**桩 Llm**（`complete()` 直接回一段 JSON，或直接抛），
 * 于是「门不成立 ⇒ 0 次调用」「门成立 ⇒ 产生／替换留痕」两条都能在离线状态下判红判绿。
 */
import { renderBeliefPromptOf } from './belief-prompt.js';
export { renderBeliefPromptOf };
import { type BeliefDecision, type BeliefEntryFact, type BeliefGateReason, type BeliefGateReasonKind, type BeliefMaterial, type BeliefParams, type BeliefStore } from '../core/memory/belief.js';
import { type BeliefConditionReading, type ExpectationChain } from '../core/memory/expectation-chain.js';
import type { MemoryBlock, MemoryBlockEntry } from '../core/memory/blockchain.js';
import { type MemoryIndex } from '../core/memory/index-store.js';
import type { Llm } from '../ports/llm.js';
import type { Timestamp } from '../types/time.js';
/** 参数件（唯一数值源；路径不写死在 core 里）。 */
export declare const BELIEF_PARAMS_FILE = "app/data/belief-params.json";
/** 信念库落点（产品路径；自检／门禁可换路径，不碰真实运行态）。 */
export declare const BELIEF_STORE_FILE = "app/runtime/beliefs.json";
/** 信念合成的读数（一行一次回合；追加写，供窗口看）。 */
export declare const BELIEF_READINGS_FILE = "app/runtime/readings/beliefs.jsonl";
/** **读信念参数件**（`app/data/belief-params.json`）：逐键取 `value` 再交给 core 校验（代码里零阈值）。 */
export declare function loadBeliefParams(file?: string): BeliefParams;
/** 数据件里的信念库落点（缺 ⇒ 用 {@link BELIEF_STORE_FILE}；给了就必须是非空串）。 */
export declare function beliefStoreFileOf(file?: string): string;
/** 读信念库（缺文件 ⇒ 空库；坏形状 ⇒ 抛，不静默丢坏记录）。 */
export declare function readBeliefStore(file?: string): BeliefStore;
/** 写信念库（原子写：先写 `.tmp` 再 rename；写失败抛，不静默）。临时名用注入的 `at`，不读系统钟。 */
export declare function writeBeliefStore(file: string, store: BeliefStore, at: number): BeliefStore;
/** 追加一条读数（一行一条 JSON；目录缺 ⇒ 建）。 */
export declare function appendBeliefReading(reading: Record<string, unknown>, file?: string): void;
/** 块条目索引：`ref → 块里那一条`（原文／时刻／词元；合并块会原样复制来源块条目 ⇒ 同一 ref 出现多次时
 *  只有内容逐字一致才去重；内容不同才是两份真相，抛）。 */
export declare function blockEntryIndexOf(blocks: readonly MemoryBlock[]): ReadonlyMap<string, MemoryBlockEntry>;
/** 索引里的挂桩 → `peg ⇒ refs`（顺序按索引；同一 ref 重复挂同一桩已被索引层挡掉）。 */
export declare function refsByPegOf(index: MemoryIndex): ReadonlyMap<string, readonly string[]>;
/** 一个桩的门＋材料（读数用；`gate.possible:false` 的桩不交模型）。 */
export interface BeliefRequest {
    readonly peg: string;
    readonly gate: {
        readonly possible: boolean;
        readonly reasons: readonly BeliefGateReason[];
        readonly recallTier: number;
    };
    readonly material: BeliefMaterial;
    readonly current: {
        readonly id: string;
        readonly text: string;
    } | null;
}
/** 按索引逐桩组材料＋过门（纯读数，不调模型、不写盘）。 */
export declare function beliefRequestsOf(input: {
    readonly index: MemoryIndex;
    readonly blocks: readonly MemoryBlock[];
    readonly chains: readonly ExpectationChain[];
    readonly store: BeliefStore;
    readonly params: BeliefParams;
}): readonly BeliefRequest[];
/**
 * **信念提示词**（本件是「模型接管」的那一半：材料由 core 组、话由本件说）。
 * 提示词里五路输入各占一行（`内容／情绪／主动标记／被回忆次数／期待链`），
 * 没有数据的那一路写「没有数据」——**不拿 0 冒充「有」**，与材料的 `missing` 同一件事。
 */
export declare function parseBeliefDecisionOf(raw: string): BeliefDecision;
/** 一次信念回合的读数（逐项读数，不概括）。 */
export interface BeliefRoundReading {
    /** 挂过桩的桩数。 */
    readonly pegs: number;
    /** 过了门的桩（＝该调模型的）与它们命中的信号。 */
    readonly possible: readonly {
        readonly peg: string;
        readonly reasons: readonly BeliefGateReasonKind[];
    }[];
    /** 真的调了几次模型。 */
    readonly calls: number;
    readonly created: readonly string[];
    readonly replaced: readonly {
        readonly peg: string;
        readonly id: string;
        readonly replacedId: string;
    }[];
    readonly kept: readonly string[];
    /** 失败（模型／解析／落库）逐桩留原文；**一条都没成功就不写盘**。 */
    readonly errors: readonly {
        readonly peg: string;
        readonly error: string;
    }[];
    /**
     * 这一拍「随信念产出结账」的闭合链 id（§4：闭合后随信念产出一并结账）。
     * 本件不写链文件；T5 拿这份名单去 `expectation-chain-wire.ts:settleClosedChains`。
     */
    readonly settleChainIds: readonly string[];
    readonly storeFile: string;
    readonly readingsFile: string;
    readonly promptVersion: string;
}
/** 模型调用的入参。 */
export interface BeliefRoundInput {
    readonly llm: Llm;
    /**
     * 〔#43／D5.4〕**桩→面表**（face 由它反查；不给 ⇒ 走 `loadTidyPegTable()` 现读 `app/data/motifs.json`）。
     * 自检可注入替身，不读盘。
     */
    readonly faceTable?: readonly {
        readonly id: string;
        readonly pegs: readonly {
            readonly id: string;
        }[];
    }[];
    /** 本回合时刻（epoch 秒）。 */
    readonly at: number;
    /** 截止时刻（`ports/llm.ts` 裁决三：core 定策略、适配器执行；本件只把它当数据传下去）。 */
    readonly deadline: Timestamp;
    readonly index: MemoryIndex;
    readonly blocks: readonly MemoryBlock[];
    readonly chains: readonly ExpectationChain[];
    readonly params: BeliefParams;
    readonly store: BeliefStore;
    /** 信念库落点（缺省＝数据件里 `store.file`；自检／门禁指到 `_tmp/**`）。 */
    readonly storeFile?: string;
    /** 参数件（缺省＝`app/data/belief-params.json`）。 */
    readonly paramsFile?: string;
    /** 读数文件（缺省 `app/runtime/readings/beliefs.jsonl`）。 */
    readonly readingsFile?: string;
}
export declare function runBeliefRound(input: BeliefRoundInput): Promise<BeliefRoundReading>;
/** 只读：交出现在该请求信念的闭合链（§3-R7；不写盘、不调模型；供 T5 与自检）。 */
export declare function beliefConditionsOfChains(chains: readonly ExpectationChain[]): BeliefConditionReading;
/** 这个桩下「完整挂桩」的条目 ref（`expectation-chain.ts:fullPegRefsOf` 的转交；T2／T4 用）。 */
export declare function fullPegRefsOfChains(chains: readonly ExpectationChain[]): readonly string[];
/** 信念门的四条信号（读数／自检用；顺序即文档顺序）。 */
export declare const BELIEF_GATE_REASON_KINDS: readonly ["emotion-shock", "entries-fallback", "recall-tier-crossed", "chain-closed"];
/** 五路输入的标签（提示词与材料同一份；自检据此判「齐全」）。 */
export declare const BELIEF_CHANNELS: readonly ["内容", "情绪", "主动标记", "被回忆次数", "期待链"];
/** 一条条目事实的形状（导出给自检造夹具；运行时由 `beliefRequestsOf` 内部产出）。 */
export type { BeliefEntryFact };
