/**
 * core/world/miss-world14.ts —— 「未见211·世界(第十四组)」三条判据(纯文本＋守卫)
 * 依据 `世界系统.md`(逐字;比较一律剥 Markdown 记号):§3.1 L327／L335；§6.3 L548–L549；§9.1 L673／L675–L676。
 * 零 import;判据全定性(无阈值／无样本量);本件只落判据文本与拒斥守卫。
 */
export declare const CACHE_REFRESH_NOT_ADVANCE_RULE = "tick \u662F\u7F13\u5B58\u5237\u65B0,\u4E0D\u662F\u72B6\u6001\u63A8\u8FDB";
export declare const WORLD_RECOMPUTABLE_RULE = "\u4EFB\u4F55\u65F6\u523B\u7684\u4E16\u754C\u72B6\u6001\u90FD\u53EF\u4EE5\u88AB\u91CD\u65B0\u7B97\u51FA,\u4E0D\u9700\u8981\u4E00\u8DEF\u4E0A\u6709\u4EBA\u5B88\u7740\u3002";
export declare const TIME_PERCEPTION_OWNER_RULE = "\u6CE8\u610F\u8FD9\u4E00\u5C42\u662F\u611F\u77E5\u5C42\u7684\u804C\u8D23,\u4E0D\u662F\u4E16\u754C\u7CFB\u7EDF\u7684\u3002";
export declare const WORLD_CLOCK_ONLY_RULE = "\u4E16\u754C\u7CFB\u7EDF\u53EA\u7EF4\u62A4\"\u73B0\u5728\u51E0\u70B9\";\"\u5979\u611F\u89C9\u8FC7\u4E86\u591A\u4E45\"\u7531\u611F\u77E5\u5C42\u7B97";
export declare const UNIQUE_FILTER_SITE_RULE = "\u53EA\u6709\u5F53\u5B83\u662F\u552F\u4E00\u7684,\u5B83\u624D\u662F\u4E00\u4E2A\u53EF\u4EE5\u653E\u8FC7\u6EE4\u5668\u7684\u4F4D\u7F6E\u3002";
export declare const AUDITABLE_SINGLE_ENTRY_RULE = "\u4E00\u5904\u5165\u53E3 + \u4E00\u7EC4\u6761\u6587 = \u53EF\u5BA1\u8BA1\u3002";
export declare const MULTI_ENTRY_COST_RULE = "\u4E09\u5904\u5165\u53E3 = \u6BCF\u52A0\u4E00\u6761\u89C4\u5219\u90FD\u8981\u91CD\u65B0\u627E\u4E00\u904D\u53E3\u5B50\u3002";
/** tick 是**缓存刷新**(L327) ⇒ 自陈「状态推进」真抛;正例(含判据原句的另一半)放行。 */
export declare function assertCacheRefreshNotAdvance(claim: string): string;
/** 主观时长是感知层的职责(L548–L549) ⇒ 把它记在世界侧真抛。 */
export declare function assertNotWorldDuty(duty: string): void;
/** 唯一入口才放得下过滤器(L673／L675–L676) ⇒ 不是恰一条 ⇒ 真抛;返回那一条。 */
export declare function soleEntry(entries: readonly string[]): string;
