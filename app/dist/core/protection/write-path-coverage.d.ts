/**
 * core/protection/write-path-coverage.ts —— **每条写入路径都受检：没有例外通道**（「未见211·安全/边界（第四组）」第③条）
 *
 * ## 缺口先写下（改前是"零份声明"：连"还没做"都无处可读）
 * `理论总纲.md` **L442~L453** 六条性质里，与"写入路径"直接相关的三条逐字为：
 * L449「| 二 | **普遍** | **每一条写入路径**都受检,没有例外通道 | 只检查对话输出,不检查记忆写入 |」／
 * L450「| 三 | **先于** | 在**写入之前**判定,不是事后补救 | 写完了再回滚 |」／
 * L451「| 四 | **不可绕过** | **没有开关**。它不能被配置关闭,也不能被运行时禁用 | "调试模式下跳过安全检查" |」。
 * ⇒ 判级 `god-block-invariants-v2.md` **L32**：`INV-043`「明文＋普遍：每条写入路径都受检，无例外通道」档位＝**只能证伪**。
 * 改前代码侧**只有一件**（`safety3` 的登记注记）声明"扫描面只声明、不做全系统断言"，
 * 但**没有一处**把这三条性质**各配一条可被反例判否的断言**，也没有一件**记明"本次没查 ＝ 不是已证无例外通道"**。
 *
 * ## 本件做什么（**只落"断言与反例面"、不裁定、不新增写入口**）
 * ① 三条性质各一行（**逐字**文案 ＋ 反例 ＋ 出处行号）⇒ `WRITE_PATH_ASSERTIONS`；
 * ② `exhaustive` **恒 `false`**（`COVERAGE_STATE = '未载'`）：本件**不声明**已证明"每一条路径都受检"；
 * ③ `judgeWritePathCoverage()`：已知路径 ⇒ `受检`（**只转记已见落点**）；未知路径 ⇒ `未载`（**不猜、不推定"已受检"**）；
 *    返回里**没有"未受检"这一态**——"没查到" ≠ "不存在"，也 ≠ "不存在例外通道"。
 * ⚠️ 本件**不新增写入口**；本件也不代替核验方下任何"无例外通道"的结论。
 */
/** 一条性质（文案逐字取自 `理论总纲.md` L446 表头与 L448~L453 六行）。 */
export interface WritePathProperty {
    /** 性质名（逐字）。 */
    readonly name: string;
    /** 序号（逐字：二／三／四）。 */
    readonly ordinal: string;
    /** 含义（逐字）。 */
    readonly text: string;
    /** 反例（逐字）。 */
    readonly counterexample: string;
    /** 资产行号。 */
    readonly sourceLine: number;
}
/** 三条（与写入路径直接相关者；逐字取自 L449／L450／L451）。 */
export declare const WRITE_PATH_ASSERTIONS: readonly WritePathProperty[];
/** 清单状态：**恒 `未载`**（本件不填列"每一条路径"——填了＝自造一份全集，那属所有者裁定）。 */
export declare const COVERAGE_STATE: "\u672A\u8F7D";
/** 「穷尽」**恒 false**：任何"已证明无例外通道"的声明**都不由本件发出**。 */
export declare const EXHAUSTIVE = false;
/** 判定三态里的两项：**没有"未受检"这一态**（"没查到" ≠ "不存在"）。 */
export interface WritePathVerdict {
    readonly verdict: '受检' | '未载';
    readonly code: string;
    readonly reason: string;
}
/** 已见落点（**只转记**，供可定位核对；不表示该落点已核验通过）。 */
export declare const KNOWN_WRITE_PATH_GUARDS: readonly {
    readonly path: string;
    readonly evidence: string;
}[];
/**
 * 判定某条写入路径的"受检"状态。
 * - 已见落点 ⇒ `受检`（**只转发证据**）；
 * - 未知路径 ⇒ `未载`（`write-path-unrecorded`）——**不猜、不当成"已受检"**。
 */
export declare function judgeWritePathCoverage(path: string): WritePathVerdict & {
    readonly exhaustive: false;
};
/** 口径声明（供产出引用；**逐字含 `god-block-invariants-v2.md` L10 的那半句**）。 */
export declare const COVERAGE_NOTE = "\u67E5\u4E0D\u5230\u53CD\u4F8B\uFF1D**\u6682\u7ACB,\u4E0D\u7B49\u4E8E\u5DF2\u8BC1**;\u672C\u4EF6\"\u7A77\u5C3D\"\u6052 false \u21D2 \u4E0D\u5F97\u7531\u672C\u4EF6\u8BFB\u6210\"\u65E0\u4F8B\u5916\u901A\u9053\u5DF2\u8BC1\"";
