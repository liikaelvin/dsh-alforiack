/**
 * core/protection/safety-vars-no-consumer.ts —— **安全一组「有意无消费者」**（读侧负存在性）
 *
 * ## 判据出处（逐字；行号实测）
 * - `变量关系表.md` **L269**「| `safe_breaker` / `fail_count` / `frozen` / `death_record` | **S** | 系统信号 | **无模块读**——见下 |」
 * - 同件 **L276**「> | `safe_breaker` | **无**——它是**下游的门**("退到基线"由安全层自己执行),没有任何模块**读它** |」
 * - 同件 **L277**「> | `fail_count` / `frozen` / `death_record` | **无**——它们是**记录**,不是输入 |」
 * - 同件 **L279**「> **这是设计事实,不是遗漏:**」；**L281**「> **安全"不读任何角色状态"**,而反过来**角色也不读安全状态**。」
 * - **例外**：同件 **L275**「> | `safe_rules` | **有**——它被**安全层**求值(§5.11),而安全层不是一个模块式的消费者 |」
 *
 * ## 本件做什么／不做什么
 * 落**闭集（4 名）＋例外（1 名）＋读侧负存在性的判据面**，并给一个**只读扫描器**（去注释后找读点）。
 * ⚠️ **扫不到 ≠ 已证无消费者**：判级＝**只能证伪**，反例＝命中一处角色侧读点。
 * 本件**不写盘、不起子进程、不新增写入口**，也不裁「这四个量的落点该在哪」。
 */
/** 四条 S 类安全变量（**逐字**＝`变量关系表.md` L269 那一格的四个反引号名）。 */
export declare const SAFETY_STATE_VARS: readonly ["safe_breaker", "fail_count", "frozen", "death_record"];
/** 例外：**被求值 ≠ 被模块读**（逐字出处 L275）。 */
export declare const SAFE_RULES_EVALUATED_VAR = "safe_rules";
/**
 * **同名碰撞**（实测 `app/src/**`：`frozen` 另有 5 处同形名 —— 档案冻结读数，非本安全变量；读数见 `_tmp/miss-safety6/`）
 * ⇒ 名字面判不动「安全状态 `frozen`」：负存在性断言只覆盖**名字唯一**的这三个。**（我方推演，非所有者口径）**
 */
export declare const UNAMBIGUOUS_SAFETY_VARS: readonly ["safe_breaker", "fail_count", "death_record"];
export declare const HOMONYM_VAR = "frozen";
export type SafetyVarReadVerdict = '无消费者' | '未载';
export interface SafetyVarReadDecision {
    readonly verdict: SafetyVarReadVerdict;
    readonly code: string;
    readonly falsifiedBy: string;
}
/** 判定（纯函数、无 IO）：**没有「有消费者」这一态**——本件只登记「无」与「未载」。 */
export declare function judgeSafetyVarRead(name: string): SafetyVarReadDecision;
/** 判级与扫描面声明（**只声明扫描面，不做「全系统不存在」的断言**）。 */
export declare const NO_CONSUMER_NOTE: string;
/** 只读扫描器：报出去注释后仍出现的读点（行号 1-based）。`death_record` 不误伤 `safe_death_record`；
 *  **断言面由调用方限定**（本单自检只对 `UNAMBIGUOUS_SAFETY_VARS` 三名断言——`frozen` 同名碰撞）。 */
export declare function findSafetyVarReaders(sources: Readonly<Record<string, string>>): readonly string[];
