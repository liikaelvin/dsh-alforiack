/**
 * core/world/miss-world19.ts —— 「未见211·世界(第十九组)」两条判据(纯文本＋守卫)
 * 依据 `世界系统.md`(逐字;比较一律剥 Markdown 记号):§9.6 L813；§9.6 L811。
 * 零 import;判据全定性(无阈值／无样本量);本件只落判据文本与拒斥守卫。
 */
export declare const WRITE_REJECTED_SPEECH_PASSED_RULE = "\u5199\u5165\u88AB\u62D2\u7EDD\u4E86,\u800C\u8BF4\u8BDD\u672C\u8EAB\u901A\u8FC7\u4E86\u3002";
export declare const SHE_DOES_NOT_BECOME_ANOTHER_RULE = "\u4F46\u5979\u4E0D\u4F1A\u56E0\u6B64\u53D8\u6210\u53E6\u4E00\u4E2A\u4EBA\u3002";
/** L813 ⇒ 把「说话也被拒」／「写入通过」压成同一件事真抛;正例原样返回。 */
export declare function assertWriteRejectedButSpeechPassed(claim: string): string;
/** L811 ⇒ 说「她会因此改变」／「被那句话改写了」真抛;正例原样返回。 */
export declare function assertSheDoesNotBecomeAnother(claim: string): string;
