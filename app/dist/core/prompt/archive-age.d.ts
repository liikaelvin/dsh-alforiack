/** 中文年月日：「某年某月某日」，月日不补零。 */
export declare function chineseDate(iso: string): string;
/**
 * 现在岁数 ＝ `ageAtBirth` ＋ 自 `bornAt` 至今的**整年数**（周年口径）。
 * 取 UTC 年月日：入参 `now` 的时区不影响岁数。
 */
export declare function nowAgeOf(bornAt: string, ageAtBirth: number, now: Date): number;
/** 秒级时刻 → 岁数（给只拿得到 `nowSeconds` 的调用方）；时刻必须是有限数，否则抛（不拿当前时间顶）。 */
export declare function nowAgeAt(bornAt: string, ageAtBirth: number, nowEpochSeconds: number): number;
/**
 * 〔TASK-PROMPT-LEGACY-RETIRE·R3〕**身份档案那几行**（原内联在 `adapters/prompt-layers-wire.ts` 里，
 * 随 l0 退役一并搬到这里）：生理性别／种族／外貌／创生日期／创生年龄／**现在几岁**（周年口径）。
 * 缺创生日期／创生年龄／本轮时刻 ⇒ 岁数那一格不写（不猜、不拿当前时间顶）。
 */
export declare function archiveIdentityLinesOf(fields: Readonly<Record<string, unknown>>, nowSeconds: number | undefined): readonly string[];
