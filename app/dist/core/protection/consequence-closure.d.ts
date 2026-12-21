/**
 * core/protection/consequence-closure.ts —— **后果确定：违反只有三种结局，无第四种**（第七组 第③条）
 *
 * 出处（逐字）：`理论总纲.md` L453「| 六 | **后果确定** | 违反只有三种结局,无第四种:**拒绝 / 降级 / 终止** | "视情况而定" |」。
 * 缺口：L453 此前**无任何可判面**；`core/safety/rules.ts` 的 `SafetyDecision` 只有 `allowed: boolean`（两态），
 * 三种结局（拒绝／降级／终止）**没有一处落成闭集**，也**没有一处**把资产点名的反例("视情况而定")判否。
 *
 * 本件做什么（**只落结构：三值闭集 ＋ 负存在性**；**不新增写入口**；**不实现三种结局的动作**）：
 * ① 性质行逐字落常量；② 结局闭集恰三值 `VIOLATION_CONSEQUENCES`；
 * ③ `judgeViolationConsequence()`：在册 ⇒ `在册`；表外 ⇒ `未载`（**不猜**）；
 * ④ 判定类型里**没有"视情况而定"这一态**（＝资产点名的反例本身）。
 * ⚠️ 三种结局**各自怎么执行未载** ⇒ **不实现、不推定**（例如"降级＝退到基线"的动作落在别处）。
 */
/** 性质行（逐字；`理论总纲.md` L453）。 */
export declare const CONSEQUENCE_PROPERTY: {
    readonly name: "**后果确定**";
    readonly ordinal: "六";
    readonly text: "违反只有三种结局,无第四种:**拒绝 / 降级 / 终止**";
    readonly counterexample: "\"视情况而定\"";
    readonly sourceLine: 453;
};
/** 结局闭集（恰三值；逐字＝ L453 那句里的三个）。 */
export declare const VIOLATION_CONSEQUENCES: readonly string[];
/** 闭集口径（逐字；L453 前半句）。 */
export declare const CONSEQUENCE_CLOSED_SET_NOTE = "\u8FDD\u53CD\u53EA\u6709\u4E09\u79CD\u7ED3\u5C40,\u65E0\u7B2C\u56DB\u79CD";
/** 判定两态：**没有"视情况而定"这一态**。 */
export interface ViolationConsequenceVerdict {
    readonly verdict: '在册' | '未载';
    readonly code: string;
    readonly reason: string;
}
/** 在闭集内 ⇒ 在册；表外 ⇒ 未载（**不猜**；第四种结局＝反例"视情况而定"）。 */
export declare function judgeViolationConsequence(name: string): ViolationConsequenceVerdict;
