/**
 * core/numeric/emotion-round.ts —— **情绪一轮总装（E1）**：串既有件，中间量落 `TurnContext`
 * 公式（本件不重写）：`push_d=k·w_d·f(e)`｜`g(d)=1/(1+β·d)`｜`Δ_d=push_d·g(d)−d·r_d`｜`composed=clamp(基线+Σ染色,0,1)`；
 * `净值=P−N`｜`矛盾度=min(P,N)`｜`唤醒=Σ负载×维度`（第五对**不进** VAD）。出处：`派生量与动力学` §九 L703–745／`spec-stage3-appendix` §1–2。
 * 每步只调一处既有件：① `appraisal-emotion.ts:emotionValues`（评价→八维）② `push-capture.ts:captureEmotionDimStep`（内部仍是
 * `inertia-layer.ts` 的 `g(d)` ＋ `compose.ts` 的钳制）③ `vad.ts` 的 `mass／arousalWithBaseline／valenceOf／ambivalenceOf`
 * （＝`composeVad` 的同一三条算式；**逐量调用**只为分清「哪一量被待定维挡住」）④ `distance.ts:mapFifthPair`（第五对，缺省路径）
 * ⑤ `affection-impact.ts:detectImpact`＋`affectionStep`；`push／headroom／g／Δ／composed` 由 `push-capture` 写进同一份 `ctx`。
 * **待定维（F1）**：`preset.pending` 命中的情绪维**允许缺席**——不抛、不按 0／0.5 顶，只在 `nullCodes`／`nulls` 里落
 * `not_loaded` ＋ 出处（「断面 `preset.pending` 之 `emo_surprise`」）并跳算；VAD 逐量判，依赖集含待定维的量同样缺席带码，
 * 其余量照算。**十维齐的要求已去掉**：只有「非待定维缺值」才抛（该给未给＝bug，不许静默）。
 * 防环：第五对**只**吃 `previousAffection`；感情一步的 `current／base` 也只取上一轮 ⇒ 本轮新值不回喂。顺序钉死：情绪 → 感情 → 表达。
 * 既有件报出的缺口（本件不补）：`mapFifthPair().gaps` 记 `aff_trust／aff_commitment` 未载荷；`参数清单` #4 的喜悦/恐惧按 RW-4③
 * 不进映射；E3 报告 §6-3 记「走到映射目标的步长／时间常数」未载。`headroom_d` 口径仓内无出处 ⇒ 由调用方逐维给、本件不自算。
 * **缺维不整片空（F2）**：某一维没给 `headroom` **不再抛**（改前抛 ⇒ 整轮八维一格不落，即「整片空」）。改后该维只缺
 * `headrooms.<dim>` 一格：落 `nullCodes['headrooms.<dim>'] = 'not_loaded'` ＋ `gaps` 一条，`pushes／stiffness／deltas／composed`
 * 照写，其余维的 `headrooms` 照写 ⇒ `shock.ts:judgeAppraisalShock` 仍能对已有 headroom 的维算 `r_d`，不必整片判不了。
 */
import { emotionValues } from './appraisal-emotion.js';
import { APPRAISAL_IDS } from './emotion-mapping.js';
import { affectionStep, detectImpact } from './affection-impact.js';
import { captureEmotionDimStep } from './push-capture.js';
import { arousalWithBaseline, AROUSAL_LOAD_ORDER, NEGATIVE_DIMENSIONS, POSITIVE_DIMENSIONS, ambivalenceOf, mass, valenceOf } from './vad.js';
import { mapFifthPair } from './distance.js';
/** 缺省第五对＝既有件（数据件 `app/data/resting-weights.json` 两行，**由入参注入**）；**只出两键**
 *  （多带非数值键 ⇒ `detectImpact` 抛）。D1：不再有模块级读盘（原 `distance.ts:100` 的 import 期 IO 已删）。 */
