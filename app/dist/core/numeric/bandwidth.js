/**
 * core/numeric/bandwidth.ts —— **带宽系数**（A-19）：一个系数、三处消费面（输入保真／记忆读写／输出组织）
 *
 * ## 出处（逐条对行，`team/spec-clarity.md`）
 * - **L118–L122（§5·五·四）**：「**作用面＝一个带宽系数，落到三处**：1. **输入保真**……2. **记忆读写**……
 *   3. **输出组织**（句子短、连贯差、答非所问）」；
 * - 既有唯一落点：`core/subconscious/recall.ts:596-599`（注意力窗口容量 `⌈n·(1−唤醒)⌉`）——H98 判 A-19「三处只落一处」。
 *
 * ## 本件的位置
 * - **唯一算式处**：系数由驱动量算一次（`bandwidthCoefficientOf`），三处消费面**都只吃这个系数**，
 *   不许各处自己再写一遍「1 − 唤醒」（判据①：`recall.ts` 里那行本地算式必须 0 命中）。
 * - **驱动量**：沿用既有落点的驱动量**唤醒度 `arousal`**（0–1 比例）。条款在「觉醒度」作用面下而驱动量是唤醒度，
 *   这是 h98／本单都登记**待裁**的口径疑点（报告 §五 D-1）：本件**不改驱动量**，只把算式收成一份。
 * - **不新增系数**：三处**共用同一个系数**，不是三个各自的重标定（「一个系数落到三处」的字面读法）。
 *   预算的**形状**沿用既有落点 `⌈n·c⌉`（下限 1、上限 n），本件不发明新的分配曲线。
 *
 * ## 数值纪律
 * 本件**没有可调常量**：系数只由注入的 `arousal` 算；三个面的分母（候选数／声明的句长上限）全部由调用方注入。
 * 缺／坏 ⇒ **抛**（`core/numeric/undetermined.ts` 铁律 1／3：不自造、无默认值）。
 */
/** 统一抛法（同仓 numeric 风格：前缀标模块，不兜底）。 */
function fail(message) {
    throw new Error(`[numeric] ${message}`);
}
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
/** 带宽系数的驱动量登记（口径疑点 D-1：条款在「觉醒度」下，驱动量沿用既有落点的唤醒度）。 */
export const BANDWIDTH_DRIVER = 'arousal';
/**
 * **带宽系数** `c = 1 − arousal`（钳到 `[0,1]`；`arousal ∈ [0,1]` 由调用方保证，越界即抛）。
 *
 * `c` 的含义：**1 ＝ 带宽全开**（每处都按完整份额走），`0` ⇒ 各处退到最小份额（预算算式仍给下限 1）。
 * 三处消费面拿到的都是这**同一个数**。
 */
export function bandwidthCoefficientOf(arousal) {
    if (!isFiniteNumber(arousal))
        fail(`带宽系数的驱动量 arousal 须为有限数：${JSON.stringify(arousal)}`);
    if (arousal < 0 || arousal > 1)
        fail(`带宽系数的驱动量 arousal 须在 [0,1]（比例，无默认值）：${JSON.stringify(arousal)}`);
    return 1 - arousal;
}
/**
 * **按系数缩份额的唯一算式** `budget = min(total, max(1, ⌈total·c⌉))`，`total ≤ 0 ⇒ 0`。
 *
 * 形状出处＝`recall.ts:596-599` 的既有落点（比例＋计数；下限 1、上限 total）——**原样搬来**，一个数没改：
 * 三处消费面（输入窗口容量／记忆读预算／输出句子上限）都只经这一个函数算份额，不许第二份。
 */
export function budgetOf(total, coefficient) {
    if (!isFiniteNumber(total))
        fail(`带宽份额的 total 须为有限数：${JSON.stringify(total)}`);
    if (!isFiniteNumber(coefficient))
        fail(`带宽份额的 coefficient 须为有限数：${JSON.stringify(coefficient)}`);
    if (coefficient < 0 || coefficient > 1)
        fail(`带宽份额的 coefficient 须在 [0,1]：${JSON.stringify(coefficient)}`);
    if (total <= 0)
        return 0;
    const raw = Math.ceil(total * coefficient);
    return Math.min(total, Math.max(1, raw));
}
const withRatio = (face, coefficient, full, note) => {
    const granted = budgetOf(full, coefficient);
    return Object.freeze({ face, coefficient, full, granted, ratio: full <= 0 ? 0 : granted / full, note });
};
/** **1. 输入保真**：注意力窗口容量（`recall` 的窗口槽数就吃这一面）。 */
export function inputFidelityFaceOf(coefficient, candidateCount) {
    return withRatio('input-fidelity', coefficient, candidateCount, '输入保真（窗口容量）');
}
/** **2. 记忆读写**：读预算与写保真（`granted`＝本轮可读的条目数；`ratio`＝写保真比例）。 */
export function memoryIoFaceOf(coefficient, candidateCount) {
    return withRatio('memory-io', coefficient, candidateCount, '记忆读写（读预算／写保真）');
}
/** **3. 输出组织**：句子组织上限（`full`＝调用方声明的句长上限，字符数）。 */
export function outputOrganizationFaceOf(coefficient, declaredCapChars) {
    return withRatio('output-organization', coefficient, declaredCapChars, '输出组织（句子短、连贯差、答非所问）');
}
/** 一次算三面（同一个系数）：任何一面分母缺失／为负、`arousal` 越界 ⇒ 抛。 */
export function bandwidthOf(input) {
    if (typeof input !== 'object' || input === null || Array.isArray(input)) {
        fail(`带宽输入不是对象：${JSON.stringify(input)}`);
    }
    const record = input;
    const arousal = record['arousal'];
    const coefficient = bandwidthCoefficientOf(arousal);
    const nonNegative = (key) => {
        const value = record[key];
        if (!isFiniteNumber(value) || value < 0)
            fail(`带宽输入.${key} 须为 ≥0 的有限数：${JSON.stringify(value)}`);
        return value;
    };
    const inputCandidates = nonNegative('inputCandidates');
    const memoryCandidates = nonNegative('memoryCandidates');
    const declaredCapChars = nonNegative('declaredCapChars');
    return Object.freeze({
        driver: BANDWIDTH_DRIVER,
        arousal: arousal,
        coefficient,
        faces: Object.freeze({
            inputFidelity: inputFidelityFaceOf(coefficient, inputCandidates),
            memoryIO: memoryIoFaceOf(coefficient, memoryCandidates),
            outputOrganization: outputOrganizationFaceOf(coefficient, declaredCapChars),
        }),
    });
}
//# sourceMappingURL=bandwidth.js.map