/**
 * core/memory/forget-projection.ts —— 〔memory-v2 覆盖版·R9–R11〕**遗忘投影（读路径，纯函数）**
 *
 * 〔deps-fix〕本件自 `adapters/forget-wire.ts` **整体搬入 core**（不是重写一份）：投影本身是纯函数
 * （`applyForget`＋索引依据），零 I/O、零写盘；`core/memory/read-support.ts` 与 `adapters/ui-api.ts`
 * 都只调它 ⇒ 由 core 拥有，adapters 反向引用 core（允许方向）。
 * 原 `adapters/forget-wire.ts` 保留为**转发**（`export {...} from`），既有 import 路径与产物一字不变。
 * 与旧件的唯一差异：`fullPegRefsOfChains`（适配层同义包装）换成 core 的 `expectation-chain.ts:fullPegRefsOf`
 * ——两者逐字同一实现（包装即 `return fullPegRefsOf(chains)`），投影读数不变。
 *
 * ## 它是什么
 * `core/memory/forget-stages.ts:applyForget` 是纯函数（给 `now`＋索引依据 ⇒ 投影）。
 * 本件只做一件事：**在读取前，把块链投影成「她此刻还记得的样子」**——
 * - 未挂桩 5 天：正文清空、只剩 `tokens`（tokens-only）；
 * - 未挂桩 30 天：完全遗忘（不摆进回忆、不参与涌现）；
 * - 挂桩 30 天：只剩 `tokens`；
 * - Like（未挂桩）：展示与遗忘按挂桩档（R11）；
 * - 闭合期待链涉及的条目：完整意义上按挂桩（R7）。
 *
 * 依据全从**索引**读（`memory-index.json` 的 `pegs`／`marks`）＋ **期待链**（`fullPegRefsOf`）；
 * 块本身一个字不改（投影只产出新对象）。
 *
 * ## 纪律
 * - **不改块**：入参 `chain` 不被修改；投影是新的块数组（条目可能被删／正文被清空）。
 * - **不编**：索引没有的 ref ⇒ 未挂桩（空值），不是猜。
 * - **读不到依据就不投影**：调用方 catch 后按「不投影」处理，并在读数里点名。
 * - **tokens-only 的展示**：正文清空后，回忆里显示剩余的重要词元（`tokens.join(' ')`），
 *   不是编一句原文，也不是留空。
 */
import { type ForgetFlags, type ForgetThresholds } from './forget-stages.js';
import type { MemoryBlock } from './blockchain.js';
import { type MemoryIndex } from './index-store.js';
import { type ExpectationChain } from './expectation-chain.js';
/** 投影读数（只报事实，不判断）。 */
export interface ForgetProjectionReading {
    /** 投影后的块链（可直接喂 `recallWindowOf`／`recallEmergenceOf`）。 */
    readonly chain: readonly MemoryBlock[];
    /** 保留原样的条目数。 */
    readonly kept: number;
    /** 只剩词元的条目数。 */
    readonly tokensOnly: number;
    /** 完全遗忘、被拿掉的条目数。 */
    readonly forgotten: number;
    /** 被完全遗忘的 `ref`（涌现过滤用；不摆进回忆）。 */
    readonly forgottenRefs: readonly string[];
    /** 只剩词元的 `ref`（涌现不再记忆用；不把清空前的原文重新写回去）。 */
    readonly tokensOnlyRefs: readonly string[];
    /** 依据：本条命中了哪条（读数用）。 */
    readonly bases: Readonly<Record<string, number>>;
}
/** 投影入参。 */
export interface ForgetProjectionInput {
    readonly chain: readonly MemoryBlock[];
    readonly index?: MemoryIndex;
    /** 闭合期待链（R7「完整挂桩」）；省略 ⇒ 没有完整挂桩。 */
    readonly chains?: readonly ExpectationChain[];
    /** 「现在」（epoch 秒；遗忘按它算龄）。 */
    readonly now: number;
    /** 阀值覆盖（自检用）；缺省走 `loadForgetStages()`。 */
    readonly thresholds?: ForgetThresholds;
}
/** 一条 `ref` 的三条依据（R3／R11／R7）。 */
export declare function forgetFlagsOf(index: MemoryIndex, ref: string, fullPegRefs: ReadonlySet<string>): ForgetFlags;
/**
 * **把块链投影成「此刻还记得的样子」**（R9–R11；纯函数，不写盘、不改入参）。
 *
 * - 完全遗忘 ⇒ 条目拿掉（不摆进回忆）；
 * - 只剩词元 ⇒ 正文换成 `tokens.join(' ')`（措辞不编，只留词元）；
 * - 块里条目全被拿掉 ⇒ 该块不留在投影链里（不影响原链）。
 */
export declare function projectChainForRead(input: ForgetProjectionInput): ForgetProjectionReading;