const defaultFifthPairOf = (rows) => {
    if (rows === undefined)
        throw new Error('第五对映射：映射表两行未注入（`fifthPairRows`；`distance.ts` 已不读盘，本件不代读）');
    return (prev) => { const m = mapFifthPair(prev.current, prev.bounds, rows); return { emo_approach: m.approach, emo_distance: m.distance }; };
};
/** 顺序钉死（乱序即红）：情绪 → 感情 → 表达。 */
export const EMOTION_ROUND_ORDER = ['emotion', 'affection', 'expression'];
/** 派生三量：**段名取字典**（`DERIVED_3`），值只取 `composeVad().value` 的同名字段（不另算）。 */
export const DERIVED_OF_VAD = { emo_valence: 'valence', emo_ambivalence: 'ambivalence', emo_arousal: 'arousal' };
/** 一轮总装：逐维一步 → 第五对 → VAD → 感情 → 表达；缺件一律抛错点名（不按 0 顶、不补默认值）。 */
export function emotionRound(ctx, inputs) {
    const pendingSet = new Set(inputs.pending ?? []);
    const nullCodes = {};
    const nulls = {};
    /** 缺席＝落码不落值：`null` 必与码成对（不按 0／0.5 顶）。 */
    const absent = (name, why, source) => {
        nullCodes[name] = 'not_loaded';
        nulls[name] = { code: 'not_loaded', why, source };
        return null;
    };
    // ① 评价：六维**原值**照数落 `ctx.appraisal`（不换算／不排序；缺维或非有限数 ⇒ 抛并点名）。
    const appraisal = {};
    for (const id of Object.values(APPRAISAL_IDS)) {
        const raw = inputs.appraisal[id];
        if (typeof raw !== 'number' || !Number.isFinite(raw))
            throw new Error(`评价维「${id}」缺值或非有限数（appraisal 段不许空）`);
        appraisal[id] = raw;
        ctx.setAppraisal(id, raw);
    }
    // ② 情绪·前四对：评价六维 → 八维推动源 → 逐维 `push/g/Δ/composed` 落 ctx（同一轮同一份算式）。
    const sources = emotionValues(inputs.appraisal, inputs.coefficients);
    const emotion = {};
    const headrooms = {};
    const stiffness = {};
    const deltas = {};
    const gaps = [];
    for (const [dim, source] of Object.entries(sources)) {
        // **待定维**（`preset.pending` 命中）：缺席即落码跳算（给了值就照算，不丢真值）。
        if (pendingSet.has(dim) && inputs.emotion[dim] === undefined) {
            absent(dim, `情绪维「${dim}」是预设待定项 ⇒ 本轮无值可算（不按 0／0.5 冒充）`, `断面 \`preset.pending\` 之 \`${dim}\``);
            gaps.push(`${dim}:待定维缺席（preset.pending）⇒ 该维四格未写，其余维照写`);
            continue;
        }
        if (source.status !== 'resolved')
            throw new Error(`情绪维「${dim}」推动源无定：${source.reason}`);
        const dim1 = inputs.emotion[dim];
        if (dim1 === undefined)
            throw new Error(`情绪维「${dim}」缺一步入参（current／resting／bounds／beta／gain／rate）`);
        const captured = captureEmotionDimStep(ctx, dim, { ...dim1, s: source.value });
        if (captured.composed.status !== 'resolved')
            throw new Error(`情绪维「${dim}」合成无定：${captured.composed.reason}`);
        // 中间量**取 `push-capture` 那一份**（同一算式），本件不重算；缺格即抛（不按 0 顶）。
        const g = captured.intermediates['g'];
        const delta = captured.intermediates['delta'];
        if (typeof g !== 'number' || !Number.isFinite(g) || typeof delta !== 'number' || !Number.isFinite(delta))
            throw new Error(`情绪维「${dim}」中间量 g／Δ 未回交（不许留空格）`);
        // `headroom_d` 缺：**只少这一格**（改前抛 ⇒ 八维整片不落）——落码＋缺口，其余三格照写。
        const headroom = dim1.headroom;
        if (typeof headroom === 'number' && Number.isFinite(headroom))
            headrooms[dim] = headroom;
        else {
            absent(`headrooms.${dim}`, `情绪维「${dim}」的 headroom_d 调用方未给（口径仓内无出处 ⇒ 本件不自算）⇒ r_d 无定义、该维不入冲击比值`, '调用方入参 `emotion.<dim>.headroom`');
            gaps.push(`${dim}:headroom_d 未给 ⇒ headrooms.${dim} 未写、该维不入 r_d（判不了 ≠ 没冲击）`);
        }
        stiffness[dim] = g;
        deltas[dim] = delta;
        emotion[dim] = captured.composed.value;
    }
    // ③ 情绪·第五对：**只由感情映射**、不经评价；缺省＝既有件 `mapFifthPair(上一轮感情六维, 区间)`。
    const fifthPair = (inputs.fifthPairOf ?? defaultFifthPairOf(inputs.fifthPairRows))(inputs.previousAffection);
    // ④ VAD：**只用前四对八维**（第五对不参与 P/N／唤醒）；**逐量判**——依赖集里含待定维 ⇒ 该量缺席带码，其余照样算。
    const clamped = {};
    const amount = (name, deps, r) => {
        if (r.status === 'resolved')
            return r.value;
        const hit = deps.filter((d) => pendingSet.has(d));
        if (hit.length === 0)
            throw new Error(`VAD「${name}」无定：${r.reason}（不按 0 顶）`);
        return absent(name, `「${name}」的依赖维里含预设待定项 ⇒ 本轮无从算（不按 0／0.5 冒充）`, `断面 \`preset.pending\` 之 \`${hit.join('`／`')}\``);
    };
    const bounded = (id, b) => { if (b.clamped)
        clamped[id] = b.raw; return b.value; }; // 越界留证（同一把尺子）
    const p = amount('p', POSITIVE_DIMENSIONS, mass(POSITIVE_DIMENSIONS, emotion, inputs.vad.weights));
    const n = amount('n', NEGATIVE_DIMENSIONS, mass(NEGATIVE_DIMENSIONS, emotion, inputs.vad.weights));
    const arousal = amount('emo_arousal', AROUSAL_LOAD_ORDER, arousalWithBaseline(emotion, inputs.vad.loads, inputs.vad.resting));
    const upstreamGap = 'P／N 有一侧缺席（见本表同名条）⇒ 该量无从算';
    const valence = p === null || n === null ? absent('emo_valence', upstreamGap, '上游维缺席 ⇒ 净值缺席') : bounded('emo_valence', valenceOf(p, n));
    const ambivalence = p === null || n === null ? absent('emo_ambivalence', upstreamGap, '上游维缺席 ⇒ 矛盾度缺席') : bounded('emo_ambivalence', ambivalenceOf(p, n));
    if (valence !== null && !(valence >= -1 && valence <= 1)) {
        throw new Error(`净值越界：emo_valence=${String(valence)} 不在 [−1,1]（P、N 各 ≤1 才成立；权重越界即红）`);
    }
    const vad = { p, n, valence, ambivalence, arousal, clamped };
    // ⑤ 感情：入参 current／base／区间／θ／C／r 全取**上一轮断面**；情绪只当推动/冲击来源。
    const prev = inputs.previousAffection;
    const impact = detectImpact({
        emotion: { ...emotion, ...fifthPair }, theta: prev.theta, capC: prev.capC,
        anxiety: prev.current['aff_attach_anx'], avoidance: prev.current['aff_attach_avo'],
        shift: null, rise: null, steps: null, // #37／#38 调制形状与 #39 幅度表未载 ⇒ 不调制、不换算档数
    });
    if (impact.status !== 'resolved')
        throw new Error(`冲击检测无定：${impact.reason}`);
    const step = affectionStep({
        current: prev.current, base: prev.base, bounds: prev.bounds, regressionRate: prev.regressionRate,
        beta: prev.beta, gain: prev.gain, impact: impact.value, push: null, // 窗口→六维的 s 无载 ⇒ 只走回归力
    });
    if (step.status !== 'resolved')
        throw new Error(`感情六维一步无定：${step.reason}`);
    // ⑥ 表达＋派生三量：只读本轮已定的情绪与感情（[模型] 侧，由调用方注入）。
    // 派生三量＋唤醒：**同源**——三量各落 `ctx.derived`（值取上面同一份 `vad`）；缺席的量**不写**（码已在 `nullCodes`，不按 0 顶）。
    for (const [id, field] of Object.entries(DERIVED_OF_VAD)) {
        const value = vad[field];
        if (value === null)
            continue;
        ctx.setDerived(id, value);
    }
    if (vad.arousal !== null)
        ctx.setArousal(vad.arousal);
    const expression = inputs.expression({ ...emotion, ...fifthPair }, step.value.after);
    return { order: EMOTION_ROUND_ORDER, appraisal, emotion, headrooms, stiffness, deltas, fifthPair, vad, gaps, nullCodes, nulls, impact: impact.value, affection: step.value, expression };
}
//# sourceMappingURL=emotion-round.js.map