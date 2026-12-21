/**
 * core/numeric/affection-impact.ts —— 管道 7 **感情**：冲击检测 → 感情六维一步 → 上限 → 巩固
 *
 * 出处：`感情更新机制.md` §3.2（L288–311「某维 ≥ `θ`」；触发后 ①生成一条长期记忆 ②一次性较大冲击；
 * 「单次冲击最多改变 3 档」）／§9.3（L560–575「偏移量＋回归量」）／§四 拉动对应表（L321–334，**只有方向**）；
 * `参数清单.md` #34（θ＝0.9）／#35（C＝3 档）／#36（θ_min 必须存在）／**#39「各维冲击的幅度表」⚠️未载**；`变量定义.md` L37。
 * ## 纪律
 * - **不含数字字面量**：θ／C／回归速率／β／k 由调用方给（在册值见 `approved-values-stage3.json`），档数上限沿用 `./dynamics.js` 的 `IMPACT_MAX_STEPS`。
 * - **两处未载不补**：①阈值状态调制形状（#37／#38）⇒ 未注入则不调制、用 base；②窗口→六维的推动量 `s`（§四 只有方向、无权重）⇒ 未给则只走回归力。
 * - **冲击位移落法（p7b）**：`#39 各维幅度表`与「1 档＝多少维单位」（档宽）**仍未载** ⇒ **不换算档数**，
 *   位移直接取**已批归一化幅度** `min(强度, C)`（`impact.cap_c`＝1.0 归一化上限、单位注「单次冲击最多 3 档」），
 *   方向取 §四 表；感情维取值同为归一化 0–1（区间来自 S4 初值表）⇒ **不引入任何新常数**。
 *   调用方**给了** `impactSteps`＋`stepWidth` 时走旧路（档数封顶 3 档 × 档宽）。
 */
import { affectionContinuousStep, capImpactMagnitude, capImpactSteps, isImpact, thresholdUnderAnxiety } from './dynamics.js';
import { composeDimension } from './compose.js';
import { resolved, undeterminedBecause, undeterminedWithReason } from './undetermined.js';
/** 感情六维（`id-authority.ts`）。 */
export const AFFECTION_DIMENSIONS = ['aff_intimacy', 'aff_commitment', 'aff_trust', 'aff_longing', 'aff_attach_anx', 'aff_attach_avo'];
/** §四 拉动对应表：情绪维 → 感情维的**方向**（幅度＝#39 未载；空表＝该维不由单维情绪驱动）。 */
export const AFFECTION_DRIVERS = {
    aff_intimacy: { emo_joy: 1, emo_approach: 1, emo_acceptance: 1, emo_sadness: -1, emo_distance: -1 },
    aff_commitment: {}, // §四：唯一上升条件＝「冲突后被修复」（win_peak＋win_recovery 的序列形状），非单维
    aff_trust: { emo_joy: 1, emo_acceptance: 1, emo_approach: 1, emo_anger: -1, emo_fear: -1 },
    // 〔H179 v4〕「期待」维已摘除 ⇒ 本行只剩趋近一项（原「期待」项随所有者定稿移除；
    // 是否补一项替代**不代定值**，登记为下游待定，见 `team/spec-emotion-v4.md` §6）。
    aff_longing: { emo_approach: 1 },
    aff_attach_anx: { emo_fear: 1, emo_distance: 1, emo_acceptance: -1, emo_approach: -1 },
    aff_attach_avo: { emo_anger: 1, emo_distance: 1, emo_approach: -1 },
};
/** 冲击检测：强度＝十维最大值（「某维 ≥ θ」）⇒ 判 θ（未注入调制则不调制）⇒ 幅度封顶 ⇒ 档数封顶。 */
export function detectImpact(input) {
    const dims = Object.keys(input.emotion).sort();
    if (dims.length === 0)
        return undeterminedBecause('冲击检测：情绪十维为空（不按 0 顶）');
    let dimension = dims[0];
    let intensity = input.emotion[dimension];
    for (const dim of dims) {
        const value = input.emotion[dim];
        if (value > intensity) {
            dimension = dim;
            intensity = value;
        }
    }
    const unmodulated = input.shift === null || input.shift === undefined;
    const theta = unmodulated ? resolved(input.theta.base) // 调制形状未载 ⇒ 不调制（用载明 base，不自造形状）
        : thresholdUnderAnxiety(input.theta.base, input.theta.min, input.anxiety, input.shift, input.rise);
    if (theta.status === 'undetermined')
        return undeterminedWithReason(theta.reason);
    const magnitude = capImpactMagnitude(intensity, input.capC);
    const steps = capImpactSteps(input.steps ?? 0);
    if (magnitude.status === 'undetermined')
        return undeterminedWithReason(magnitude.reason);
    if (steps.status === 'undetermined')
        return undeterminedWithReason(steps.reason); // 上限②
    const gaps = [];
    if (unmodulated)
        gaps.push('阈值状态调制（焦虑↓／回避↑）的形状与系数未载（参数清单 #37／#38）⇒ 本步不调制，用 base');
    if (input.steps === null || input.steps === undefined)
        gaps.push('各维冲击的幅度表未载（参数清单 #39）⇒ 冲击只判不落（档数记 0）');
    /* 〔所有者 2026-12-05〕**冲击判据只有一条**（`shock.ts`）；本件的 θ 只是「没拿到统一状态」时的旧回退。 */
    const unified = input.shock ?? null;
    const triggered = unified === null ? isImpact(intensity, theta.value) : unified.shock;
    if (unified === null)
        gaps.push('未拿到全系统统一的冲击状态（`shock.ts` 的结论）⇒ 本件回退到旧的「情绪某维 ≥ θ」判据');
    else if (unified.shock !== isImpact(intensity, theta.value))
        gaps.push(`统一冲击状态（${unified.basis}）与 θ 判据不一致 ⇒ 以统一状态为准`);
    return resolved({ triggered, dimension, intensity, theta: theta.value, magnitude: magnitude.value, steps: steps.value, gaps });
}
/**
 * 六维一步：逐维 `回归量（有推动则连续式 s·k·g(d)−d·r）＋ 冲击位移`，再 `clamp(基线＋Σ染色)`。
 * 冲击触发 ⇒ `consolidation.required`（§3.2 第 1 件事：生成一条长期记忆）。⚠️ `impactStrength` 沿用情绪维量纲（0–1）；
 * 记忆的「情感强度」是 0–10（`记忆系统` L210），换算未载 ⇒ 本件不换算（写入口在记忆段）。
 */
