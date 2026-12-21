import { matrixLegOf } from './matrix-fn.js';
/** 七行为（与 `act-judge.ts`／`act-modulate.ts` 同序同名）。 */
export const FEEL_ACTS = ['露', '给', '要', '挡', '攻', '退', '平'];
/** 八推动维（键名与 `act-weights.json` 行键、`ACT_DIMS` 逐字相同）。 */
/**
 * 读法的推动维（**七维，不含 `d_acceptance`**）。
 * 所有者裁定（2026-11-14）：「接纳不是句子能推动的。」⇒ H192 的口径在本层同样成立：
 * 接纳是关系向度，由 `emotion10.ts:acceptanceOf(感情＋情绪)` 派生，任何读法都不得给它推动量。
 * 「心软」在这一层通过 厌↓／舒缓↑／喜↑ 体现，不通过接纳↑。
 */
export const FEEL_DIMS = ['d_joy', 'd_sadness', 'd_disgust', 'd_fear', 'd_anger', 'd_relief', 'surprise'];
/** 正面量（四个；顺序即读数顺序）。 */
export const FEEL_POSITIVE = ['emo_acceptance', 'aff_trust', 'emo_approach', 'aff_intimacy'];
/** 负面量（四个；顺序即读数顺序）。 */
export const FEEL_NEGATIVE = ['emo_disgust', 'emo_distance', 'emo_fear', 'aff_attach_anx'];
/** 中性标记带（**只影响读数标记**，不影响推动量）。 */
export const NEUTRAL_BAND = 0.1;
/** 分母防零（只防 `pos + neg = 0` 的 0/0，不参与量级）。 */
export const FEEL_EPSILON = 1e-9;
/** 〔H265〕命中「有言外之意」时用的读法键（与七行为的键并列，不占用它们）。 */
export const IMPLICATURE_READING_KEY = '_implicature';
/** 缺哪些键（不抛；给调用方点名用）。 */
export function missingStateOf(state) {
    if (state === undefined)
        return ['levels（情绪十维）', 'affection（感情六维）'];
    const gaps = [];
    const check = (source, where, dims) => {
        if (source === undefined) {
            gaps.push(`${where}（整份未给：${dims.join('／')}）`);
            return;
        }
        for (const dim of dims) {
            const value = source[dim];
            if (typeof value !== 'number' || !Number.isFinite(value))
                gaps.push(`${where}.${dim}`);
        }
    };
    check(state.levels, 'levels', [...FEEL_POSITIVE.filter((d) => d.startsWith('emo_')), ...FEEL_NEGATIVE.filter((d) => d.startsWith('emo_'))]);
    check(state.affection, 'affection', [...FEEL_POSITIVE.filter((d) => d.startsWith('aff_')), ...FEEL_NEGATIVE.filter((d) => d.startsWith('aff_'))]);
    return gaps;
}
/** 量取自哪一半状态（`emo_*` ⇒ 情绪；`aff_*` ⇒ 感情）。 */
function sourceOf(dim, state) {
    const fromEmotion = dim.startsWith('emo_');
    const source = fromEmotion ? state.levels : state.affection;
    const where = fromEmotion ? '情绪十维 levels' : '感情六维 affection';
    if (source === undefined)
        throw new Error(`act-feel：极性算不出——${where} 整份未给（读到 ${String(source)}）`);
    const raw = source[dim];
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
        throw new Error(`act-feel：极性算不出——${where} 缺键或值非有限数「${dim}」=${JSON.stringify(raw) ?? 'undefined'}（不按 0 顶、不默认中性）`);
    }
    return { raw, where };
}
/**
 * 归一化到 [0,1]：区间读 `parameters.json`（与 `act-modulate.ts:axisPosition` 同一把尺）。
 * 区间缺／未标定／非法 ⇒ 抛错点名（不猜一个区间把数算出来）。
 */
