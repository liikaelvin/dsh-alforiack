import { EMOTION_RESTING_FIELD } from './init/snapshot-emotion.js';
import { EMOTION10 } from './emotion10.js';
import { CAP_BY_LEVEL } from './numeric/consolidation-curve.js';
/** 〔B-39〕四根轴的规范名＋量程＋宿主（校验与报错共用一份）。 */
export const PROACTIVE_AXIS_SPECS = Object.freeze([
    { key: 'attachmentAnxiety', source: 'aff_attach_anx', where: '断面 character.affection', low: 0, high: 1 },
    { key: 'attachmentAvoidance', source: 'aff_attach_avo', where: '断面 character.affection', low: 0, high: 1 },
    { key: 'volatility', source: 'per_volatility', where: '断面 initParams.personaAxes.P1', low: 0, high: 1 },
    { key: 'expressivity', source: 'exp_expressivity', where: '断面 initParams.expressionAxes.E1', low: 0, high: 1 },
]);
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
/**
 * **校验四根人格轴**：缺一项／非数／越界 ⇒ 抛并点名（哪一根轴、对应哪个人格参数 id）。
 * @throws 任何一项不合格 —— 主动行动的五个派生量一个也算不出来。
 */
export function requireProactiveAxes(raw) {
    if (typeof raw !== 'object' || raw === null) {
        throw new Error(`主动行动的人格轴缺或非对象（〔B-39〕五个数由轴派生，缺轴不许按 0.5 顶）：${JSON.stringify(raw)}`);
    }
    const problems = [];
    const out = {};
    for (const spec of PROACTIVE_AXIS_SPECS) {
        const value = raw[spec.key];
        if (!isFiniteNumber(value)) {
            problems.push(`${spec.key}（${spec.source}，${spec.where}）缺或非有限数：${JSON.stringify(value)}`);
            continue;
        }
        if (value < spec.low || value > spec.high) {
            problems.push(`${spec.key}（${spec.source}）须在 [${String(spec.low)}, ${String(spec.high)}]：${JSON.stringify(value)}`);
            continue;
        }
        out[spec.key] = value;
    }
    if (problems.length > 0) {
        throw new Error(`主动行动的人格轴缺 ${String(problems.length)} 项 ⇒ 五个派生量算不出来（缺轴抛、不按 0.5 顶）：${problems.join('；')}`);
    }
    return Object.freeze(out);
}
const clamp01 = (value) => (value < 0 ? 0 : value > 1 ? 1 : value);
const isNumber = isFiniteNumber;
/** 是否**在册**情绪维（`core/emotion10.ts:EMOTION10` 是维清单的唯一事实源）。 */
const isDimension = (id) => EMOTION10.includes(id);
/* ───────────────────────── 形状段的取值闸（缺键／坏值一律抛，不补默认） ───────────────────────── */
function fail(message) {
    throw new Error(message);
}
function requireNumbers(raw, key, fields) {
    if (typeof raw !== 'object' || raw === null)
        fail(`proactive-config 缺 ${key} 形状段（代码内无默认值）：${JSON.stringify(raw)}`);
    const bag = raw;
    const out = {};
    for (const field of fields) {
        const value = bag[field];
        if (!isNumber(value))
            fail(`proactive-config 的 ${key} 缺 ${field}（或非有限数：${JSON.stringify(value)}）⇒ 抛，不按默认值顶`);
        out[field] = value;
    }
    return out;
}
function requireBounds(raw, key) {
    if (!Array.isArray(raw) || raw.length !== 2)
        fail(`proactive-config 的 ${key}.bounds 须为 [低, 高]：${JSON.stringify(raw)}`);
    const low = raw[0];
    const high = raw[1];
    if (!isNumber(low) || !isNumber(high) || !(low <= high))
        fail(`proactive-config 的 ${key}.bounds 须为两个有限数且 低 ≤ 高：${JSON.stringify(raw)}`);
    return Object.freeze([low, high]);
}
function requireShapeSpec(raw, key) {
    if (typeof raw !== 'object' || raw === null)
        fail(`proactive-config 缺 ${key} 的形状段（代码内无默认值）：${JSON.stringify(raw)}`);
    const bag = raw;
    const base = bag['base'];
    const midpointValue = bag['midpointValue'];
    if (!isNumber(base) || !isNumber(midpointValue))
        fail(`proactive-config 的 ${key} 缺 base／midpointValue（锚与中点值都要有）`);
    if (base !== midpointValue)
        fail(`proactive-config 的 ${key}.midpointValue（${String(midpointValue)}）须与 base（${String(base)}）逐位相同：锚就是中点值`);
    const bounds = requireBounds(bag['bounds'], key);
    if (base < bounds[0] || base > bounds[1])
        fail(`proactive-config 的 ${key} 的锚 ${String(base)} 不在界 [${String(bounds[0])}, ${String(bounds[1])}] 里`);
    const formula = bag['formula'];
    if (typeof formula !== 'string' || formula.trim() === '')
        fail(`proactive-config 的 ${key}.formula 须为非空串（人读式子）`);
    const constructorRaw = bag['constructor'];
    if (typeof constructorRaw !== 'string' || !constructorRaw.includes('团队构造值'))
        fail(`proactive-config 的 ${key}.constructor 须标「团队构造值」：${JSON.stringify(constructorRaw)}`);
    const derivedRaw = bag['derivedFrom'];
    if (!Array.isArray(derivedRaw) || derivedRaw.length === 0)
        fail(`proactive-config 的 ${key}.derivedFrom 须为非空数组（由谁派生）：${JSON.stringify(derivedRaw)}`);
    const derivedFrom = derivedRaw.map((item, index) => {
        if (typeof item !== 'string' || item === '')
            fail(`proactive-config 的 ${key}.derivedFrom[${String(index)}] 须为非空串`);
        return item;
    });
    return Object.freeze({ key, base, bounds, formula, derivedFrom: Object.freeze(derivedFrom), constructor: constructorRaw, midpointValue });
}
/* ═════════════════ 五个派生量（算式只在这里；锚只在数据件） ═════════════════ */
/** 四舍五入到整数（**JS `Math.round` 语义＝.5 向上**，方案 §4 的 ⚠️：`floor(x+0.5)`）。 */
const roundHalfUp = (x) => Math.floor(x + 0.5);
const clampRange = (low, high, value) => Math.min(high, Math.max(low, value));
/**
 * **① τ（recallThreshold）**：`τ = clamp(lo + (hi−lo)·(wA·anx + wV·(1−avo)), lo, hi)`（#72①：只挪门槛）。
 * `anx=avo=0.5` ⇒ 恰为锚（`wA+wV=1` 时）；界端点可**取到**（`anx=1,avo=0 ⇒ hi`；`anx=0,avo=1 ⇒ lo`）。
 */