export function affectionStep(input) {
    const after = {};
    const changed = [];
    const gaps = [...(input.impact?.gaps ?? [])];
    const deltas = {};
    const landed = {};
    let magnitudeLanded = false;
    const impact = input.impact ?? null;
    const fired = impact !== null && impact.triggered;
    const skipped = [...(input.skipped ?? [])];
    // 〔R60〕驱动维：值直接落（不走回归量／漂移腿／冲击位移），缺值的那些由上游放进 `skipped`。
    const drivenIds = [...(input.drivenIds ?? [])];
    const driverValues = input.driverValues ?? null;
    if (driverValues !== null) {
        for (const id of Object.keys(driverValues)) {
            if (!drivenIds.includes(id))
                return undeterminedBecause(`驱动值出现在未登记的维上：「${id}」不在 drivenIds（不静默忽略一个没登记的驱动值）`);
        }
    }
    const drivenApplied = [];
    let drivenWhy = null;
    if (drivenIds.length === 0)
        drivenWhy = '本轮没有驱动维（数据件里没有带 driver 的行）⇒ 驱动值那一格不发生';
    // 〔R54·G12〕**漂移腿（偏移量）**：`(窗口统计值 − 当前感情值) × 漂移系数`（`感情更新机制.md` §9.3）。
    // 与下面的回归量**各落各的**：回归量系数＝#30（0.02），本条系数＝#29（0.03）——两个数不合并、不互相替代。
    const driftCoefficient = typeof input.driftCoefficient === 'number' && Number.isFinite(input.driftCoefficient) ? input.driftCoefficient : null;
    const windowStat = input.windowStat ?? null;
    const driftOffsets = {};
    let driftWhy = null;
    if (driftCoefficient === null)
        driftWhy = '漂移系数未由调用方给出（`aff.drift_coefficient`）⇒ 偏移量腿不发生';
    else if (windowStat === null)
        driftWhy = '窗口统计值未给（§9.3 偏移量腿的输入；窗口四根判定线在数据层未载）⇒ 偏移量腿不发生（不拿当前值／基线顶）';
    // 〔R71·#39／R83〕**行为推动腿**：逐维幅度由调用方从 `affection-impulse.json` 的那张表换算好交进来
    // （表按七行为建行，行为直接查表；R83 删掉了「七行为→四类事件」的折类层）。
    // 缺 ⇒ 整条腿不发生（**不按 0 顶**）；给了但某维没值 ⇒ 那一维不发生（`why` 里点名）。
    const impulse = input.impulse ?? null;
    const impulseLanded = {};
    let impulseWhy = null;
    if (impulse === null)
        impulseWhy = '感情推动幅度表未载（参数清单 #39；`app/data/affection-impulse.json` 没给）⇒ 行为推动腿不启用（不拿 0 顶）';
    // 〔R87〕**期待结账腿**：兑现／失约给的那一笔（现只有 `aff_trust`）。缺 ⇒ 这条腿不发生（不按 0 顶）。
    const expectation = input.expectation ?? null;
    const expectationLanded = {};
    let expectationWhy = null;
    if (expectation === null)
        expectationWhy = '这一轮没有期待结账（`expectation-wire` 没给位移量：无新定论，或只悬着）⇒ 期待结账腿不发生（信任不动，不拿 0 顶）';
    // 〔R110〕**沉淀层的目标偏移**：逐维把回归腿的目标挪一挪（`base → base + settle_d`），**不改 base 本身**。
    // 缺省 ⇒ 目标仍是 base（`base + 0 === base`，与改前逐位相同）；落在六维以外／非有限数 ⇒ 抛（不静默忽略）。
    const settleValues = {};
    const settleTargets = {};
    let settleWhy = null;
    if (input.settle === null || input.settle === undefined) {
        settleWhy = '沉淀层没给这一轮的 settle（窗口占用没算／没接线）⇒ 回归目标仍用 base（不拿别的数顶）';
    }
    else {
        for (const [dim, value] of Object.entries(input.settle)) {
            if (!AFFECTION_DIMENSIONS.includes(dim))
                return undeterminedBecause(`settle 落在感情六维以外的键上：「${dim}」（不静默忽略）`);
            if (typeof value !== 'number' || !Number.isFinite(value))
                return undeterminedBecause(`settle「${dim}」不是有限数：${String(value)}（不按 0 顶）`);
            settleValues[dim] = value;
        }
    }
    for (const id of AFFECTION_DIMENSIONS) {
        // 暂缺维（〔R05〕）：不进式子、不出值、不登记 `changed`——「不编值」的结构性落法（不是按 0／按旧值顶）。
        if (skipped.includes(id))
            continue;
        // 〔R60〕驱动维：值＝驱动源读数原样（不走式子、不走漂移腿），区间仍校验（越界＝坏值，报 undetermined 不 clamp）。
        if (drivenIds.includes(id)) {
            const value = driverValues?.[id];
            const bounds = input.bounds[id];
            if (bounds === undefined)
                return undeterminedBecause(`驱动维「${id}」缺区间 low/high（不代拟）`);
            if (typeof value !== 'number' || !Number.isFinite(value)) {
                return undeterminedBecause(`驱动维「${id}」缺驱动值（上游应把它记进 skipped；本件不按 0 顶、不拿当前值顶）`);
            }
            if (value < bounds[0] || value > bounds[1]) {
                return undeterminedBecause(`驱动维「${id}」的驱动值 ${String(value)} 越出区间 [${String(bounds[0])}, ${String(bounds[1])}]（不 clamp）`);
            }
            const before = typeof input.current[id] === 'number' && Number.isFinite(input.current[id]) ? input.current[id] : null;
            after[id] = value;
            if (before !== null && before !== value)
                changed.push({ id, before, after: value, delta: value - before });
            drivenApplied.push({ id, value, before });
            continue;
        }
        const current = input.current[id];
        const base = input.base[id];
        const bounds = input.bounds[id];
        const push = input.push?.[id];
        if (current === undefined || base === undefined)
            return undeterminedBecause(`感情维「${id}」缺当前值或基础值（不代拟）`);
        if (bounds === undefined)
            return undeterminedBecause(`感情维「${id}」缺区间 low/high（不代拟）`);
        // 〔R110〕沉淀层：回归腿的目标由 `base` 改为 `base ＋ settle_d`（沉淀＝「她此刻会被拉回的位置」，不是一次性推动）。
        // settle 该维没值 ⇒ 目标仍是 base，算式与改前逐位相同；**base 一格不动**（R62 的闸照旧）。
        const settleValue = settleValues[id];
        const target = base + (settleValue ?? 0);
        if (settleValue !== undefined)
            settleTargets[id] = target;
        const displacement = current - target;
        const step = push === undefined
            ? resolved(-displacement * input.regressionRate) // §9.3 回归量＝(基础值−当前值)×回归系数
            : affectionContinuousStep({ s: push, d: displacement, rate: input.regressionRate, beta: input.beta, gain: input.gain });
        if (step.status === 'undetermined')
            return undeterminedWithReason(step.reason);
        const stains = [step.value];
        // 〔R54·G12〕偏移量腿：逐维 `(窗口统计值 − 当前值) × 漂移系数`（系数取自已批数据件，不在本件写数）。
        if (driftCoefficient !== null && windowStat !== null) {
            const stat = windowStat[id];
            if (typeof stat === 'number' && Number.isFinite(stat)) {
                const offset = (stat - current) * driftCoefficient;
                driftOffsets[id] = offset;
                stains.push(offset);
            }
            else {
                gaps.push(`感情维「${id}」缺窗口统计值 ⇒ 该维偏移量不发生（回归量照旧）`);
            }
        }
        // 〔R71·#39／R83〕行为推动腿：本维若在幅度表里有值 ⇒ 作为**又一条染色**加进同一份 `composeDimension`。
        if (impulse !== null) {
            const magnitude = impulse[id];
            if (typeof magnitude === 'number' && Number.isFinite(magnitude)) {
                impulseLanded[id] = magnitude;
                stains.push(magnitude);
            }
            else if (impulseWhy === null) {
                gaps.push(`感情维「${id}」在幅度表里没有依据（那一格是 null）⇒ 行为推动腿对该维不落值`);
            }
        }
        // 〔R87〕期待结账腿：同位置再染一笔（兑现微升／失约按分量降；只写在该维上，基线不动）。
        if (expectation !== null) {
            const delta = expectation[id];
            if (typeof delta === 'number' && Number.isFinite(delta)) {
                expectationLanded[id] = delta;
                stains.push(delta);
            }
        }
        if (fired) {
            const direction = AFFECTION_DRIVERS[id]?.[impact.dimension];
            const requested = input.impactSteps?.[id];
            if (direction !== undefined && requested !== undefined && typeof input.stepWidth === 'number') {
                const capped = capImpactSteps(requested); // 上限②：单次冲击最多 IMPACT_MAX_STEPS 档
                if (capped.status === 'undetermined')
                    return undeterminedWithReason(capped.reason);
                landed[id] = capped.value;
                deltas[id] = direction * capped.value * input.stepWidth;
                stains.push(deltas[id]);
            }
            else if (direction !== undefined) {
                // 档数／档宽未给 ⇒ 位移＝§四 方向 × **已批归一化幅度** `min(强度, C)`（不再「只判不落」；不换算档数）。
                const delta = direction * impact.magnitude;
                deltas[id] = delta;
                stains.push(delta);
                magnitudeLanded = true;
            }
        }
        const composed = composeDimension({ baseline: current, stains, bounds });
        if (composed.status === 'undetermined')
            return undeterminedWithReason(composed.reason);
        after[id] = composed.value;
        if (composed.value !== current)
            changed.push({ id, before: current, after: composed.value, delta: composed.value - current });
    }
    if (driftWhy !== null)
        gaps.push(`漂移腿（偏移量）未落：${driftWhy}`);
    if (impulseWhy !== null)
        gaps.push(`行为推动腿未落：${impulseWhy}`);
    if (impulse !== null && impulseWhy === null && Object.keys(impulseLanded).length === 0) {
        impulseWhy = '幅度表给了，但这一行（本轮那个行为）对六维都没有依据（表里全是 null）⇒ 行为推动腿不发生（不按 0 顶）';
        gaps.push(impulseWhy);
    }
    if (magnitudeLanded)
        gaps.push('各维冲击幅度表与档宽未载（参数清单 #39）⇒ 位移按已批归一化幅度 min(强度,C) 直接落维（档数不换算）');
    if (drivenIds.length > 0 && drivenApplied.length === 0 && drivenWhy === null) {
        drivenWhy = '这一轮的驱动维值全部缺失（上游记进 skipped：窗口里没有已定论样本）⇒ 驱动值那一格不发生';
    }
    return resolved({ after, changed, impact: fired ? { steps: landed, deltas } : null,
        consolidation: { required: fired, impactStrength: fired ? impact.intensity : null },
        drift: { applied: Object.keys(driftOffsets).length > 0, coefficient: driftCoefficient, offsets: driftOffsets, why: driftWhy },
        impulse: { applied: Object.keys(impulseLanded).length > 0, magnitudes: impulseLanded, why: impulseWhy },
        expectation: { applied: Object.keys(expectationLanded).length > 0, deltas: expectationLanded, why: expectationWhy },
        settle: { applied: Object.keys(settleTargets).length > 0, values: settleValues, targets: settleTargets, why: settleWhy },
        gaps, skipped, driven: { applied: drivenApplied, why: drivenWhy } });
}
//# sourceMappingURL=affection-impact.js.map