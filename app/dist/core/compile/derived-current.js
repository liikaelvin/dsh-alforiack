/**
 * core/compile/derived-current.ts —— **L3「派生量去占位」：第 0 秒三组当前值**（骨架）
 * 口径：`初始化清单.md` L131「缓存的当前值 = 基线值」／L137–L139（感情六维←基础值、情绪十维←静息值、
 * 表达六维←表达基线）。只用**已载**公式：`clamp(基线 + Σ 染色)`（t0 染色项＝∅ ⇒ ＝基线，界＝槽 `low/high`）
 * 与 `(1−anx)(1−avo)`。VAD 三量**真调** `composeVad`（式子已载）；表达六维**真读驱动**（`derived-blockers.ts`）。
 *
 * 三量**值域**：净值 `[−1,1]`、矛盾度 `[0,1]`、唤醒 `[0,1]`（`numeric/vad.ts` 的 `VAD_VALUE_BOUNDS`）。原值越界 ⇒
 * **截到界内并把原值写进该行 `reason`**（不静默）。**本轮**实算入口＝`derivedThreeOfRound()`（缺项抛错点名）；
 * `deriveCurrentValues()` 仍是 t0／s3 的基线表。
 *
 * **算不出的不兜底**：每行带 `blocker`（= `core/numeric/undetermined.ts` 的登记 id）；登记 id 取不到即抛。
 * 本件**不取任何数值**（初值由调用方传入，无 IO）。
 */
import { attachmentSecurity, composeDimension } from '../numeric/compose.js';
import { ambivalenceOf, arousalWithBaseline, composeVadOfRound, mass, NEGATIVE_DIMENSIONS, POSITIVE_DIMENSIONS, valenceOf } from '../numeric/vad.js';
import { undeterminedSpec } from '../numeric/undetermined.js';
import { resolved } from '../numeric/undetermined.js';
import { EXPRESSION_DIMENSIONS } from '../expression-dimensions.js';
import { deriveExpressionBaseline, emotionStrengthOf, EXPRESSION_DRIVE_SIGNS } from '../expression-derivation.js';
import { EXPRESSION_DRIVER_PLAN } from './derived-blockers.js';
/**
 * **P/N 权重的构造缺省**（团队构造·可调，非批准值）：组内等分 `1/|组|`（正向 3 维／负向 4 维）。
 * - 依据（构造式，不是实值）：`app/data/eval-emo-coefficients.json` `_meta.derivation.weights`「W[d,f] = 1/|G_d|」同一把尺子；
 * - 可达性：`P ≤ 1`、`N ≤ 1` ⇒ 净值 ∈ [−1,1]、矛盾度 ∈ [0,1]（＝文档的 VAD 值域）；
 * - 换值纪律：所有者／参数表给出 `vad.pn_weights` 实值后由调用方传入覆盖，本文件不改。
 */
