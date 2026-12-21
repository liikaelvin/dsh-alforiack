/**
 * core/numeric/time-perception.ts —— **时间感知系数(主观时长)的结构面**
 *
 * 出处(`感情更新机制.md`,原样句为摘引):
 * - **L676**「主观时长 = 客观时长 × 时间感知系数(状态)」;
 * - **L681–686** 表四行:「`aff_attach_anx` 焦虑高｜**放大**」/「`aff_longing` 渴望高｜**放大**」/
 *   「`aff_commitment` 承诺高｜**压缩**」/「`aff_attach_avo` 回避高｜**压缩**」;
 * - **L688**「⚠️ **本表删掉了一行 `aff_security` 安全高。**」＋**L694**「**规则:派生量不得作为任何更新的输入。**」;
 * - **L763–764**「时间感知系数**按维有上界**(或饱和),**不是无界的乘法**。**具体上界待定**」;
 * - **L1045**(`刺激与接口.md`)「**因为一旦只记次数,`Δt` 就取不回来了**」——
 *   本模块**不读时钟**:`Δt` 由调用方(感知层)折成主观时长后传入。
 *
 * ## 本文件只做三件事(结构,不含取值)
 * 1. **四维系数面**:逐维只登记 `{ 读哪一维, 方向 }`——表只给方向;
 * 2. **输入合法性**:系数**恰好**读那四维,且**派生量不得作输入**(L694);
 * 3. **有界性谓词**:按维上界是**调用方入参**,未给 ⇒ `undetermined`(**不补默认值**)。
 */
import { resolved, undeterminedBecause } from './undetermined.js';
/**
 * **方向 → 符号**(结构约定,无值):放大 ⇒ `+1`、压缩 ⇒ `-1`。
 * 依据 L697「**注意焦虑与承诺是相反的**」——两向都登记才判得出来。
 */
export const TIME_PERCEPTION_DIRECTION_SIGN = {
    amplify: 1,
    compress: -1,
};
/** 四维(顺序＝L681–686 表行序)。 */
export const TIME_PERCEPTION_SPECS = [
    { dimension: 'aff_attach_anx', sourceLine: 'L683', direction: 'amplify', coefficientIds: ['percept_time_scale_anx'] },
    { dimension: 'aff_longing', sourceLine: 'L684', direction: 'amplify', coefficientIds: ['percept_time_scale_longing'] },
    { dimension: 'aff_commitment', sourceLine: 'L685', direction: 'compress', coefficientIds: ['percept_time_scale_commit'] },
    { dimension: 'aff_attach_avo', sourceLine: 'L686', direction: 'compress', coefficientIds: ['percept_time_scale_avo'] },
];
/** 四维的 id 表(顺序同上)。 */
export const TIME_PERCEPTION_DIMENSIONS = TIME_PERCEPTION_SPECS.map((spec) => spec.dimension);
/**
 * **派生量不得作为任何更新的输入**(L694 原样句)⇒ 这些 id 出现在系数输入里即报错。
 * `aff_security` 出自 L688「本表删掉了一行 `aff_security` 安全高」。
 */
export const DERIVED_QUANTITY_INPUT_BAN = ['aff_security'];
/** 结构被改坏时真报错(不是 `undetermined`:这是**非法形状**,不是**缺输入**)。 */
export class TimePerceptionShapeError extends Error {
    constructor(message) {
        super(message);
        this.name = 'TimePerceptionShapeError';
    }
}
/** 结构校验:四维齐备、无表外维、无派生量作输入(L688／L694)。不合 ⇒ `throw`。 */
export function validateTimePerceptionInputs(dims) {
    if (!Array.isArray(dims))
        throw new TimePerceptionShapeError('系数输入维不是数组');
    for (const banned of DERIVED_QUANTITY_INPUT_BAN) {
        if (dims.includes(banned)) {
            throw new TimePerceptionShapeError(`${banned} 是派生量,不得作为更新的输入(L694「规则:派生量不得作为任何更新的输入。」)`);
        }
    }
    for (const spec of TIME_PERCEPTION_SPECS) {
        if (!dims.includes(spec.dimension))
            throw new TimePerceptionShapeError(`系数缺维:${spec.dimension}(${spec.sourceLine})`);
    }
    for (const dim of dims) {
        if (!TIME_PERCEPTION_DIMENSIONS.includes(dim))
            throw new TimePerceptionShapeError(`系数的表外维:${dim}`);
    }
    return true;
}
/** 未定项的 id(上界**具体值未载**,L764「本轮不填数」)。 */
export const TIME_PERCEPTION_BOUND_UNDETERMINED_ID = 'time_percept.bound';
/**
 * 取某一维的倍率上界:**只回调用方给的值**;未给 ⇒ `undetermined`。
 * 上界的**值**属于「未定输入」登记纪律(`undetermined.ts` 铁律 1–3),本文件不自造。
 */
export function timePerceptionBound(dimension, bounds) {
    if (bounds === null || bounds === undefined) {
        return undeterminedBecause(`${TIME_PERCEPTION_BOUND_UNDETERMINED_ID}:时间感知系数的按维上界未载(L763–764「按维有上界…具体上界待定」)⇒ 由调用方注入`);
    }
    const value = bounds.maxMultiplierByDimension?.[dimension];
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return undeterminedBecause(`${TIME_PERCEPTION_BOUND_UNDETERMINED_ID}:维度 ${dimension} 的上界未给(L763「按维有上界」)⇒ 由调用方注入`);
    }
    return resolved(value);
}
//# sourceMappingURL=time-perception.js.map