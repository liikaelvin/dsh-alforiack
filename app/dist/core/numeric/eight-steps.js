/**
 * core/numeric/eight-steps.ts —— **八步更新式**(附录 §1;一个时间步长)
 *
 * 出处:`team/spec-stage3-appendix.md` §1(源 `派生量与动力学` §九 L703–745)。
 * 八步的**输入 → 输出**、**执行侧([模型]/[代码])**与**必须满足什么**都逐条载明;
 * 原文明写「每一格都已经有归属,没有空格」。
 *
 * ## 本文件的落位方式(按可判定性分三档)
 * 1. **式子已载、本文件直接实现**:第 4 步(VAD → 净值/矛盾度/唤醒)、
 *    第 6 步的三项派生、第 7 步的合成钳制、
 *    **第 5 步**(连续 `s·k·g(d) − d·r` ＋ 离散 冲击封顶 —— 两式见 `派生量与动力学` **L723–725**,
 *    直接接线到 `./dynamics.js` 的 `affectionContinuousStep`／`capImpactMagnitude`／`capImpactSteps`;
 *    `β`／`k`／`r`／`θ`／`C` 的**取值**仍由调用方给,缺 ⇒ 该维 `undetermined`,**不填数**);
 * 2. **执行侧＝[模型]**:第 1 步(评价六维)、第 8 步(表达 → 注入 → 输出)
 *    —— **必须由模型实现**,未注入 ⇒ `undetermined`;
 * 3. **[代码] 但内部公式未逐式转述**:第 3 步,以及第 2 步的**其余三加项** —— 由调用方注入实现,未注入 ⇒ `undetermined`
 *    (**不自造公式**);第 2 步的**惯性通道**已逐式实现(`s·k·g(d_emo) − d·r`,见 `./inertia-layer.js`,L586–L597 全层通用)。
 */