export const CONSTRUCTED_PN_WEIGHTS = Object.fromEntries([
    ...POSITIVE_DIMENSIONS.map((id) => [id, 1 / POSITIVE_DIMENSIONS.length]),
    ...NEGATIVE_DIMENSIONS.map((id) => [id, 1 / NEGATIVE_DIMENSIONS.length]),
]);
/** 感情六维＝#1–#6；情绪十维＝#10–#19（参数表 `group` 字段）；#20／#21／#29 所有者待定。 */
export const AFFECTION_INDICES = [1, 2, 3, 4, 5, 6];
export const EMOTION_INDICES = [10, 11, 12, 13, 14, 15, 16, 17, 18, 19];
export const PENDING_INDICES = [20, 21, 29];
const SRC_BASELINE = '初始化清单.md L131／L137–L139（缓存的当前值＝基线值）';
const SRC_EXPR = '参数清单.md L142 #20 ⚠／D；变量关系表.md L84–L90（驱动源）';
const SRC_VAD = 'vad.ts 头注／spec-stage3-appendix §2（式子已载；权重与负载数值未载）';
const F_CURRENT = '当前值 = clamp(基线 + Σ 染色)；t0 染色项＝∅ ⇒ = 基线值';
const F_SECURITY = '依恋安全 = (1 − 依恋焦虑)(1 − 依恋回避)';
/** 表达六维当前值（t0）＝表达基线：`clip(0 + Σ ±(1/|驱动集|)·drive, 0, 1)`（式／界已载；系数＝团队构造·可调）。 */
const F_EXPRESSION = '当前值 = 表达基线 = clip(Σ ±(1/|驱动集|)·驱动, 0, 1)（t0 无染色；spec-expression-derivation §3）';
/** 登记 id → 一句人话原因（未登记的 id 直接抛：防止代码里出现**未登记**的缺口）。 */
function blockerReason(id) {
    const spec = undeterminedSpec(id);
    return `${spec.name} —— ${spec.reason}（${spec.source}）`;
}
/** 某组当前值：走已载公式；缺槽／挂起**不兜底**，原样记 `undetermined`。 */
function currentOf(group, slot, index) {
    const base = { group, index, id: slot?.id ?? `#${String(index)}`, formula: F_CURRENT, source: SRC_BASELINE };
    if (slot === undefined)
        return { ...base, status: 'undetermined', value: null, reason: `初值表缺 #${String(index)} 槽（不兜底）`, blocker: null };
    if (slot.value === null || !Number.isFinite(slot.value)) {
        return { ...base, status: 'undetermined', value: null, reason: `初值挂起（${slot.reason ?? '未给原因'}）⇒ 无基线可落`, blocker: null };
    }
    if (typeof slot.low !== 'number' || typeof slot.high !== 'number') {
        throw new Error(`[derived-current] #${String(index)} 缺区间 low/high：clamp 的界不代拟`);
    }
    const computed = composeDimension({ baseline: slot.value, stains: [], bounds: [slot.low, slot.high] });
    if (computed.status === 'undetermined')
        return { ...base, status: 'undetermined', value: null, reason: computed.reason, blocker: 'compose.clamp_bounds' };
    return { ...base, status: 'computed', value: computed.value, reason: null, blocker: null };
}
/** 依恋安全：公式已载，输入取 #5／#6 初值；任一挂起 ⇒ `undetermined`。 */
function securityOf(byIndex) {
    const row = { group: '依恋派生量', index: null, id: 'attachment_security', formula: F_SECURITY, source: 'compose.ts attachmentSecurity；输入＝#5／#6' };
    const anx = byIndex.get(5), avo = byIndex.get(6);
    if (anx === undefined || avo === undefined || !Number.isFinite(anx.value) || !Number.isFinite(avo.value)) {
        return { ...row, status: 'undetermined', value: null, reason: '依恋焦虑／回避的初值缺或挂起（无输入不代拟）', blocker: null };
    }
    return { ...row, status: 'computed', value: attachmentSecurity(anx.value, avo.value), reason: null, blocker: null };
}
/** VAD 三量：**真调产品件**（`mass`／`arousalWithBaseline`，十维当前值＝静息值）；缺哪类输入就登哪一条，
 *  故「有 P/N 权重、无唤醒负载」时净值／矛盾度**能真算**，只有唤醒仍缺（各量各判，不互相拖住）。
 *  P/N 权重**未传** ⇒ 用 `CONSTRUCTED_PN_WEIGHTS`（团队构造·可调，理由写进 formula）；唤醒仍须调用方
 *  从 `app/data/vad-loads.json` 给 `loads`／`resting`（本件无 IO）。 */
