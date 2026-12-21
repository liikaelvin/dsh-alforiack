/**
 * core/world/miss-world17.ts —— 「未见211·世界(第十七组)」三条判据(纯文本＋守卫)
 * 依据 `世界系统.md`(逐字;比较一律剥 Markdown 记号):§2.3.1 L154；§7.1 L591；§9.7 L911。
 * 零 import;判据全定性(无阈值／无样本量);本件只落判据文本与拒斥守卫。
 */
export declare const PERCEPTION_READS_WORLD_ONLY_RULE = "\u60C5\u7EEA\u4E0D\u8BFB,\u8BB0\u5FC6\u4E0D\u8BFB,\u65E5\u8BB0\u4E0D\u8BFB\u3002";
export declare const WORLD_NOT_EMOTION_REMOTE_RULE = "\u5982\u679C\u6F6E\u6C50\u4E5F\u53BB\u6539\u6570\u503C,\u90A3\"\u4E16\u754C\"\u5C31\u53D8\u6210\u4E86\u4E00\u6574\u5957\u5BF9\u60C5\u7EEA\u7684\u9065\u63A7\u5668,";
export declare const FILTER_IS_NOT_A_CHARACTER_RULE = "\u5B83\u4E0D\u662F\u4E00\u4E2A\u89D2\u8272:\u6CA1\u6709\u540D\u5B57\u3001\u6CA1\u6709\u5F62\u8C61\u3001\u4E5F\u4E0D\u8FDB\u5165\u5979\u7684\u4E16\u754C\u3002";
/** 感知层**只读世界侧**(L154) ⇒ 说它「读情绪」／「读日记」真抛;正例原样返回。 */
export declare function assertPerceptionReadsWorldOnly(claim: string): string;
/** 潮汐**不改数值**(L591) ⇒ 说它「潮汐改数值」／「用潮汐调情绪」真抛;正例原样返回。 */
export declare function assertWorldNotEmotionRemote(claim: string): string;
/** 那道过滤器**不是角色**(L911) ⇒ 说它「是一个角色」／「给它起名」真抛;正例原样返回。 */
export declare function assertFilterIsNotACharacter(claim: string): string;