export function recallThresholdOf(config, axesRaw) {
    const axes = requireProactiveAxes(axesRaw);
    const spec = requireShapeSpec(config.recallThreshold, 'recallThreshold');
    const weights = requireNumbers(config.recallThreshold, 'recallThreshold.shape', ['anxietyWeight', 'avoidanceWeight']);
    const [lo, hi] = spec.bounds;
    const blend = weights['anxietyWeight'] * axes.attachmentAnxiety + weights['avoidanceWeight'] * (1 - axes.attachmentAvoidance);
    return clampRange(lo, hi, lo + (hi - lo) * blend);
}
/**
 * **② span ＝ 固定常数**（`DECISIONS #72②`：门槛只挪门槛，斜率不动）。
 * 读 `timeLeg.span.base`；**不由 τ 算出**（`τ=1` 与 `τ=3` 时逐位相同）。
 */
export function spanOf(config) {
    const span = config.timeLeg?.span;
    if (typeof span !== 'object' || span === null)
        fail('proactive-config 缺 timeLeg.span 段（#72② 起 span 是固定常数，代码内无默认值）');
    if (!isNumber(span.base) || !(span.base > 0))
        fail(`proactive-config 的 timeLeg.span.base 须为正有限数（现值 ${JSON.stringify(span.base)}）`);
    return span.base;
}
/**
 * **③ 一条记忆自己的半衰期**：`T½_i = base · (100/cap_i%) · (1 + g·s_i)`，钳在 `bounds`（方案 §2 形状 A）。
 * - `cap_i` 取库内已载的 `mem.cap.monotonicity`（普通100／重要60／核心20；**单一事实源**
 *   `core/numeric/consolidation-curve.ts:CAP_BY_LEVEL`，本件不复制一份点值）；
 * - `s_i` ＝该条的 `intensity ∈[0,1]`；`g` ＝数据件 `decay.halfLife.shape.intensityGain`；
 * - **人格轴不进这个式子**（方案 §2 三：ACT-R 的 `d` 是群体常数；#73 已否决把 `per_recovery` 搬进来）。
 * @throws 级别不在三值里／强度非有限或越界／数据件缺段 —— 抛并点名，不按 0 顶。
 */
