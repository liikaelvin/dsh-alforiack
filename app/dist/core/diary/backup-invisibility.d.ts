/**
 * core/diary/backup-invisibility.ts —— §4.1／§10.1 隐藏备份「她不知道它存在」的三处**否定**分句
 *
 * 原样句:`日记系统.md` L264「**日记独立存储,不进入记忆系统的检索库。它有自己的存储域。**」／
 * L271「| 存储域 | 日记库 | **独立的加密存储** |」／L610「| **作者** | **她** | **系统** |」／
 * L612「| **她可见吗** | 是 | **否** |」／L613「| **参与推演吗** | 是 | **绝不** |」／
 * L619「> 备份**不进注入、不进检索、不影响任何状态**。」／L620「> 从她的角度看,**这份东西不存在。**」
 * ⚠️ 主表 `#8`(L248·L260~273·L589~623) 的「只追加」「查阅权」已由 D5／D6 落在 `library.ts`
 *   (`appendBackupEntry`／`backupReadVerdict`);本件**只落余下三处否定分句**,不重写那两面。
 * 资产未载处一律**真抛**,不发明默认值;**无写盘、无路由、零 `Date.now()`**。
 */
/** D16 三否定的落点(L619／L620):备份只在她视角之外。 */
export declare function assertNoPushPath(landing: {
    readonly injection: boolean;
    readonly retrieval: boolean;
    readonly state: boolean;
}): 'invisible-to-her';
/** D17 §10.1 表的隐藏备份一列(L610／L612／L613):系统·否·绝不。 */
export declare function assertHiddenBackupRow(row: {
    readonly author: '她' | '系统';
    readonly visibleToHer: boolean;
    readonly participatesInInference: boolean;
}): {
    readonly author: '她' | '系统';
    readonly visibleToHer: boolean;
    readonly participatesInInference: boolean;
};
/** D18 两个存储域(L264／L271):日记库自成一域、不进记忆检索;备份是独立另一域。 */
export declare function assertSeparateStorageDomain(domains: {
    readonly diaryStore: string;
    readonly backupStore: string;
    readonly memoryRetrieval: string;
}): {
    readonly diaryStore: string;
    readonly backupStore: string;
    readonly memoryRetrieval: string;
};
