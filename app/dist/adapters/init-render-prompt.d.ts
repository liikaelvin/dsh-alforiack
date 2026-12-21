/**
 * adapters/init-render-prompt.ts —— 建档「模型渲染」的**提示词正文**（从 `init-render.ts` 抽出）
 *
 * 抽出原因：`init-render.ts` 加了「按生理性别选第三人称」之后到 422 行，超了 400 行上限（§1.1）。
 * 本件只放措辞与人称规则；调用（一次模型调用／解析／落库）仍在 `init-render.ts`。
 *
 * 〔2026-12-09 所有者〕人称：**按角色生理性别**——女⇒她／男⇒他／其他或未给⇒TA。
 * 改前整篇以「她」举例、又没把性别交给模型 ⇒ 男角色建档后条目也全是「她」。
 */
/** 角色的第三人称（按**生理性别**定；`其他`／未给 ⇒ `TA`，不默认成「她」）。 */
export declare function pronounOfSex(sex: unknown): '她' | '他' | 'TA';
/**
 * 提示词正文（要求**只输出 JSONL**；分类口径与字段名逐字取简报）。
 *
 * 〔2026-12-09 所有者〕人称按角色生理性别：改前整篇以「她」举例、又没给性别 ⇒ 男角色也被写成「她」。
 * 现在示例里的代词用 `{p}` 代入，并在开头把规则写死（示例不是可抄的措辞，只是口径）。
 */
export declare function renderSystemPromptOf(pronoun: '她' | '他' | 'TA'): string;
/** 兼容旧名：不给人称时的缺省提示词（`TA`；产品路径一律走 {@link renderSystemPromptOf}）。 */
export declare const RENDER_SYSTEM_PROMPT: string;
