/**
 * core/numeric/mem-approved.ts —— **记忆数值层已批默认的数据适配**（PO-17／18／19／20，所有者 2026-10-16 批）
 *
 * 数据源＝`app/data/approved-values-memory.json`（本批的**唯一集中处**）；读取在适配层，
 * 本文件**只做解析与取数**（核心层不碰 IO），**不写任何数值**、**不给默认值**。
 *
 * 出处（所有者批，照抄）：
 * - `team/pending-owners.md` §F 行尾「已闭（2026-10-16 所有者批）」（PO-17／18／19／20 四条）；
 * - 派单逐条：PO-17 Cap 只降不升（追认）｜PO-18 巩固默认＝最低保留 20%／约 3 天后明显下降／曲线缓
 *   （写明参数映射）｜PO-19 封顶只夹下降量｜PO-20 上游冲突取「三者取最小」；`τ`／`s`／`A_min`／`span`
 *   **团队区间**。
 *
 * ★ 缺项 ⇒ `undetermined`（**不给默认值**）——本文件与 `approved-config.ts` 同一纪律。
 */
import { undeterminedBecause } from './undetermined.js';
/** 团队区间的判定（`low`／`high` 含端点；区间外 ⇒ 报错文案由调用方给）。 */
export function inTeamRange(value, range) {
    return Number.isFinite(value) && value >= range.low && value <= range.high;
}
function isFiniteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value);
}
/** 取一条登记的 `{low, high}`；缺任一或非有限数 ⇒ `null`（由调用方**指名**记缺）。 */
function rangeOf(entry) {
    const low = entry?.range?.low;
    const high = entry?.range?.high;
    if (!isFiniteNumber(low) || !isFiniteNumber(high))
        return null;
    return { low, high };
}
/** 取 `range` ＋ `point` ＋ `pointBasis`（三样缺一 ⇒ `null`）。 */
function rangedNumber(entry) {
    const range = rangeOf(entry);
    if (range === null || entry === undefined)
        return null;
    const point = entry.point;
    const basis = entry.pointBasis;
    if (!isFiniteNumber(point) || typeof basis !== 'string' || basis.length === 0)
        return null;
    return { range, point, pointBasis: basis };
}
/** 取 `point` 为对象的三参（`mem.forgetting_curve`）。 */
function curveOf(entry) {
    const point = entry?.point;
    if (typeof point !== 'object' || point === null)
        return null;
    const record = point;
    const fMax = record['fMax'];
    const tStarSeconds = record['tStarSeconds'];
    const alpha = record['alpha'];
    if (!isFiniteNumber(fMax) || !isFiniteNumber(tStarSeconds) || !isFiniteNumber(alpha))
        return null;
    const mapping = entry.mapping;
    const basis = typeof mapping?.['曲线缓'] === 'string' ? String(mapping['曲线缓']) : '';
    return { fMax, tStarSeconds, alpha, basis };
}
/**
 * 把记忆数值层已批默认聚合成配置。
 * ⚠️ **任一项缺失即 `undetermined`**（逐个指名，**不给默认值**）。
 * ★ 全部取到后才返回 ⇒ 返回里**没有任何 `?? 0` 兜底**（缺项时早退，不拿 0 顶）。
 */ export function buildApprovedMemoryConfig(file) {
    const byId = new Map();
    for (const value of file.values)
        byId.set(value.id, value);
    const missing = [];
    const curve = curveOf(byId.get('mem.forgetting_curve'));
    const eta = rangedNumber(byId.get('mem.consolidation_retrieval_eta'));
    const aMin = rangedNumber(byId.get('mem.initial_activation.A_min'));
    const span = rangedNumber(byId.get('mem.initial_activation.span'));
    const tau = rangedNumber(byId.get('mem.retrieval_threshold_tau'));
    const noiseS = rangedNumber(byId.get('mem.retrieval_noise_s'));
    const capMonotonicity = byId.get('mem.cap.monotonicity');
    const capScope = byId.get('mem.custom-forgetting.cap-scope');
    const encoding = byId.get('mem.encoding_weight');
    if (curve === null)
        missing.push('mem.forgetting_curve(point.fMax/tStarSeconds/alpha)');
    if (eta === null)
        missing.push('mem.consolidation_retrieval_eta(range/point/pointBasis)');
    if (aMin === null)
        missing.push('mem.initial_activation.A_min(range/point/pointBasis)');
    if (span === null)
        missing.push('mem.initial_activation.span(range/point/pointBasis)');
    if (tau === null)
        missing.push('mem.retrieval_threshold_tau(range/point/pointBasis)');
    if (noiseS === null)
        missing.push('mem.retrieval_noise_s(range/point/pointBasis)');
    if (capMonotonicity === undefined)
        missing.push('mem.cap.monotonicity');
    if (capScope === undefined)
        missing.push('mem.custom-forgetting.cap-scope');
    if (encoding === undefined)
        missing.push('mem.encoding_weight');
    if (missing.length > 0 || curve === null || eta === null || aMin === null
        || span === null || tau === null || noiseS === null) {
        return undeterminedBecause(`记忆数值层已批默认缺项:${missing.join(', ')}`);
    }
    return {
        status: 'resolved',
        value: {
            capMonotonicity: '只降不升',
            curve,
            eta,
            capScope: '只夹下降量',
            encodingWeight: '三者取最小',
            aMin,
            span,
            tau,
            noiseS,
        },
    };
}
export function compileMemoryNumerics(config) {
    const rows = [
        { id: 'mem.retrieval_threshold_tau', ranged: config.tau },
        { id: 'mem.retrieval_noise_s', ranged: config.noiseS },
        { id: 'mem.initial_activation.A_min', ranged: config.aMin },
        { id: 'mem.initial_activation.span', ranged: config.span },
    ];
    const bad = rows.filter((row) => !inTeamRange(row.ranged.point, row.ranged.range));
    if (bad.length > 0) {
        return undeterminedBecause(`批准值越出团队区间：${bad
            .map((row) => `${row.id} point=${String(row.ranged.point)} ∉ [${String(row.ranged.range.low)}, ${String(row.ranged.range.high)}]`)
            .join('；')}`);
    }
    const ids = rows.map((row) => ({ id: row.id, value: row.ranged.point, range: row.ranged.range }));
    return {
        status: 'resolved',
        value: { tau: config.tau.point, noiseS: config.noiseS.point, aMin: config.aMin.point, span: config.span.point, source: 'app/data/approved-values-memory.json', ids },
    };
}
//# sourceMappingURL=mem-approved.js.map