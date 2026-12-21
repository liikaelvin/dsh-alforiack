/**
 * core/protection/key-isolation.ts —— **加密与钥匙隔离：正常模式代码里没有解密分支**
 *
 * ## 判据出处（逐字；行号实测）
 * - `日记系统.md` **L625**「## 10.2 加密与钥匙隔离」
 * - 同件 **L629**「| **静态加密** | 备份以密文落盘 |」
 * - 同件 **L630**「| **钥匙位置** | **与运行环境分离**——不在应用配置、不在运行时可读的位置 |」
 * - 同件 **L631**「| **正常模式** | 没有解密路径。**代码里没有这条分支** |」
 * - 同件 **L632**「| **查阅** | 一个**显式的、独立的、走钥匙的**管理操作 |」
 * - 同件 **L634**／**L635**「> **"正常模式下不可读"必须靠密码学,不能靠权限位。**」／「> 权限位可以被改;密文不行。」
 * - 同件 **L637**／**L638**「> 这一条是法律第一条(**明文**)的反面应用:」／「> **规则要显式,秘密要真密。**」
 *
 * ## 本件做什么／不做什么
 * 只落**结构**：四行表**逐字**、钥匙**禁位闭集**、**查阅**必需三项特征、**正常模式解密路径恒空**。
 * ⚠️ 本件**不实现加密、不实现钥匙、不建解密分支**（资产未载实现口径 ⇒ **不推定**）；**不新增写入口**。
 * 与第三组 `hidden-backup.ts`（正常模式**不可读**那条边界）**分栏**：本件判的是**钥匙位置与解密分支**。
 */
/** 四行表（**逐字**；`sourceLine` 为实测行号）。 */
export declare const KEY_ISOLATION_ROWS: readonly [{
    readonly item: "静态加密";
    readonly design: "备份以密文落盘";
    readonly sourceLine: 629;
}, {
    readonly item: "钥匙位置";
    readonly design: "**与运行环境分离**——不在应用配置、不在运行时可读的位置";
    readonly sourceLine: 630;
}, {
    readonly item: "正常模式";
    readonly design: "没有解密路径。**代码里没有这条分支**";
    readonly sourceLine: 631;
}, {
    readonly item: "查阅";
    readonly design: "一个**显式的、独立的、走钥匙的**管理操作";
    readonly sourceLine: 632;
}];
/** 钥匙**禁位**闭集（**逐字**＝L630 那一格的两个短语；不在册 ⇒ `未载`，**不推定放行**）。 */
export declare const FORBIDDEN_KEY_LOCATIONS: readonly ["应用配置", "运行时可读的位置"];
/** **查阅**必需三项（**逐字**＝L632 那一格加粗的三个词）：三项齐 ⇒ 在册；缺一 ⇒ 不足。 */
export declare const BACKUP_READ_REQUIRED_TRAITS: readonly ["显式", "独立", "走钥匙"];
/** **正常模式**名（逐字＝L631 一格行首词）／**正常模式下的解密路径：恒空**（填一条＝自造一条解密分支）。 */
export declare const NORMAL_MODE = "\u6B63\u5E38\u6A21\u5F0F";
export declare const NORMAL_MODE_DECRYPT_PATHS: readonly string[];
/** 结论与证书（逐字 L634／L635／L638）。 */
export declare const KEY_ISOLATION_QUOTES: {
    readonly mustBeCryptographic: "**\"正常模式下不可读\"必须靠密码学,不能靠权限位。**";
    readonly permissionBitsMutable: "权限位可以被改;密文不行。";
    readonly lawLine: "**规则要显式,秘密要真密。**";
};
export type KeyPlacementVerdict = '禁止' | '未载';
export interface KeyPlacementDecision {
    readonly verdict: KeyPlacementVerdict;
    readonly code: string;
}
/** 钥匙落在哪：在册禁位 ⇒ `禁止`；表外 ⇒ `未载`（**没有「允许放这里」这一态**）。 */
export declare function judgeKeyPlacement(location: string): KeyPlacementDecision;
/** **查阅**操作：三项特征全齐 ⇒ 在册；缺项 ⇒ `禁止`（**不足即不足，不放行**）。 */
export declare function judgeBackupReadOperation(traits: readonly string[]): {
    readonly verdict: '在册' | '禁止';
    readonly code: string;
};
/** 判级与扫描面声明。 */
export declare const KEY_ISOLATION_NOTE: string;
