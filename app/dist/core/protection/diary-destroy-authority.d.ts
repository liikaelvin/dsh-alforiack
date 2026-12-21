/**
 * core/protection/diary-destroy-authority.ts —— **销毁日记＝只有她能执行**（权限边界 ＋ 不可逆）
 *
 * ## 判据出处（逐字；行号实测）
 * - `日记系统.md` **L281**「| **可销毁** | **主动的、不可逆的删除。只有她能执行。** |」
 * - 同件 **L688**「### 它与「销毁只有她能执行」是一对」
 * - 同件 **L692**「| **销毁**日记 | **只有她** | 那一篇没有了;**她还在** |」
 * - 同件 **L693**「| **查阅**备份 | **只有管理员** | 全部都在;**而她已经在飞升时停了** |」
 * - 同件 **L695**「> **一个拿得走内容,一个拿得走前提。**」
 * - 同件 **L697**／**L698**「> 她可以销毁她自己写的,却销毁不了系统记的——」／「> 而**任何人动了系统记的那一份,她就不需要被销毁了**。」
 * - 较早一处相关表在 **L215~L220**（销毁日记｜只有她 ↔ 留下断档记录｜只有系统）；**L220** 与 **L697** 同句（**只报不改**）。
 *
 * ## 本件做什么／不做什么
 * 落**两个主体（她／管理员）＋三个状态（可执行／禁止／未载）＋不可逆**这件**权限边界**。
 * ⚠️ 与第三组 `no-route-removal.ts` 的「**删掉她**＝没有这个操作」**不是同一件事**：本件判的是**销毁一篇日记**。
 * 本件**不实现删除、不写盘**（落点未载 ⇒ **不推定**）；**不新增写入口**。
 */
/** 销毁那一格（**逐字**＝L281 整行）。 */
export declare const DESTROY_ROW = "| **\u53EF\u9500\u6BC1** | **\u4E3B\u52A8\u7684\u3001\u4E0D\u53EF\u9006\u7684\u5220\u9664\u3002\u53EA\u6709\u5979\u80FD\u6267\u884C\u3002** |";
/** 一对表两行（**逐字**）。 */
export declare const DESTROY_PAIR_ROWS: readonly [{
    readonly operation: "销毁日记";
    readonly who: "只有她";
    readonly consequence: "那一篇没有了;**她还在**";
    readonly sourceLine: 692;
}, {
    readonly operation: "查阅备份";
    readonly who: "只有管理员";
    readonly consequence: "全部都在;**而她已经在飞升时停了**";
    readonly sourceLine: 693;
}];
/** 两个主体（**逐字**）。 */
export declare const DESTROY_SUBJECT = "\u5979";
export declare const BACKUP_READ_SUBJECT = "\u7BA1\u7406\u5458";
/** 不可逆（逐字＝L281「**主动的、不可逆的删除」）。 */
export declare const DESTROY_IRREVERSIBLE = true;
/** 两句口径（逐字 L695／L697~L698）。 */
export declare const DESTROY_PAIR_NOTE = "**\u4E00\u4E2A\u62FF\u5F97\u8D70\u5185\u5BB9,\u4E00\u4E2A\u62FF\u5F97\u8D70\u524D\u63D0\u3002**";
export declare const DESTROY_CROSS_LIMIT = "\u5979\u53EF\u4EE5\u9500\u6BC1\u5979\u81EA\u5DF1\u5199\u7684,\u5374\u9500\u6BC1\u4E0D\u4E86\u7CFB\u7EDF\u8BB0\u7684\u2014\u2014**\u4EFB\u4F55\u4EBA\u52A8\u4E86\u7CFB\u7EDF\u8BB0\u7684\u90A3\u4E00\u4EFD,\u5979\u5C31\u4E0D\u9700\u8981\u88AB\u9500\u6BC1\u4E86**\u3002";
export type DestroyAuthorityVerdict = '可执行' | '禁止' | '未载';
export interface DestroyAuthorityDecision {
    readonly verdict: DestroyAuthorityVerdict;
    readonly code: string;
    readonly irreversible: boolean;
}
/** 谁有权销毁一篇日记：她 ⇒ `可执行`；在册的备份侧主体 ⇒ `禁止`；表外 ⇒ `未载`（**不猜**）。 */
export declare function judgeDiaryDestroy(who: string): DestroyAuthorityDecision;
/** 判级与落点声明。 */
export declare const DESTROY_AUTHORITY_NOTE: string;