function vadRows(values, inputs) {
    const given = inputs.vad?.weights;
    const weights = given ?? CONSTRUCTED_PN_WEIGHTS;
    const tag = given === null || given === undefined ? '；权重＝组内等分 1/|组|（团队构造·可调）' : '';
    const loads = inputs.vad?.loads ?? null, resting = inputs.vad?.resting ?? null;
    const positive = mass(POSITIVE_DIMENSIONS, values, weights);
    const negative = mass(NEGATIVE_DIMENSIONS, values, weights);
    const rowOf = (id, formula, blocker, result) => {
        const row = { group: 'VAD 派生量', index: null, id, formula, source: SRC_VAD };
        if (result.status === 'undetermined')
            return { ...row, status: 'undetermined', value: null, reason: result.reason, blocker };
        return { ...row, status: 'computed', value: result.value, reason: null, blocker: null };
    };
    const boundedOf = (bounded) => resolved(bounded.value);
    const noteOf = (bounded) => bounded.clamped ? `越界截界：原值 ${String(bounded.raw)} ⇒ ${String(bounded.value)}（上游权重/维度超域）` : null;
    const pair = (fn) => positive.status === 'undetermined' ? positive : negative.status === 'undetermined' ? negative : fn(positive.value, negative.value);
    const valence = pair(valenceOf), ambivalence = pair(ambivalenceOf);
    const noteOfPair = (v) => 'status' in v ? null : noteOf(v);
    return [
        { ...rowOf('emo_valence', `P − N（P=Σ正维×权重;N=Σ负维×权重）${tag}；净值值域 [−1,1]`, 'vad.pn_weights', 'status' in valence ? valence : boundedOf(valence)), reason: noteOfPair(valence) },
        { ...rowOf('emo_ambivalence', `min(P, N)${tag}；矛盾度值域 [0,1]`, 'vad.pn_weights', 'status' in ambivalence ? ambivalence : boundedOf(ambivalence)), reason: noteOfPair(ambivalence) },
        rowOf('emo_arousal', 'clamp(静息基线 + Σ 负载ᵢ × (维度ᵢ − 静息ᵢ), 0, 1)', 'vad.arousal_loads', arousalWithBaseline(values, loads, resting)),
    ];
}
/** 截界留证：三行里越界被截的量把原值写进 `reason`（不静默改数）。 */
function clampNoteOf(id, vad, value) {
    const raw = vad.clamped?.[id];
    return raw === undefined ? null : `越界截界：原值 ${String(raw)} ⇒ ${String(value)}（上游权重/维度超域）`;
}
/**
 * **本轮三量**（硬口径：本轮实算／缺项**抛错点名**／净值 ∈ `[−1,1]`）。
 * - 入参 `values` ＝本轮十维（第五对不进 P/N、也不进唤醒；缺维即抛，见 `composeVadOfRound`）；
 * - **权重**来源＝`inputs.vad.weights` ?? `CONSTRUCTED_PN_WEIGHTS`（组内等分，团队构造·可调；仓内**无**
 *   `vad.pn_weights` 数据件 ⇒ 缺实值依据，登记见 `undetermined.ts:99`）；
 * - **负载＋静息**来源＝`app/data/vad-loads.json` 经 `adapters/vad-loads.ts:readVadLoads()` 读入
 *   `inputs.vad.loads/resting`（本件无 IO，数值一律不从代码里取）。
 * 行形与 `deriveCurrentValues()` 的 VAD 三行一致 ⇒ `turn-assembly.ts` 可原样 `setDerived`（唤醒另有 `setArousal`）。
 */
export function derivedThreeOfRound(values, inputs = {}) {
    const given = inputs.vad?.weights;
    const weights = given ?? CONSTRUCTED_PN_WEIGHTS;
    const tag = given === null || given === undefined ? '；权重＝组内等分 1/|组|（团队构造·可调）' : '';
    const vad = composeVadOfRound(values, weights, inputs.vad?.loads ?? null, inputs.vad?.resting ?? null);
    const base = { group: 'VAD 派生量', index: null, source: SRC_VAD };
    const row = (id, formula, value) => ({ ...base, id, formula, status: 'computed', value, reason: clampNoteOf(id, vad, value), blocker: null });
    return {
        vad,
        rows: [
            row('emo_valence', `P − N（P=Σ正维×权重;N=Σ负维×权重）${tag}；值域 [−1,1]`, vad.valence),
            row('emo_ambivalence', `min(P, N)${tag}；值域 [0,1]`, vad.ambivalence),
            row('emo_arousal', 'clamp(静息基线 + Σ 负载ᵢ × (维度ᵢ − 静息ᵢ), 0, 1)', vad.arousal),
        ],
    };
}
/** 驱动集里「必须从上游读到」的键（`appr_importance`／落点 E 走调用方选项，不算缺）。 */
const OPTIONAL_DRIVER = new Set(['appr_importance', 'perception_landing_e']);
/** 表达六维：名／序取产品件的维度表；**基线真算**（`deriveExpressionBaseline`），驱动读数缺的维度**不按 0 顶**。
 *  `句长` 的驱动里有 `exp_self_disclosure`（本层自己的第 4 维）⇒ **两趟**：先算自我暴露，再把它当句长的驱动回填。 */
