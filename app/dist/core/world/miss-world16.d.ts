/**
 * core/world/miss-world16.ts —— 「未见211·世界(第十六组)」三条判据(纯文本＋守卫)
 * 依据 `世界系统.md`(逐字;比较一律剥 Markdown 记号):§3.1 L329；§5.1.2 L443；§9.7 甲 L835。
 * 零 import;判据全定性(无阈值／无样本量);本件只落判据文本与拒斥守卫。
 */
export declare const WORLD_IS_PURE_FUNCTION_RULE = "\u6240\u4EE5\u4E16\u754C\u662F\u4E00\u4E2A\u7EAF\u51FD\u6570";
export declare const RANDOM_EVENT_FROM_SEED_RULE = "\u968F\u673A\u4E8B\u4EF6\u6BCF\u5C0F\u65F6\u72EC\u7ACB\u7531\u79CD\u5B50\u62BD\u53D6\u3002\u6C60\u5B50\u4ECE\u9884\u8BBE\u6C60\u91CC\u53D6\u3002";
export declare const STANCE_NOT_PROHIBITION_RULE = "\u4E0D\u662F\"\u6211\u7981\u6B62\u4F60\",\u662F\"\u4F60\u8D8A\u8FC7\u4E86\u8FD9\u6761\u7EBF\"";
/** 世界是**纯函数**(L329) ⇒ 说它「按调用顺序」／「记住上次结果」真抛;正例原样返回。 */
export declare function assertWorldIsPureFunction(claim: string): string;
/** 随机事件**独立由种子抽取**(L443) ⇒ 说它「按调用顺序」／「每次重新抽」真抛;正例原样返回。 */
export declare function assertRandomEventFromSeed(claim: string): string;
/** 给用户那封的立场**不是禁止**(L835) ⇒ 让它说「我禁止你」真抛;正例原样返回。 */
export declare function assertStanceNotProhibition(notice: string): string;
