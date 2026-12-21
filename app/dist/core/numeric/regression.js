/**
 * core/numeric/regression.ts —— **感情回归**
 *
 * 出处:`team/spec-stage3.md` §3 第 4 项 —— **式子已载**:
 * `回归 = (基础值 − 当前值) × 回归系数`;而**回归系数 #30 数值未定**。
 *
 * 逐步迭代:`x_{n+1} = x_n + (base − x_n)·k`
 * 同一式的闭式解:`x_n = base + (x_0 − base)·(1 − k)^n`(参考解,满足 OBS-008)。
 *
 * ## 原为 tick、现为事件驱动（2026-10-15 所有者裁定）
 * 旧口径:入参叫 `ticks`(tick 数)—— tick 这一档刻度**已删**。
 * ⇒ 本文件把**标识符**改名为 `steps`,**数值语义一字未动**;
 *   把「步」改写成「按 `Δt` 连续回归」需要**系数 ↔ 真实时间的换算依据**,本批**未取得**
 *   （系数本身仍是未定输入 `aff.regression_coefficient`）⇒ **不自行换算、不填数**,列入报告待裁项。
 */
import { requireNumber, resolved, undeterminedWithReason } from './undetermined.js';
/** 逐步 迭代(含初值,长度 `steps + 1`)。 */
export function regressionIterate(start, base, coefficient, steps) {
    const series = [start];
    let current = start;
    for (let i = 0; i < steps; i += 1) {
        current += (base - current) * coefficient;
        series.push(current);
    }
    return series;
}
/** 同一式的闭式解(参考解)。 */
export function regressionClosedForm(start, base, coefficient, steps) {
    const series = [];
    for (let n = 0; n <= steps; n += 1) {
        series.push(base + (start - base) * (1 - coefficient) ** n);
    }
    return series;
}
/** 带未定检查的入口(系数没传 ⇒ `undetermined`)。 */
export function regressionCurve(inputs) {
    const coefficient = requireNumber(inputs.coefficient, 'aff.regression_coefficient');
    if (coefficient.status === 'undetermined') {
        return undeterminedWithReason(coefficient.reason);
    }
    return resolved(regressionIterate(inputs.start, inputs.base, coefficient.value, inputs.steps));
}
/** 闭式解入口。 */
export function regressionCurveClosedForm(inputs) {
    const coefficient = requireNumber(inputs.coefficient, 'aff.regression_coefficient');
    if (coefficient.status === 'undetermined') {
        return undeterminedWithReason(coefficient.reason);
    }
    return resolved(regressionClosedForm(inputs.start, inputs.base, coefficient.value, inputs.steps));
}
/** **整数 · 语义 A(每步截断)**:`x_{n+1} = x_n + ⌊(base − x_n)·p / D⌋`。 */
export function regressionIntegerIterate(start, base, numerator, denominator, steps) {
    const series = [start];
    let current = start;
    for (let i = 0; i < steps; i += 1) {
        current += ((base - current) * numerator) / denominator;
        series.push(current);
    }
    return series;
}
/** **整数 · 语义 B(只在读出时截断)**:`x_n = ⌊base + (x_0 − base)·(D − p)^n / D^n⌋`。 */
export function regressionIntegerClosedForm(start, base, numerator, denominator, steps) {
    const series = [];
    for (let n = 0; n <= steps; n += 1) {
        series.push(base + ((start - base) * (denominator - numerator) ** BigInt(n)) / denominator ** BigInt(n));
    }
    return series;
}
/**
 * **整数 · 精确有理**:逐步 迭代(分母按 `D^n` 递推)。
 * 递推:`A_{n+1} = A_n·D + (base·D^n − A_n)·p`,其中 `x_n = A_n / D^n`。
 */
export function regressionRationalIterate(start, base, numerator, denominator, steps) {
    const series = [{ numerator: start, denominator: 1n }];
    let a = start;
    let d = 1n;
    for (let i = 0; i < steps; i += 1) {
        a = a * denominator + (base * d - a) * numerator;
        d *= denominator;
        series.push({ numerator: a, denominator: d });
    }
    return series;
}
/** **整数 · 精确有理**的闭式解:`x_n = base + (x_0 − base)·(D − p)^n / D^n`。 */
export function regressionRationalClosedForm(start, base, numerator, denominator, steps) {
    const series = [];
    for (let n = 0; n <= steps; n += 1) {
        series.push({
            numerator: base * denominator ** BigInt(n) + (start - base) * (denominator - numerator) ** BigInt(n),
            denominator: denominator ** BigInt(n),
        });
    }
    return series;
}
//# sourceMappingURL=regression.js.map