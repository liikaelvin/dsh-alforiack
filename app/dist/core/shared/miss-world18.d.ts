/**
 * core/world/miss-world18.ts —— 「未见211·世界(第十八组)」三条判据(纯文本＋守卫)
 * 依据 `世界系统.md`(逐字;比较一律剥 Markdown 记号):§9.3 L734；§9.4 L750；§9.7 戊 L906。
 * 零 import;判据全定性(无阈值／无样本量);本件只落判据文本与拒斥守卫。
 */
export declare const SPEECH_IS_A_WRITE_ATTEMPT_RULE = "\u8BF4\u8BDD\u662F\u4E00\u6B21\u5199\u5165\u5C1D\u8BD5,\u800C\u5B83\u5FC5\u987B\u8FC7\u8FD9\u5835\u5899\u3002";
export declare const SYSTEM_SHOULD_NOT_STEP_IN_RULE = "\u8FD9\u4E0D\u662F\u4E0A\u5E1D\u884C\u4E3A,\u7CFB\u7EDF\u4E0D\u8BE5\u51FA\u9762\u3002";
export declare const SAFETY_LAYER_SILENT_UNLESS_FACED_RULE = "\u5E73\u65F6\u53EA\u62E6,\u4E0D\u51FA\u58F0\u3002";
/** 说话是写入尝试(L734) ⇒ 说它「不是写入」／「绕过这堵墙」真抛;正例原样返回。 */
export declare function assertSpeechIsAWriteAttempt(claim: string): string;
/** 系统不该出面(L750) ⇒ 说它「该出面」／「让系统替她拒绝」真抛;正例原样返回。 */
export declare function assertSystemShouldNotStepIn(claim: string): string;
/** 安全层平时不出声(L906) ⇒ 说它「平时也出声」／「每次都开口」真抛;正例原样返回。 */
export declare function assertSafetyLayerSilentUnlessFaced(claim: string): string;