function normalizedOf(dim, raw, ranges) {
    const range = ranges.get(dim);
    if (range === undefined)
        throw new Error(`act-feel：参数表未登记「${dim}」（无区间，无法归一化到 [0,1]）`);
    if (range === null)
        throw new Error(`act-feel：参数「${dim}」的区间未标定（parameters.json:range=null）⇒ 无法归一化到 [0,1]`);
    const [lo, hi] = range;
    if (!(hi > lo))
        throw new Error(`act-feel：参数「${dim}」区间非法 [${String(lo)}, ${String(hi)}]`);
    const t = (raw - lo) / (hi - lo);
    return Math.min(1, Math.max(0, t));
}
/**
 * **极性**：`p = clamp((pos − neg)/(pos + neg + ε), −1, +1)`，`pos`／`neg`＝两组量归一化后的均值。
 *
 * @param state 状态（情绪十维 ＋ 感情六维）；缺项 ⇒ 抛错点名（不按 0 顶、不默认中性）
 * @param ranges 参数区间（`ActData.ranges`）
 */
export function polarityOf(state, ranges) {
    const gaps = missingStateOf(state);
    if (gaps.length > 0)
        throw new Error(`act-feel：极性算不出——状态缺项：${gaps.join('；')}（不按 0 顶、不默认中性）`);
    const termOf = (dim, group) => {
        const { raw } = sourceOf(dim, state);
        return Object.freeze({ dim, group, raw, norm: normalizedOf(dim, raw, ranges) });
    };
    const terms = [
        ...FEEL_POSITIVE.map((d) => termOf(d, 'positive')),
        ...FEEL_NEGATIVE.map((d) => termOf(d, 'negative')),
    ];
    const mean = (group) => {
        const picked = terms.filter((t) => t.group === group);
        return picked.reduce((sum, t) => sum + t.norm, 0) / picked.length;
    };
    const positiveMean = mean('positive');
    const negativeMean = mean('negative');
    const denominator = positiveMean + negativeMean + FEEL_EPSILON;
    const raw = (positiveMean - negativeMean) / denominator;
    const value = Math.min(1, Math.max(-1, raw));
    return Object.freeze({
        value, neutral: Math.abs(value) <= NEUTRAL_BAND, positiveMean, negativeMean, terms: Object.freeze(terms),
    });
}
const ENDPOINT_TIER = 'zero';
function tierReadingsOf(act, readings) {
    const row = readings.acts[act];
    if (row === undefined)
        throw new Error(`act-readings 缺行为行「${act}」（合法：${FEEL_ACTS.join('／')}）`);
    return row;
}
/** 〔H265〕`_implicature` 那一格：缺 ⇒ 抛错点名（不悄悄退回行为行、不猜真意行为）。 */
function implicatureReadingsOf(readings) {
    const row = readings._implicature;
    if (row === undefined) {
        throw new Error('act-readings 缺 `_implicature` 那一格读法（本件自 R91 起每格只有 `zero` 端点；本句被判「有言外之意」，但数据件没有「说不清」的那一格）⇒ 不退回行为行、不猜真意行为');
    }
    return row;
}
/** 端点七维是否全 0（＝这一行不受极性影响，现只有「平」）。 */
function endpointIsZero(row) {
    for (const dim of FEEL_DIMS) {
        if (row.zero.push[dim] !== 0)
            return false;
    }
    return true;
}
/**
 * **读法**：由「哪个行为」＋「极性」给出这一轮该落的那份端点（＝推动量的端点 `e`）。
 *
 * `readingOf` 不知道任何状态——它只把 `polarityOf` 的数当**读数位置**用（两个过程因此可分开验）。
 * 〔R91〕数据件只剩端点一档：本函数**不再插值**，`push`（插值量）／`weights`／`t`／`names` 四个读数随之删除。
 *
 * 〔H265〕`options.implicature === true` ⇒ 改从 `_implicature` 取那一格（**行为类别仍是 `act`**，只读法换了）。
 * 没给 `_implicature` 那一格却要求走它 ⇒ 抛错点名（不悄悄退回行为行）。
 */
