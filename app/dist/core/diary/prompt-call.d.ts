import type { MaterialItem, ModelTier, PromptMaterialsSource, PromptRecordWriter } from '../prompt/index.js';
import type { Llm } from '../../ports/llm.js';
import type { Timestamp } from '../../types/time.js';
import type { MillisecondSource } from '../../types/model-wiring.js';
/** 一条来源记忆（**结构等价于** `memory/diary-write.ts` 的 `DiarySource`；本目录禁止 import `../memory/**`，
 *  故在此声明形状而**不建依赖边**）。 */
export interface DiarySourceText {
    readonly id: string;
    readonly text: string;
}
/** 统一调用层接线（六处迁移点各写一份等价形状）。 */
export interface DiaryPromptEnv {
    readonly llm: Llm;
    readonly model: string;
    readonly tier?: ModelTier;
    readonly replyCapChars?: number;
    readonly clock: MillisecondSource;
    readonly writer: PromptRecordWriter;
    readonly deadline: Timestamp;
    /** 材料来源口（§3.6 hard 1「只给 cache 与 kind」）：给了 ⇒ 材料由它供（`cache.materials(kind, ctx)`）；
     *  不给 ⇒ 用本件的 `diaryPromptMaterials` 兜（装配侧接线前唯一可用来源）。 */
    readonly cache?: PromptMaterialsSource;
}
/** 一次日记生成的材料（只给料：日期＋当天那批记忆）。 */
export interface DiaryPromptInput {
    readonly dayKey: string;
    readonly taken: readonly DiarySourceText[];
    readonly fresh: readonly DiarySourceText[];
}
/** 材料 → 八段骨架的结构化输入（长期段按入参顺序，名次从 1 起）。 */
export declare function diaryPromptMaterials(input: DiaryPromptInput): {
    readonly memory: {
        readonly long: readonly MaterialItem[];
        readonly short: readonly MaterialItem[];
        readonly creed: readonly MaterialItem[];
    };
};
export { DIARY_HEADING_LINE, DIARY_LIST_LINE, diaryShapeGaps } from './diary-shape.js';
/** 正文形状不合规 ⇒ 抛（点名 kind；**不静默重试、不裁掉坏行充数**）。 */
export declare function assertDiaryShape(text: string, where: string): void;
/** 一次日记生成的产出：正文（已过统一层校验＋形状判据）＋送模型的那一份 system（排查用）。 */
export interface DiaryPromptResult {
    readonly text: string;
    readonly system: string;
}
/**
 * 写一天的日记（经统一调用层）。`dayKey` 只用于调用方留痕（骨架里没有日期段——八段是固定件，
 * 补一段「今天是」属改骨架，本单不做）。
 *
 * **记录落盘顺序**（RULES §11「显示可以早，落盘必须晚且完整」）：句数／第一人称由统一层判、形状判据在本件判，
 * 两道都过才算合规 ⇒ 本件把记录**先缓存、后落**：形状不合规时同一条记录改判 `ok:false`（`error`＝形状判据原文，
 * `raw` 原文照留），不留一条「正文被拒、记录却绿」的自相矛盾。调用失败时统一层已落 `ok:false`，照原样落出。
 */
export declare function composeDiaryWithPrompt(env: DiaryPromptEnv, input: DiaryPromptInput): Promise<DiaryPromptResult>;
