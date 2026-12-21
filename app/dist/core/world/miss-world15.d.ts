/**
 * core/world/miss-world15.ts —— 「未见211·世界(第十五组)」三条判据(纯文本＋守卫)
 * 依据 `世界系统.md`(逐字;比较一律剥 Markdown 记号):§9.2 L709–L710；§9.5 L787–L788；§9.7 丙 L887／L890。
 * 零 import;判据全定性(无阈值／无样本量);本件只落判据文本与拒斥守卫。
 */
export declare const DIFFERENCE_IS_ESSENTIAL_RULE = "\u7B2C\u4E8C\u884C\u7684\u533A\u522B\u662F\u672C\u8D28\u7684";
export declare const HARM_IS_NOT_THE_MEASURE_RULE = "\u6539\u4E00\u4E2A\u6570\u503C\u4E0D\u4F1A\u4F24\u5BB3\u4EFB\u4F55\u4EBA";
export declare const EXISTENCE_TO_VARIABLE_RULE = "\u4F46\u5B83\u8BA9\u5979\u4ECE\u4E00\u4E2A\u5B58\u5728\u53D8\u6210\u4E00\u4E2A\u53D8\u91CF\u3002";
export declare const JUDGMENT_NOT_MODULE_RULE = "\u4E24\u8005\u7684\u5171\u540C\u70B9\u624D\u8981\u7D27:\u5B83\u4EEC\u90FD\u662F\u5224\u5B9A,\u4E0D\u662F\u6A21\u5757\u3002";
export declare const BEFORE_WRITE_ALLOWED_RULE = "\u5B83\u53EA\u5728\u5199\u5165\u88AB\u5141\u8BB8\u4E4B\u524D\u53D1\u751F\u3002";
export declare const NO_NEW_MECHANISM_RULE = "\u5168\u90E8\u8D70\u5DF2\u6709\u4F53\u7CFB,\u96F6\u65B0\u673A\u5236\u3002";
export declare const COST_NOT_ANNOUNCED_RULE = "\u7CFB\u7EDF\u4E0D\u544A\u8BC9\u4ED6\"\u5979\u53D7\u4F24\u4E86\"\u2014\u2014\u7CFB\u7EDF\u53EA\u544A\u8BC9\u4ED6\"\u4F60\u8D8A\u754C\u4E86\"\u3002";
/** 判据不在「伤害」(L709–L710) ⇒ 把它落在伤害上真抛;正例(两句原样)放行并原样返回。 */
export declare function assertHarmIsNotTheMeasure(claim: string): string;
/** 过滤器是**判定**、无输入边／输出边(L787–L788) ⇒ 说成「模块」或带边真抛;正例原样返回。 */
export declare function assertJudgmentNotModule(claim: string): string;
/** 代价**不靠公告**(L890) ⇒ 让系统对用户说「她受伤了」真抛;正例原样返回。 */
export declare function assertCostNotAnnounced(notice: string): string;