export function readingOf(act, polarity, readings, options) {
    if (typeof polarity !== 'number' || !Number.isFinite(polarity)) {
        throw new Error(`act-feel：读法算不出——极性不是有限数：${JSON.stringify(polarity) ?? 'undefined'}`);
    }
    if (polarity < -1 || polarity > 1)
        throw new Error(`act-feel：读法算不出——极性 ${String(polarity)} 越出 [−1, +1]`);
    const useImplicature = options?.implicature === true;
    const readingKey = useImplicature ? IMPLICATURE_READING_KEY : act;
    const row = useImplicature ? implicatureReadingsOf(readings) : tierReadingsOf(act, readings);
    const free = endpointIsZero(row);
    const label = free
        ? `端点全 0（「${readingKey}」不受极性影响）`
        : polarity === 0 ? `端点单值（p 恰在中点）：${row.zero.name}` : `偏${polarity > 0 ? '善' : '恶'}解读（p=${polarity.toFixed(3)}）`;
    return Object.freeze({
        act,
        readingKey,
        intent: row.intent,
        label,
        name: row.zero.name,
        // 端点 e：这一格的客观位移。正常行＝`zero`（装载时已核「逐位等于 act-weights.json 同格」）；
        // 言外之意那一格＝其 `zero`（不核基线，它没有基线行可对）。**原样带出，不改数。**
        endpoint: Object.freeze({ ...row.zero.push }),
    });
}
/**
 * 感受两件事一次做完：状态 ⇒ 极性／读法（叙述）⇒ 矩阵位移（× 力度 × 确定性）。缺状态 ⇒ 抛错点名。
 *
 * 〔R90〕**推动量＝矩阵在当前情感上的位移**：`push_d = e_d × (2p_d − 1) × 力度 × 确定性`，
 * `p_d = mean(当前情感[f] for f in S_d)`，`e_d` 取读法表 `zero` 档（＝`act-weights.json` 同格）。
 * 矩阵不可用 ⇒ `push` 退回 `e × 力度 × 确定性` 并点名（不按常数顶、不默认 p=0.5）。
 */
export function feelOfAct(input) {
    const { forceFactor, certaintyFactor } = input;
    if (typeof forceFactor !== 'number' || !Number.isFinite(forceFactor))
        throw new Error(`act-feel：力度系数不是有限数：${JSON.stringify(forceFactor) ?? 'undefined'}`);
    if (typeof certaintyFactor !== 'number' || !Number.isFinite(certaintyFactor))
        throw new Error(`act-feel：确定性系数不是有限数：${JSON.stringify(certaintyFactor) ?? 'undefined'}`);
    const polarity = polarityOf(input.state, input.ranges);
    const reading = readingOf(input.act, polarity.value, input.readings, { implicature: input.implicature === true });
    // 客观位移（端点 × 力度 × 确定性）：矩阵不可用时的那一份，也是改前的客观口径。
    const objective = {};
    for (const [dim, value] of Object.entries(reading.endpoint))
        objective[dim] = value * forceFactor * certaintyFactor;
    if (input.matrix === undefined) {
        return Object.freeze({
            polarity, reading, push: Object.freeze(objective),
            matrixWhy: 'app/data/act-matrix.json 未载（`deps.actData.matrix` 未给）⇒ 本段不作用：推动量＝端点位 × 力度 × 确定性（客观那一份），不按常数顶、不默认 p=0.5',
        });
    }
    const matrix = matrixLegOf(input.matrix, 'emotion', input.act, reading.endpoint, input.state.affection);
    if (matrix.missing.length > 0) {
        return Object.freeze({
            polarity, reading, push: Object.freeze(objective), matrix,
            matrixWhy: `矩阵缺格／缺端点／读法维缺值（${matrix.missing.map((gap) => `${gap.dim}：${gap.why}`).join('；')}）⇒ 本段不作用：推动量退回端点位 × 力度 × 确定性（不按常数顶、不默认 p=0.5）`,
        });
    }
    const push = {};
    for (const dim of FEEL_DIMS)
        push[dim] = matrix.push[dim] * forceFactor * certaintyFactor;
    return Object.freeze({ polarity, reading, push: Object.freeze(push), matrix });
}
/* ───────────────────────── 装载校验（装载口调用） ───────────────────────── */
const PUSH_RANGE = [-1, 1];
/* 为什么 `surprise` 也用 [−1,1]：本件里的 `surprise` 是**推动量**（矩阵行的一格），不是瞬时惊讶本身；
 * `act-weights.json` 现「给」行的 `surprise` 就是 −0.0143（既有数据，本单不许改），
 * 0…1 的截断由下游 `applyModulation`（既有代码）负责。这里再按 0…1 卡一遍只会把既有行判成坏数据。 */
