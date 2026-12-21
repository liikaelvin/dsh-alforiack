/**
 * 调用种数＝**五种**（`appraisal`／`wall`／`speech`／`compress`／`diary`）＋ `wake`
 * ＋〔H93·cw〕新增的**第七种** `wake`（睡着时的**单值**唤醒价值／梦的**两值**；措辞见下 `WAKE_*`）。
 * ⚠️ 六种既有 kind 的骨架与校验**一字未改**；`wake` 的措辞＝**团队构造 · 文档未载**
 * （`team/spec-clarity.md` L137 只裁定「**只给一个值**：唤醒价值 ∈ [0,1]」，没给提示词骨架；
 * `team/spec-dream.md` L40–L43 只裁定两值的**语义**：逻辑分管模糊度、唤醒价值管叫不叫得醒）。
 */
export type PromptKind = 'appraisal' | 'wall' | 'speech' | 'compress' | 'diary' | 'wake';
export declare const PROMPT_KINDS: readonly PromptKind[];
/** 每种 kind 干什么（§3.6 括号原文；`wake` 一行为 H93·cw 新增）。 */
export declare const KIND_PURPOSE: Readonly<Record<PromptKind, string>>;
/** 评价六维的登记件（唯一事实源）。 */
export declare const APPRAISAL_SCHEMA_FILE = "app/data/appraisal-schema.json";
/** 一条评价维的 id 与闭区间。 */
export interface AppraisalDimSpec {
    readonly id: string;
    readonly min: number;
    readonly max: number;
}
/** 读评价六维（id／区间）；缺键或非数 ⇒ 抛（不补默认）。 */
export declare function appraisalDimensions(file?: string): readonly AppraisalDimSpec[];
export declare const WAKE_ASLEEP_KEYS: readonly string[];
export declare const WAKE_DREAM_KEYS: readonly string[];
/** 一种 kind 的三块文本（`render.ts` 负责拼：头 ＋ 八段材料 ＋ 规则 ＋ 输出要求）。 */
export interface KindParts {
    readonly header: readonly string[];
    readonly rules: readonly string[];
    readonly output: readonly string[];
}
/** `wake` 的两种形态（见上 `WAKE_*`）：`asleep`＝睡着单值／`dream`＝梦两值。 */
export type WakeForm = 'asleep' | 'dream';
/**
 * 取一种 kind 的三块文本。`maxReplyChars` 只有说话类用得上（其余忽略）；
 * `wakeForm` 只有 `wake` 用得上——**`wake` 缺形态 ⇒ 抛**（形态决定「只许一个值」还是「两个值」，不替调用方选）。
 */
export declare function kindParts(kind: PromptKind, opts: {
    readonly maxReplyChars: number;
    readonly wakeForm?: WakeForm;
}): KindParts;
/** 输出不合规（统一层抛这个；消息以 `[prompt]` 起头并点名 kind）。 */
export declare class PromptOutputError extends Error {
    constructor(message: string);
}
/** 校验上下文：说话类要字数上限；`wake` 可选形态（给了就只收那一形态）。 */
export interface ValidateContext {
    readonly maxReplyChars?: number;
    readonly wakeForm?: WakeForm;
}
/**
 * 输出校验（统一层唯一入口）。合规则返回**去首尾空白后的正文**（各 kind 的解析留给调用方：
 * 例如 `appraisal` 要六个数、`compress` 要分组语义校验）。不合规 ⇒ 抛 `PromptOutputError`，消息点名 kind。
 */
export declare function validateOutput(kind: PromptKind, raw: string, ctx?: ValidateContext): string;
