import type { CognitionEntry, CognitionHitBy, CognitionKind, CognitionState, TriggerStrength } from './cognition-store.js';
/** 两件工具的机读名与中文名（提示词与仪器都读这一份，禁两处各写一遍）。 */
export declare const LEXICON_TOOL_NAMES: Readonly<{
    readonly query: "查说法";
    readonly remember: "记说法";
}>;
export type LexiconToolId = keyof typeof LEXICON_TOOL_NAMES;
/** 「查说法」的入参（逐字＝简报：`{说法}`；`audience` 只对私人约定有意义）。 */
export interface LexiconQueryInput {
    readonly 说法: string;
    /** 关系归属（私人约定必需；不给 ⇒ 一条私人约定都不参与，与 `lookup` 同口径）。 */
    readonly audience?: string;
}
/** 命中一条的读法视图（类别／读法／强弱／有效期——简报逐项）。 */
export interface LexiconHitView {
    readonly id: string;
    readonly kind: CognitionKind;
    readonly read: string;
    readonly strength: TriggerStrength;
    /** 命中的那个触发形式（原样）。 */
    readonly form: string;
    readonly hitBy: CognitionHitBy;
    /** 有效期：条目形状没有这个字段 ⇒ 恒 `null`（见文件头「有效期」）。 */
    readonly validUntil: number | null;
    readonly validity: 'none';
    /** 私人约定的归属（非私人约定不出现这一格）。 */
    readonly privateWith?: string;
}
/** 「查说法」的返回：命中 ⇒ `hits` 非空；未命中 ⇒ `empty:true` ＋ **原因**（不编条目）。 */
export type LexiconQueryResult = {
    readonly ok: true;
    readonly 说法: string;
    readonly hits: readonly LexiconHitView[];
    readonly empty: false;
} | {
    readonly ok: true;
    readonly 说法: string;
    readonly hits: readonly [];
    readonly empty: true;
    readonly emptyReason: string;
};
/** 「记说法」的入参（逐字＝简报：`{说法, 读法, 强弱, 类别?}`；`audience` 只对私人约定有意义）。 */
export interface LexiconRememberInput {
    readonly 说法: string;
    readonly 读法: string;
    readonly 强弱: string;
    readonly 类别?: string;
    readonly audience?: string;
}
/** 校验不过的回执（系统语域：技术词，不写人话——`spec-tool-gateway.md` §七）。 */
export interface LexiconReject {
    readonly ok: false;
    readonly reason: string;
    readonly detail: string;
}
/** 校验通过、还没落盘的一条（`patch` 的入参 ＋ 沿用登记）。 */
export interface LexiconRememberPlan {
    readonly ok: true;
    readonly id: string;
    readonly entry: CognitionEntry;
    /** 表里已有同 id 的条目（这次是覆盖，不是新增）。 */
    readonly overwritten: boolean;
    /** 本次**沿用**了旧条目的哪些字段（`kind`／`tags`／`triggers(其它形式)`／`effect.emotion`）；新增条目为空数组。 */
    readonly inherited: readonly string[];
}
export type LexiconPlanResult = LexiconRememberPlan | LexiconReject;
/** 说法 → 条目标识（同一说法恒同一 id ⇒ 「再记同 key」必然覆盖而不是并存）。 */
export declare function lexiconIdOf(说法: string): string;
/**
 * **查说法**：给一个说法 ⇒ 命中条目（类别／读法／强弱／有效期）。
 *
 * 检索本身**不在这里重写**：直接调 `cognition-store.ts:lookup`（三级：精确 → 通配／前缀 → 未命中，
 * 私人约定按 `audience` 挡）。本件只把 `CognitionHit` 翻成工具视图，并把「空」的原因写成人能读的一句。
 */
export declare function queryLexeme(state: CognitionState, input: LexiconQueryInput): LexiconQueryResult;
/**
 * **记说法**（**不落盘**：校验 ＋ 组出要 `patch` 的那一条）：入参 `{说法, 读法, 强弱, 类别?, audience?}`。
 *
 * 逐条校验（任一不过 ⇒ `{ok:false, reason, detail}`，**不写、不猜、不默认**）：
 * - `说法`／`读法` 非空；
 * - `强弱` ∈ `{strong, weak}`（认不出 ⇒ 拒收，**不许默认弱**）；
 * - `类别` 给了 ⇒ 必须在八类清单里（点名越界的那个值）；没给 ⇒ 只允许「表里已有同形条目」时沿用它的类别，
 *   否则拒收并点名（八类全列）；
 * - `类别='私人约定'`（或沿用的旧条目是私人约定）⇒ **必须给 `audience`**；
 *   反之 `audience` 给了但类别不是私人约定 ⇒ 拒收（普通条目不许冒充私人约定）。
 */
export declare function planLexemeRecord(state: CognitionState, input: LexiconRememberInput, options: {
    readonly writtenAt: number;
}): LexiconPlanResult;
/**
 * 两件工具在提示词里的**声明文本**（短、每条一行——`spec-her-tools.md` 总则）。
 * 只写「能做什么／入参／返回／查不到怎样」，不写「你应该去查」。
 *
 * ⚠️ 本单**不**把它塞进 `core/retrieval-round.ts:retrievalToolsDeclaration()`（那是既有的三件检索工具、
 * 走 `〔检索〕` 文本协议）。接线口留给下一单：接了才算「她真能调用」，本单只保证实现与读数在（见报告）。
 */
export declare function lexiconToolsDeclaration(): string;