export function halfLifeHoursOf(entry, config) {
    const spec = requireShapeSpec(config.decay?.halfLife, 'decay.halfLife');
    const gain = requireNumbers(config.decay.halfLife, 'decay.halfLife.shape', ['intensityGain'])['intensityGain'];
    const cap = CAP_BY_LEVEL[entry.level];
    if (cap === undefined)
        fail(`记忆 ${entry.id} 的巩固级别不是 普通／重要／核心 之一：${JSON.stringify(entry.level)}（无 cap ⇒ 半衰期算不出来，不按普通顶）`);
    if (!isNumber(entry.intensity))
        fail(`记忆 ${entry.id} 的情感强度不是有限数：${JSON.stringify(entry.intensity)}（缺 s_i ⇒ 半衰期算不出来，不按 0 顶）`);
    if (entry.intensity < 0 || entry.intensity > 1)
        fail(`记忆 ${entry.id} 的情感强度须在 [0,1]：${String(entry.intensity)}`);
    const capRef = CAP_BY_LEVEL['普通'];
    const hours = spec.base * (capRef / cap) * (1 + gain * entry.intensity);
    return clampRange(spec.bounds[0], spec.bounds[1], hours);
}
/**
 * **④ 情绪腿的归一化分母** `D(v) = (high − low) · (spanScaleMid − spanScaleHalf·(v−0.5))`（方案 §3）。
 * 等价于 `(high−low)·(1.25 − 0.5·v)`；`v=0.5` 时**逐位**回到 `high − low`（中点用 `mid` 直接算，不做减法）。
 */
export function emoSpanOf(config, axesRaw) {
    const axes = requireProactiveAxes(axesRaw);
    const spec = requireShapeSpec(config.emoLeg?.shape, 'emoLeg.shape');
    const scale = requireNumbers(config.emoLeg.shape, 'emoLeg.shape', ['spanScaleLow', 'spanScaleHigh']);
    const range = config.emoLeg.high - config.emoLeg.low;
    if (!(range > 0))
        fail(`proactive-config 的 emoLeg.low/high 不成立（${String(config.emoLeg.low)}/${String(config.emoLeg.high)}）`);
    const low = scale['spanScaleLow'];
    const high = scale['spanScaleHigh'];
    const mid = (low + high) / 2;
    // `v=0.5` 时 `(v−0.5)=0` ⇒ 直接取 `mid`（＝1），**逐位**回到 `high − low`，不做减法。
    const scaleOf = axes.volatility === 0.5 ? mid : high - (high - low) * axes.volatility;
    return clampRange(spec.bounds[0], spec.bounds[1], range * scaleOf);
}
/**
 * **⑤ 一批的上限** `N = clamp(round(nMin + (nMax−nMin)·emoLeg·(exFloor+exGain·ex)·(anxFloor+anxGain·anx)), nMin, nMax)`（方案 §4）。
 * `emoLeg=0` ⇒ `N=nMin`（**硬闸**：没有激动就没有连珠炮）；`emoLeg=0.8, ex=anx=0.5` ⇒ 4（今天的值）。
 */
