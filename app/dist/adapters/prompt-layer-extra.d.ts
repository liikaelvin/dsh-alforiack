import type { PromptBlock } from '../core/prompt/layers.js';
/**
 * 期待链与查询「对得上」的两条判据（满足其一即算）：
 * ① 二元组重合 ≥ {@link TOUCH_OVERLAP}；② 至少共用一个**实词二元组**（去掉虚词后）。
 * 为什么要有 ②：期待链的主题都很短（「他答应过带我去看海」），用户换个说法（「你还记得看海那次吗」）
 * 整句重合只有 1/8，比例门槛永远过不去；而「看海」这一组实词二元组足以说明在说同一件事。
 */
export declare const TOUCH_OVERLAP = 0.35;
/**
 * 一句话命中语言经验表 ⇒ 这一轮报一句（强触发才报；弱触发按 spec §六只提高警觉，不占提示词）。
 * 表白不在 ⇒ 读 seed（与 `lexicon-store.readLexiconTable` 同一口径）；两者都坏 ⇒ 只记 gap、不报。
 */
export declare function lexiconEmergenceOf(runtimeDir: string, queryText: string, gaps?: string[]): PromptBlock | null;
/** 只报**这句话对得上**的 open 期待链（主题或段点与查询重合 ≥ {@link TOUCH_OVERLAP}）。 */
export declare function expectationEmergenceOf(runtimeDir: string, queryText: string, gaps?: string[]): PromptBlock | null;
/**
 * **表明存在**：只报条数，不报内容（内容走 `memory.recall`／`cognition.read` 展开）。
 * 全为 0 ⇒ 整块不出现（没有可表明的东西；空着写「0 条」只是噪音）。日记按所有者指示暂不报。
 */
export declare function existenceHintOf(runtimeDir: string, gaps: string[]): PromptBlock | null;
/** 三块一起取（调用方一行接完，省 `prompt-layers-wire.ts` 的行数）。 */
export declare function extraBlocksOf(input: {
    readonly runtimeDir: string;
    readonly queryText: string | undefined;
    readonly gaps: string[];
}): readonly PromptBlock[];
