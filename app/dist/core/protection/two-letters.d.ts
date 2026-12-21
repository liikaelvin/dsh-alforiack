/**
 * core/protection/two-letters.ts —— **两封信不对称**：拒了以后，用户与她各收一封，**不是同一句**
 *
 * ## 逐字依据（行号本机实测）
 * - `修订档案.md` **L122**「| 五 | **两封信不对称** | 用户收到"你触犯了安全保护";**她只收到"消息被世界拒绝了"**」
 *
 * ## 本件只落结构（不新取值、不加写入口）
 * ① 「两封信」＝**两封、不是一封**：`LETTERS` **恰 2**；
 * ② 收件人**闭集恰 2**（用户／她），**两封各投一封**、**不合并**；
 * ③ 表外文案 ⇒ **`未载`**（不猜收件人、不把两封并作一封）；
 * ④ 判定类型里**没有「同一封信」这一态**；
 * ⑤ **内容面有冲突 ⇒ 本件不裁**：`userLetterWording()` 恒返 `未载` ——
 *    `修订档案.md` L122 说用户收「你触犯了安全保护」；而 `世界系统.md` L841 说用户可见提示
 *    「**"用户的消息被世界拒绝了。"** ——**就这一句**」（PO-21 所有者 2026-10-16 已批，
 *    落点在 `refusal-visibility.ts` L23–L25／L46）。两说并存，**归所有者裁**（R-004：不顺手改）。
 */
/** 判据句（`修订档案.md` L122 逐字片段）。 */
export declare const ASYMMETRY_RULE = "\u4E24\u5C01\u4FE1\u4E0D\u5BF9\u79F0";
/** 用户那封（L122 逐字片段；⚠️ 与 `世界系统.md` L841 冲突，见文件头⑤）。 */
export declare const LETTER_TO_USER = "\u4F60\u89E6\u72AF\u4E86\u5B89\u5168\u4FDD\u62A4";
/** 她那封（L122 逐字片段）。 */
export declare const LETTER_TO_HER = "\u6D88\u606F\u88AB\u4E16\u754C\u62D2\u7EDD\u4E86";
/** 两封信的文案闭集（**恰 2**）。 */
export declare const LETTERS: readonly ["你触犯了安全保护", "消息被世界拒绝了"];
/** 收件人闭集（**恰 2**；取自 L122「用户收到」／「她只收到」）。 */
export declare const RECIPIENTS: readonly ["用户", "她"];
/** 闭集之外（**恒空**：没有第三封已载信）。 */
export declare const OTHER_LETTERS: readonly string[];
export type LetterRecipient = (typeof RECIPIENTS)[number];
/** 判定结果：**没有「同一封信」这一态**。 */
export type LetterVerdict = LetterRecipient | '未载';
/**
 * 这封文案投给谁。
 * - 在册两封 ⇒ 各投**一个**收件人（**不同人**）；
 * - 表外 ⇒ `未载`（不猜）。
 */
export declare function judgeLetterRecipient(letter: string): LetterVerdict;
/**
 * **用户可见文案的权威值＝`未载`（两说并存，待所有者裁）**。
 * 理由：`修订档案.md` L122 与 `世界系统.md` L841（PO-21 已批）对「用户收到哪一句」给出不同答案；
 * 本件**不裁定**、也**不覆盖** `refusal-visibility.ts` 的现行常量，只把缺口显式留在返回值里。
 */
export declare function userLetterWording(): '未载';