import { fingerprintOf } from '../shared/fingerprint.js';
import { composeDimension } from './compose.js';
import { capImpactMagnitude, capImpactSteps, affectionContinuousStep } from './dynamics.js';
import { composeVad } from './vad.js';
import { layerContinuousBatch } from './inertia-layer.js';
import { layerContinuousStepDetail } from './inertia-layer.js';
import { asymmetryMultiplier, isFamilyByAmbiguity, stageFromAxes } from './structure.js';
import { advanceStagePair, fromStageReachedRecord } from './stage-reached.js';
import { resolved, undeterminedBecause } from './undetermined.js';
/** 八步规格(附录 §1 的表)。 */
export const EIGHT_STEPS = [
    {
        id: 1,
        side: '模型',
        headline: '输入 ＋ 当前状态 → 评价六维(受评价偏见影响,偏见输入是感情状态)',
        inputs: ['input', 'state', 'aff'],
        outputs: ['appr6'],
        requirement: '评价六维的产生**必须**经由模型;偏见**必须**是加性偏移',
    },
    {
        id: 2,
        side: '代码',
        headline: '评价六维 → 情绪八维(前四对);加上 记忆注入(经评价通路)/ 感知层调制 / 惯性残留',
        inputs: ['appr6', 'memoryInjection', 'perceptionModulation', 'previousDisplacement'],
        outputs: ['emo8'],
        requirement: '四个加项都要在场;惯性残留已由 ./inertia-layer.js 逐式实现(g(d)=1/(1+β·d) L610),其余三加项由调用方注入',
    },
    {
        id: 3,
        side: '代码',
        headline: '情绪八维 ＋ 感情状态 → 第五对(趋近/疏离)',
        inputs: ['emo8', 'aff'],
        outputs: ['emo_fifth_pair'],
        requirement: '第五对**必须**由前八维与感情共同产生(公式未逐式转述 ⇒ 由调用方注入)',
    },
    {
        id: 4,
        side: '代码',
        headline: '十维 → (P,N) → 净值/矛盾度/唤醒',
        inputs: ['emo8', 'vadWeights', 'arousalLoads', 'arousalResting'],
        outputs: ['valence', 'ambivalence', 'arousal'],
        requirement: '第五对**不参与**这一步(本步由 `composeVad` 实现)；唤醒只走 `arousalWithBaseline`(静息基线由 `arousalResting` 给)',
    },
    {
        id: 5,
        side: '代码',
        headline: '滑动窗口统计 → 感情六维:连续式 s·k·g(d) − d·r;离散式 冲击(θ 被焦虑调制、C 封顶)',
        inputs: ['window', 'g', 'beta', 'theta', 'capC'],
        outputs: ['aff6'],
        requirement: '两条通道都要有;g(d)/θ/C 的形状由调用方给(形状未逐式转述 ⇒ 注入)',
    },
    {
        id: 6,
        side: '代码',
        headline: '派生:依恋安全 (1−anx)(1−avo);关系阶段 = 当前分区 + 到达过;非对称性 = f(感情基础值)',
        inputs: ['anx', 'avo', 'stageAxes', 'stageBoundaries', 'baseline01', 'previousStage', 'stageReachedRecord'],
        outputs: ['attachSecurity', 'stage', 'asymmetry'],
        requirement: '三项都是派生,不得当成可自由填的独立参数',
    },
    {
        id: 7,
        side: '代码',
        headline: '合成:final = clamp(基线 + Σ 染色)',
        inputs: ['baseline', 'stains', 'clampBounds'],
        outputs: ['final'],
        requirement: '钳制必须在合成之后(**先合成维度、再派生**)',
    },
    {
        id: 8,
        side: '模型',
        headline: '表达六维 → 注入 → 输出',
        inputs: ['expression6', 'archive', 'state'],
        outputs: ['injection'],
        requirement: '注入**必须**是第 8 步的产物,不是另起一路',
    },
];
/** 逐维中间量（键即维名；缺项不补数，值域与算式见 `DimStepReading`）。 */
export function stepReadings(layer, perDimension) {
    const out = {};
    for (const [dimension, input] of Object.entries(perDimension)) {
        const detail = layerContinuousStepDetail(layer, input);
        const headroom = typeof input.headroom === 'number' && Number.isFinite(input.headroom) ? input.headroom : null;
        out[dimension] = detail.status === 'resolved'
            ? { rawPush: detail.value.rawPush, push: detail.value.push, g: detail.value.g, decay: detail.value.decay, delta: detail.value.delta, headroom }
            : { rawPush: null, push: null, g: null, decay: null, delta: null, headroom };
    }
    return out;
}
/** 默认的 [代码] 实现:**只在式子已载时**给实现,其余返回未定。 */
const DEFAULT_CODE_STEPS = {
    4: (state) => composeVad(state['emo8'] ?? {}, state['vadWeights'] ?? null, state['arousalLoads'] ?? null, state['arousalResting'] ?? null),
    /**
     * 第 5 步(**两通道**,`派生量与动力学` L723–725):
     * 连续 `s·k·g(d) − d·r` ⇒ 每维一次 `affectionContinuousStep`;
     * 离散 冲击 ⇒ `capImpactMagnitude`(C 封顶)＋`capImpactSteps`(档数封顶)。
     * ⚠️ 取值(`β`/`k`/`r`/`C` 与 `s`)一律**由调用方给**;缺 ⇒ `undetermined`(**不填数**)。
     */
    5: (state) => {
        const perDimension = state['affectionInputs'];
        if (perDimension === undefined) {
            return undeterminedBecause('第 5 步:六维的连续通道入参未提供(s/d/β/k/r 由调用方给;取值一律不填)');
        }
        const findings = [];
        const continuous = {};
        for (const [dimension, input] of Object.entries(perDimension)) {
            const step = affectionContinuousStep({ s: input.s, d: input.d, rate: input.rate, beta: input.beta, gain: input.gain });
            continuous[dimension] = step;
            if (step.status === 'undetermined')
                findings.push(`${dimension}:${step.reason}`);
        }
        const impactInput = state['impact'];
        let impact = null;
        if (impactInput !== undefined) {
            const magnitude = capImpactMagnitude(impactInput.intensity, impactInput.capC);
            if (magnitude.status === 'undetermined')
                findings.push(`冲击幅度:${magnitude.reason}`);
            const steps = capImpactSteps(impactInput.steps);
            if (steps.status === 'undetermined')
                findings.push(`冲击档数:${steps.reason}`);
            if (magnitude.status === 'resolved' && steps.status === 'resolved') {
                impact = { magnitude: magnitude.value, steps: steps.value };
            }
        }
        if (findings.length > 0)
            return undeterminedBecause(findings.join('; '));
        return { status: 'resolved', value: { continuous, impact, readings: stepReadings('affection', perDimension) } };
    },
    6: (state) => {
        const findings = [];
        const axes = state['stageAxes'];
        const boundaries = state['stageBoundaries'];
        let stageValue = null;
        if (axes === undefined || boundaries === undefined) {
            findings.push('关系阶段:轴取值或边界未提供');
        }
        else {
            const stage = stageFromAxes(axes, boundaries);
            if (stage.status === 'undetermined') {
                findings.push(`关系阶段:${stage.reason}`);
            }
            else {
                stageValue = stage.value;
            }
        }
        const baseline01 = state['baseline01'];
        let asymmetryValue = null;
        if (baseline01 === undefined) {
            findings.push('非对称性:归一化基线未提供');
        }
        else {
            const asymmetry = asymmetryMultiplier(baseline01);
            if (asymmetry.status === 'undetermined') {
                findings.push(`非对称性:${asymmetry.reason}`);
            }
            else {
                asymmetryValue = asymmetry.value;
            }
        }
        if (findings.length > 0) {
            return undeterminedBecause(findings.join('; '));
        }
        const previousStage = state['previousStage'] ?? 1;
        const anx = state['anx'] ?? 0;
        const avo = state['avo'] ?? 0;
        // 上一轮的阶段对：优先取**持久化落点**那条记录（L282–L283）；没有记录才退回入参的两数。
        const sealed = state['stageReachedRecord'];
        let previousPair;
        if (sealed === undefined) {
            const reached = state['previousReached'] ?? previousStage;
            previousPair = { current: previousStage, reached: reached };
        }
        else {
            try {
                previousPair = fromStageReachedRecord(sealed);
            }
            catch (error) {
                return undeterminedBecause(`关系阶段:持久化记录不可用（${String(error?.message ?? error)}）`);
            }
        }
        // 两份量**并存**：current 每轮重算（可退回），reached 走棘轮只增不减（L366–L369）。
        const pair = advanceStagePair(previousPair, stageValue === null ? previousPair.current : stageValue);
        return {
            status: 'resolved',
            value: {
                attachSecurity: (1 - anx) * (1 - avo),
                stage: pair,
                asymmetry: asymmetryValue,
                familyByAmbiguity: isFamilyByAmbiguity(state['anxietyResponseToAmbiguity'] ?? 1),
            },
        };
    },
    7: (state) => composeDimension({
        baseline: state['baseline'] ?? 0,
        stains: state['stains'] ?? [],
        bounds: state['clampBounds'] ?? null,
    }),
    /**
     * 第 2 步(**情绪层**)的**惯性通道**:每维一次 `layerContinuousStep('emotion', …)`
     * ⇒ `推动 = s·k·g(d_emo)`(`派生量与动力学` **L586–L594**:`g(d)` 全层通用,情绪层也用;
     * 分层的是 β：此处取 `β_emo`)。其余三个加项(评价映射／记忆注入／感知调制)仍**由调用方注入**,
     * 本步只交出连续通道。⚠️ `s`/`d`/`β_emo`/`k`/`r` 一律由调用方给,缺 ⇒ `undetermined`(**不填数**);
     * 十维里**任一维**缺 ⇒ **整步 `undetermined`**(与第 5 步同语义,不按已算的维充当整步已算)。
     */
    2: (state) => {
        const perDimension = state['emotionInputs'];
        if (perDimension === undefined) {
            return undeterminedBecause('第 2 步:十维的连续通道入参未提供(s/d/β_emo/k/r 由调用方给;取值一律不填)');
        }
        const batch = layerContinuousBatch('emotion', perDimension);
        // 中间量随返回值交出（E2）：`continuous` 仍是 `layerContinuousStep` 的原样产出，算式没改。
        if (batch.status !== 'resolved')
            return batch;
        return resolved({ ...batch.value, readings: stepReadings('emotion', perDimension) });
    },
};
/**
 * 跑一个时间步的八步。
 * ★ **纯确定性**:按 1→8 顺序执行;每步产出做指纹(便于「同输入重跑逐位相同」)。
 * ★ **[模型] 步未注入 ⇒ `undetermined`**(阶段 6 才接线真模型)。
 */