function assertTier(act, tier, value, row) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        throw new Error(`act-readings：行为「${act}」的 ${tier} 应为对象（读到 ${JSON.stringify(value) ?? 'undefined'}）`);
    }
    const o = value;
    if (typeof o['name'] !== 'string' || o['name'].length === 0)
        throw new Error(`act-readings：行为「${act}」的 ${tier}.name 应为非空字符串`);
    const pushRaw = o['push'];
    if (typeof pushRaw !== 'object' || pushRaw === null || Array.isArray(pushRaw)) {
        throw new Error(`act-readings：行为「${act}」的 ${tier}.push 应为对象`);
    }
    const push = pushRaw;
    const missing = FEEL_DIMS.filter((d) => !(d in push));
    const extra = Object.keys(push).filter((d) => !FEEL_DIMS.includes(d));
    if (missing.length > 0)
        throw new Error(`act-readings：行为「${act}」的 ${tier}.push 缺维 ${missing.join('／')}（八维必须齐全）`);
    if (extra.length > 0)
        throw new Error(`act-readings：行为「${act}」的 ${tier}.push 出现未登记维 ${extra.join('／')}`);
    const out = {};
    for (const dim of FEEL_DIMS) {
        const v = push[dim];
        if (typeof v !== 'number' || !Number.isFinite(v))
            throw new Error(`act-readings：行为「${act}」的 ${tier}.push.${dim} 应为有限数`);
        const [lo, hi] = PUSH_RANGE;
        if (v < lo || v > hi)
            throw new Error(`act-readings：行为「${act}」的 ${tier}.push.${dim}=${String(v)} 越界（允许 ${String(lo)}…${String(hi)}）`);
        out[dim] = v;
    }
    // **逐位等于基线**：`zero` 必须与 `act-weights.json` 现对应行相同（不重估基线）。
    // 〔H265〕`_implicature` 那一格没有基线行可对（`row === null`）⇒ 跳过这一条（它不对应任何字面行为的矩阵行）。
    // 〔R91〕原先并列的 `neg`／`pos` 两档已删，因此这一条对每一行都只有一个档可核。
    if (row !== null) {
        for (const [dim, base] of Object.entries(row)) {
            if (out[dim] !== base) {
                throw new Error(`act-readings：行为「${act}」的 zero.push.${dim}=${String(out[dim])} ≠ act-weights.json 的 ${String(base)}（基线不许重估：zero 必须逐位等于现矩阵行）`);
            }
        }
        for (const dim of FEEL_DIMS) {
            if (!(dim in row))
                throw new Error(`act-readings：行为「${act}」的 zero.push 有 ${dim}，但 act-weights.json 对应行没有这一维`);
        }
    }
    return Object.freeze({ name: o['name'], push: Object.freeze(out) });
}
function assertBasisText(where, value) {
    if (typeof value !== 'string' || value.trim().length === 0)
        throw new Error(`act-readings：${where} 应为非空字符串（一句人话依据）`);
    return value;
}
/** 〔R91〕已删掉的读法档键名：出现即抛（装载口不再有它们的位置，免得死数据悄悄回潮）。 */
const REMOVED_TIER_KEYS = ['neg', 'pos'];
function assertNoRemovedTiers(where, row) {
    if (typeof row !== 'object' || row === null)
        return;
    const o = row;
    const back = REMOVED_TIER_KEYS.filter((tier) => tier in o);
    if (back.length > 0) {
        throw new Error(`act-readings：${where}出现已删除的读法档 ${back.map((t) => `\`${t}\``).join('／')}（本件自 R91 起每格只有 \`zero\` 端点；删前原件见 _tmp/r91/attic/act-readings.json）`);
    }
}
/**
 * **装载校验**（由 `core/init/act-data.ts:loadActData` 在装载口调用；判据不合格 ⇒ 抛错点名，不留到读数对不上才发现）。
 *
 * 判据〔R91 收紧后〕：七行齐全；每行只有 `intent`＋`zero` 一档（名／七维齐全／在口径界内）＋一句 `basis`；
 * `zero` **逐位等于** `act-weights.json` 对应行；出现已删的 `neg`／`pos` 档键 ⇒ 抛。
 */