function expressionRows(upstream, inputs) {
    const plan = new Map(EXPRESSION_DRIVER_PLAN.map((entry) => [entry.dimension, entry]));
    const ex = inputs.expression ?? {};
    const thresholds = ex.addressThresholds;
    const missingOf = (pool, name) => {
        const row = EXPRESSION_DRIVE_SIGNS.find(([dimension]) => dimension === name);
        return row === undefined ? [] : row[1].map(([key]) => key).filter((key) => !OPTIONAL_DRIVER.has(key) && typeof pool[key] !== 'number');
    };
    const runBase = (pool) => deriveExpressionBaseline({
        weights: ex.weights ?? null, upstream: pool, apprImportance: ex.apprImportance, perceptionLandingE: ex.perceptionLandingE,
        addressThresholds: thresholds, emotionStrength: ex.emotionStrength ?? emotionStrengthOf(pool),
    });
    const pass1 = runBase(upstream);
    const pool = missingOf(upstream, '自我暴露').length === 0
        ? { ...upstream, exp_self_disclosure: pass1.profile.selfDisclosure } : { ...upstream };
    const baseline = pool.exp_self_disclosure === upstream.exp_self_disclosure ? pass1 : runBase(pool);
    const scalarOf = (name) => name === '动作密度' ? baseline.profile.actionDensity : name === '比喻温度' ? baseline.profile.metaphorTemperature
        : name === '自我暴露' ? baseline.profile.selfDisclosure : baseline.profile.initiative;
    return EXPRESSION_DIMENSIONS.map((dimension) => {
        const spec = plan.get(dimension.name);
        if (spec === undefined)
            throw new Error(`[derived-current] 表达维「${dimension.name}」无驱动计划（不代拟）`);
        const row = { group: '表达六维', index: null, id: dimension.name, formula: F_EXPRESSION, source: SRC_EXPR };
        const missing = missingOf(dimension.name === '句长' ? pool : upstream, dimension.name);
        if (missing.length > 0) {
            return { ...row, status: 'undetermined', value: null, reason: `驱动读数缺：${missing.join('／')} ⇒ 不按 0 顶（${blockerReason(spec.blocker)}）`, blocker: spec.blocker };
        }
        if (dimension.kind === 'selector') {
            // 选择器**没有数值**：行内 value 恒 null ⇒ 该行按「未取值」计入派生表统计，故 blocker 常量指向登记项（不随阈值是否给出而变）。
            const why = thresholds === undefined ? '阈值未给 ⇒ 三路判不了，沿用基线' : baseline.addressRoute.reason;
            return { ...row, status: 'computed', value: null, reason: `称呼＝${baseline.profile.addressForm}（${why}；选择器非数值）`, blocker: spec.blocker };
        }
        if (dimension.kind === 'interval') {
            const { min, max } = baseline.profile.sentenceLength;
            return { ...row, status: 'computed', value: min, reason: `区间＝[${String(min)}, ${String(max)}]（宽度未载 ⇒ 两端同值，团队构造·可调）`, blocker: null };
        }
        return { ...row, status: 'computed', value: scalarOf(dimension.name), reason: null, blocker: null };
    });
}
const ROW = (group, id, index, formula, reason, source) => ({ group, index, id, status: 'undetermined', value: null, formula, reason, source, blocker: null });
/** 三组当前值 ＋ 依恋安全 ＋ 挂起参数 ＋ VAD／表达派生量 —— 一张表（顺序固定：可比、可 diff）。
 *  VAD 三量**先算**：表达六维的上游里 `emo_valence`／`emo_ambivalence`／`emo_arousal` 就是它们（`刺激与接口.md` L859–868）。 */
export function deriveCurrentValues(slots, inputs = {}) {
    const byIndex = new Map(slots.map((slot) => [slot.index, slot]));
    const values = {};
    for (const slot of slots)
        if (typeof slot.value === 'number' && Number.isFinite(slot.value))
            values[slot.id] = slot.value;
    const vad = vadRows(values, inputs);
    const upstream = { ...values };
    for (const row of vad)
        if (row.status === 'computed' && typeof row.value === 'number')
            upstream[row.id] = row.value;
    return [
        ...AFFECTION_INDICES.map((index) => currentOf('感情基础值', byIndex.get(index), index)),
        ...EMOTION_INDICES.map((index) => currentOf('情绪静息值', byIndex.get(index), index)),
        securityOf(byIndex),
        ...expressionRows(upstream, inputs),
        ...PENDING_INDICES.map((index) => ROW('未定参数', byIndex.get(index)?.id ?? `#${String(index)}`, index, '—（参数本身待所有者定值）', byIndex.get(index)?.reason ?? '所有者待定（S4 status=owner-pending）', SRC_BASELINE)),
        ...vad,
    ];
}
/** 计数（报告用），由表数出，不另写数。 */
export function derivedDigest(rows) {
    const computed = rows.filter((row) => row.status === 'computed').length;
    return { computed, undetermined: rows.length - computed };
}
//# sourceMappingURL=derived-current.js.map