export async function runEightSteps(state, injected) {
    const values = { ...state };
    const trace = [];
    for (const step of EIGHT_STEPS) {
        const implementation = injected?.[step.id] ?? DEFAULT_CODE_STEPS[step.id];
        let outcome;
        if (implementation === undefined) {
            outcome = undeterminedBecause(step.side === '模型'
                ? `第 ${step.id} 步执行侧＝[模型];本阶段未接线模型 ⇒ 未定`
                : `第 ${step.id} 步的公式未逐式转述 ⇒ 需由调用方注入实现(不自造公式)`);
        }
        else {
            outcome = await implementation(values);
        }
        const digest = fingerprintOf({ step: step.id, status: outcome.status, value: outcome.status === 'resolved' ? outcome.value : outcome.reason });
        trace.push({ id: step.id, side: step.side, status: outcome.status, digest });
        if (outcome.status === 'resolved') {
            values[`step${step.id}`] = outcome.value;
            for (const output of step.outputs) {
                values[output] = outcome.value;
            }
        }
    }
    return { order: EIGHT_STEPS.map((step) => step.id), trace, values };
}
export const USAGE_KINDS = [
    { kind: '内部计算', quote: '`exp_metaphor_warmth` 读 `emo_valence`;`exp_gesture_density` 读 `emo_ambivalence`', source: '派生量与动力学 L57' },
    { kind: '验证', quote: '四象限分类、阶段判定——可离线验收的结论', source: '派生量与动力学 L58' },
];
/** **不是**用途的两项（L60 已删／L62 明写不在其中）。 */
export const RETIRED_USAGES = [
    { kind: '显示', quote: '✅ **本轮删除** —— `//状态` 类指令已废(管理员只能扫墓)', source: '派生量与动力学 L60' },
    { kind: '注入', quote: '**注入不在其中。**', source: '派生量与动力学 L62' },
];
export const DERIVED_USAGE = [
    { id: 'stage', usage: '验证', note: '阶段判定——可离线验收的结论', source: '派生量与动力学 L58' },
    { id: 'attachSecurity', usage: null, note: '未取值：资产 L56–L62 未点名本量的用途', source: '派生量与动力学 L56–L62' },
    { id: 'asymmetry', usage: null, note: '未取值：资产 L56–L62 未点名本量的用途', source: '派生量与动力学 L56–L62' },
    { id: 'familyByAmbiguity', usage: null, note: '未取值：资产 L56–L62 未点名本量的用途', source: '派生量与动力学 L56–L62' },
];
/** 一个用途值不合法 ⇒ 报错文本（合法 ⇒ `null`；`显示`／`注入`／三选之外各自具名）。 */
export function usageViolation(id, usage) {
    if (USAGE_KINDS.some((row) => row.kind === usage))
        return null;
    const retired = RETIRED_USAGES.find((row) => row.kind === usage);
    if (retired !== undefined)
        return `${id}：用途「${usage}」不合法（${retired.quote}；${retired.source}）`;
    return `${id}：用途「${usage}」不在三选之内（合法＝内部计算／验证；显示已删；注入不在其中）`;
}
/** 逐条校验用途登记：**每项要么有合法用途、要么显式标 `未取值`**；否则 `throw`。 */
export function assertUsageGrading(specs) {
    const findings = [];
    for (const spec of specs) {
        if (spec.usage === null) {
            if (!spec.note.startsWith('未取值'))
                findings.push(`${spec.id}：无用途却未标「未取值」（不得静默留空）`);
            continue;
        }
        const bad = usageViolation(spec.id, spec.usage);
        if (bad !== null)
            findings.push(bad);
    }
    if (findings.length === 0)
        return;
    throw new Error(`用途分级不合法 ${String(findings.length)} 处：\n${findings.join('\n')}`);
}
//# sourceMappingURL=eight-steps.js.map