export function batchSizeOf(spec, emoLeg, axesRaw) {
    const axes = requireProactiveAxes(axesRaw);
    requireShapeSpec(spec, 'batch.maxCandidates');
    const coef = requireNumbers(spec, 'batch.maxCandidates.shape', ['exFloor', 'exGain', 'anxFloor', 'anxGain']);
    const { nMin, nMax } = spec;
    if (!isNumber(nMin) || !isNumber(nMax) || !(nMin < nMax))
        fail(`proactive-config 的 batch.maxCandidates.nMin/nMax 不成立（${JSON.stringify([nMin, nMax])}）`);
    if (!isNumber(emoLeg))
        fail(`一批上限的 emoLeg 不是有限数：${JSON.stringify(emoLeg)}`);
    if (emoLeg < 0 || emoLeg > 1)
        fail(`一批上限的 emoLeg 须在 [0,1]：${String(emoLeg)}`);
    const fuel = clamp01(emoLeg);
    const valves = coef['exFloor'] + coef['exGain'] * axes.expressivity;
    const escalate = coef['anxFloor'] + coef['anxGain'] * axes.attachmentAnxiety;
    const raw = nMin + (nMax - nMin) * fuel * valves * escalate;
    return clampRange(nMin, nMax, roundHalfUp(raw));
}
/**
 * **⑥ 同批间隔** `g = clamp(gMax − (gMax−gMin)·(wA·anx + wE·ex), gMin, gMax)`（方案 §5）。
 * 焦虑为主（0.75）／表达性为辅（0.25）；`anx=ex=0.5` ⇒ 3s（今天的值）。
 */