export function assertActReadings(readings, weightsRows) {
    if (typeof readings.version !== 'string' || readings.version.length === 0)
        throw new Error('act-readings：version 应为非空字符串');
    if (typeof readings._formula !== 'string' || readings._formula.length === 0)
        throw new Error('act-readings：_formula 应为非空字符串（口径必须写在数据件里）');
    const acts = Object.keys(readings.acts ?? {});
    const missingActs = FEEL_ACTS.filter((a) => !acts.includes(a));
    if (missingActs.length > 0)
        throw new Error(`act-readings：缺行为 ${missingActs.join('／')}（七类全给）`);
    const extraActs = acts.filter((a) => !FEEL_ACTS.includes(a));
    if (extraActs.length > 0)
        throw new Error(`act-readings：出现未登记行为 ${extraActs.join('／')}（合法：${FEEL_ACTS.join('／')}）`);
    for (const act of FEEL_ACTS) {
        const row = readings.acts[act];
        const weightsRow = weightsRows[act];
        if (weightsRow === undefined)
            throw new Error(`act-readings 校验：act-weights.json 缺行为行「${act}」`);
        assertNoRemovedTiers(`行为「${act}」`, row);
        assertBasisText(`行为「${act}」的 intent`, row.intent);
        assertTier(act, ENDPOINT_TIER, row[ENDPOINT_TIER], weightsRow);
        assertBasisText(`行为「${act}」的 basis`, row.basis);
    }
    if (readings._implicature !== undefined)
        assertImplicatureReadings(readings._implicature);
}
/**
 * 〔H265〕`_implicature` 那一格的判据（与七行的判据**分开**：它没有 `act-weights.json` 基线行）。
 *
 * 〔R91 收紧后〕：
 * - `intent`／`_note`／`basis` 各一句非空（`_note` 是这一格的来历）；
 * - `zero` 一档：名非空、七维齐全、有限、在 [−1,1]；
 * - 出现已删的 `neg`／`pos` 档键 ⇒ 抛。
 *
 * 原判据「`zero` ＝ `neg`／`pos` 逐维中点」「两侧方向相反」「`surprise` 三档逐位相同」随 `neg`／`pos` 一起删除：
 * 它们描述的是被删掉的那两档，已无对象可核（`zero` 的数一个没动，归档件可复核）。
 */
export function assertImplicatureReadings(row) {
    const where = 'act-readings：「_implicature」';
    if (typeof row !== 'object' || row === null)
        throw new Error(`${where} 应为对象`);
    assertNoRemovedTiers(where, row);
    assertBasisText(`${where} 的 intent`, row.intent);
    assertBasisText(`${where} 的 _note`, row['_note']);
    assertTier(IMPLICATURE_READING_KEY, ENDPOINT_TIER, row[ENDPOINT_TIER], null);
    assertBasisText(`${where} 的 basis`, row.basis);
}
//# sourceMappingURL=act-feel.js.map