export function gapSecondsOf(spec, axesRaw) {
    const axes = requireProactiveAxes(axesRaw);
    requireShapeSpec(spec, 'batch.gapSeconds');
    const weights = requireNumbers(spec, 'batch.gapSeconds.shape', ['anxietyWeight', 'expressivityWeight']);
    const { gapMax, gapMin } = spec;
    if (!isNumber(gapMin) || !isNumber(gapMax) || !(gapMin < gapMax))
        fail(`proactive-config 的 batch.gapSeconds.gapMin/gapMax 不成立（${JSON.stringify([gapMin, gapMax])}）`);
    const blend = weights['anxietyWeight'] * axes.attachmentAnxiety + weights['expressivityWeight'] * axes.expressivity;
    return clampRange(gapMin, gapMax, gapMax - (gapMax - gapMin) * blend);
}
/* ═════════════════ 情绪腿（逐维偏离 ÷ D(v)） ═════════════════ */
/** **情绪腿＝偏离静息**：逐维 `|当前−静息|/D(v)` 取最大；缺项／非有限数 ⇒ 抛。 */
function emotionLegOf(character, denominator) {
    const restingUnknown = character[EMOTION_RESTING_FIELD];
    const label = `断面 character.${EMOTION_RESTING_FIELD}`;
    if (restingUnknown === undefined || restingUnknown === null) {
        throw new Error(`主动表达率的情绪腿缺 ${label}（静息值＝人格参数、由轴给、不变）：读不到即报错，不以 0 顶、不拿当前值顶`);
    }
    if (typeof restingUnknown !== 'object' || Array.isArray(restingUnknown))
        throw new Error(`主动表达率的情绪腿：${label} 不是「维→值」对象（${JSON.stringify(restingUnknown)}）`);
    const resting = restingUnknown;
    const current = character.emotion;
    if (current === undefined || current === null)
        throw new Error('主动表达率的情绪腿缺断面 character.emotion（当前值＝状态）：读不到即报错，不默认');
    // 〔H320〕**先按维清单收面**：维清单以 `core/emotion10.ts:EMOTION10` 为唯一事实源。
    // `character.emotion` 里可能留着**已摘除的旧维**（如 v4 摘掉的「期待」旧维：盘上状态抄自旧断面、无人清）——
    // 它已不是维 ⇒ **不参与比较、也不顶值**，连它的静息格都不该被读（有格没格一样跳过；
    // 否则旧断面残留的静息值会照样算进偏离、把率顶上去）。
    // 反之若某个**在册维**没有静息值，仍照旧抛错（那是真·缺静息依据，不默认）。
    const dims = [...new Set([...Object.keys(resting), ...Object.keys(current)])].filter(isDimension).sort();
    if (dims.length === 0)
        throw new Error(`主动表达率的情绪腿无在册维可比：${label} 与 character.emotion 里没有任何 ${EMOTION10.length} 维之一的键（缺项报错，不记 0）`);
    let leg = 0;
    let dim = '（无维）';
    for (const id of dims) {
        const rest = resting[id];
        const now = current[id];
        if (!isNumber(rest)) {
            throw new Error(`主动表达率的情绪腿：${label}.${id} 非有限数（${String(rest)}）⇒ 该维无静息依据，不默认`);
        }
        if (!isNumber(now))
            throw new Error(`主动表达率的情绪腿：断面 character.emotion.${id} 非有限数（${String(now)}）⇒ 偏离无从算，不默认`);
        const deviation = clamp01(Math.abs(now - rest) / denominator);
        if (deviation > leg) {
            leg = deviation;
            dim = id;
        }
    }
    return { leg, dim };
}
/** **主动表达率**＝`max(时间腿, 情绪腿)`（纯函数：不读系统时间、不调模型）。 */
export function proactiveRate(input) {
    const { snapshot, memory, now, config } = input;
    const axes = requireProactiveAxes(input.axes);
    const recallThreshold = recallThresholdOf(config, axes);
    const span = spanOf(config);
    const emoSpan = emoSpanOf(config, axes);
    if (!isNumber(now))
        fail(`主动表达率的 now 不是有限数：${JSON.stringify(now)}`);
    if (!(emoSpan > 0))
        fail(`主动表达率的情绪腿分母不成立（D=${String(emoSpan)}）`);
    if (!(span > 0))
        fail(`主动表达率的时间腿 span 不成立（span=${String(span)}）`);
    let faded = 0;
    let fadedId = '（无记忆）';
    for (const entry of memory) {
        const halfLife = halfLifeHoursOf(entry, config);
        const lambda = Math.log(2) / halfLife;
        const activation = entry.initialActivation * Math.exp(-lambda * ((now - entry.lastMentionedAt) / 3600));
        const gap = clamp01((recallThreshold - activation) / span);
        if (gap > faded) {
            faded = gap;
            fadedId = entry.id;
        }
    }
    const { leg: emoLeg, dim: emoDim } = emotionLegOf(snapshot.character, emoSpan);
    const timeLeg = memory.length === 0 ? 0 : faded;
    const rate = Math.max(timeLeg, emoLeg);
    const winner = timeLeg >= emoLeg
        ? `时间腿占优（最淡一条 ${fadedId}，阈值 ${String(recallThreshold)}、span ${String(span)}）`
        : `情绪腿占优（偏离静息最大维 ${emoDim}，${emoLeg.toFixed(3)}；分母 D=${emoSpan.toFixed(3)}）`;
    return { rate, timeLeg, emoLeg, recallThreshold, span, emoSpan,
        reason: `rate=max(时间腿 ${timeLeg.toFixed(3)}, 情绪腿 ${emoLeg.toFixed(3)}) → ${winner}` };
}
//# sourceMappingURL=proactive-rate.js.map