export const ACT_IDS = ['露', '给', '要', '挡', '攻', '退', '平'];
export const FORCE_IDS = ['轻', '中', '重'];
export const CERTAINTY_IDS = ['确定', '试探'];
/**
 * 〔H262〕**表达情绪**（`team/spec-act-standard.md` §四，七类）。
 * 与七行为是两件事：「我生气了」＝攻／怒，「我怕你不来」＝退／惧。
 * 本单只**判出来、输出到读数**，**不进任何推动量公式**（推动量仍只看行为／力度／确定性）。
 */
export const EMOTION_IDS = ['无', '喜', '悲', '怒', '惧', '厌', '惊'];
/** 〔H242〕缺数据件 ⇒ 抛错点名（初始化侧没装 / 没往下传）。 */
function requireActData(data) {
    if (data === undefined) {
        throw new Error('act-judge：缺 ActData 数据件（app/data/act-judge-model.json／app/data/act-weights.json 未装载）⇒ 由初始化侧 loadActData(root) 装载后注入，本件不读盘、不内置默认值');
    }
    return data;
}
/** 去掉空白后的字符序列（与训练侧 `tokens()` 同口径）。 */
function chars(text) {
    return [...text].filter((ch) => ch.trim().length > 0).join('');
}
/** 训练侧的 `bucket()`：FNV-1a 32 位，取模分桶，高位定符号（逐字同口径）。 */
function bucketOf(token, buckets) {
    let h = 2166136261;
    for (const ch of token) {
        h ^= ch.codePointAt(0);
        h = Math.imul(h, 16777619) >>> 0;
    }
    const at = h % buckets;
    const sign = ((h >>> 16) & 1) === 0 ? 1 : -1;
    return { at, sign };
}
/** 句子 ⇒ 稀疏特征（桶下标 ⇒ 值；tf＝符号·(1+log|count|)，逐字同口径）。 */
export function featuresOf(text, data) {
    const judge = requireActData(data).judge;
    const buckets = judge.buckets;
    const t = chars(text);
    const counts = new Map();
    for (const n of judge.ngrams) {
        const size = Math.trunc(n);
        for (let i = 0; i + size <= t.length; i += 1) {
            const { at, sign } = bucketOf(t.slice(i, i + size), buckets);
            counts.set(at, (counts.get(at) ?? 0) + sign);
        }
    }
    const out = new Map();
    for (const [at, c] of counts) {
        if (c === 0)
            continue;
        out.set(at, Math.sign(c) * (1 + Math.log(Math.abs(c))));
    }
    return out;
}
function score(model, feats) {
    const totals = [];
    for (let k = 0; k < model.classes.length; k += 1) {
        const row = model.weights[k];
        if (row === undefined)
            throw new Error(`行为判定模型缺第 ${String(k)} 行权重`);
        let s = model.biases[k] ?? 0;
        for (const [at, v] of feats)
            s += (row[at] ?? 0) * v;
        totals.push(s);
    }
    let best = 0;
    for (let k = 1; k < totals.length; k += 1)
        if (totals[k] > totals[best])
            best = k;
    const sorted = [...totals].sort((a, b) => b - a);
    return { label: model.classes[best], margin: sorted[0] - (sorted[1] ?? 0) };
}
/** 判这句话在做什么 ＋ 置信读数（`actMargin`）：给「低置信 ⇒ 走模型」的级联用。 */
export function judgeActWithMargin(sentence, data) {
    const judge = requireActData(data).judge;
    if (typeof sentence !== 'string' || sentence.trim().length === 0)
        throw new Error('行为判定：句子为空');
    const feats = featuresOf(sentence, data);
    const actScore = score(judge.models.act, feats);
    const force = score(judge.models.force, feats).label;
    const certainty = score(judge.models.certainty, feats).label;
    const emotion = score(judge.models.emotion, feats).label;
    if (!ACT_IDS.includes(actScore.label))
        throw new Error(`行为判定：产出非法行为「${actScore.label}」`);
    return {
        act: actScore.label,
        force: force,
        certainty: certainty,
        emotion: emotion,
        actMargin: actScore.margin,
    };
}
/** 判这句话在做什么（七行为 ＋ 力度 ＋ 确定性 ＋ 〔H262〕表达情绪）。 */
export function judgeAct(sentence, data) {
    const judge = requireActData(data).judge;
    if (typeof sentence !== 'string' || sentence.trim().length === 0)
        throw new Error('行为判定：句子为空');
    const feats = featuresOf(sentence, data);
    const act = score(judge.models.act, feats).label;
    const force = score(judge.models.force, feats).label;
    const certainty = score(judge.models.certainty, feats).label;
    // 〔H262〕第四项：表达情绪。同一个特征向量的第四个头，与前三项**并列**（不改前三项的判据）。
    const emotion = score(judge.models.emotion, feats).label;
    if (!ACT_IDS.includes(act))
        throw new Error(`行为判定：产出非法行为「${act}」`);
    if (!FORCE_IDS.includes(force))
        throw new Error(`行为判定：产出非法力度「${force}」`);
    if (!CERTAINTY_IDS.includes(certainty))
        throw new Error(`行为判定：产出非法确定性「${certainty}」`);
    if (!EMOTION_IDS.includes(emotion))
        throw new Error(`行为判定：产出非法表达情绪「${emotion}」（合法：${EMOTION_IDS.join('／')}）`);
    return { act: act, force: force, certainty: certainty, emotion: emotion };
}
/** 〔H264〕「有没有言外之意」二分类的两个类名（数据件 `models.implicature.classes` 必须是这两个、这个顺序）。 */
export const IMPLICATURE_IDS = ['无', '有'];
function checkedLabels(model, allowed, where) {
    const got = model.classes.join('\u0000');
    if (got !== allowed.join('\u0000')) {
        throw new Error(`${where}：类名应为「${allowed.join('／')}」且同序（读到「${model.classes.join('／')}」）`);
    }
}
/**
 * 〔H264→H265〕**第一级入口**：判「他这句话有没有言外之意」——**只判这一件事，不猜是什么**。
 *
 * 口径（H265，所有者裁定「只用第一级」）：
 * - 模型 A（`models.implicature`，二分类 无／有）先判；输入＝`上一轮她的话 + '\n' + 本句`
 *   （`chars()` 去空白 ⇒ 换行不进特征，边界按训练侧同一口径合并）；
 * - 判「无」⇒ `implicature:false`、`resolvedBy:'literal'`、`act` ＝ 字面行为（与改前逐位相同）；
 * - 判「有」⇒ `implicature:true`、`resolvedBy:'implicature'`，**`act` 仍是字面行为**：
 *   真意行为**不猜**（`models.trueAct` 不参与任何计算，`_unused`），底下是什么交给感受层用极性去读
 *   （`core/act-feel.ts:readingOf(…, { implicature:true })` 取 `act-readings.json:_implicature`）；
 * - **不给上下文（`undefined`／空串）或缺 A 那一格模型 ⇒ 按「无」处理**（负控制：与改前逐字相同；`note` 点名原因）。
 *
 * 抛错口径与 `judgeAct` 一致：空句／数据件缺项／模型类名不符 ⇒ 真抛（不按「平」顶、不静默回退）。
 */
export function judgeActWithContext(sentence, prevHerWords, data) {
    const literal = judgeAct(sentence, data);
    const judge = requireActData(data).judge;
    const implicatureModel = judge.models.implicature;
    if (typeof prevHerWords !== 'string' || prevHerWords.trim().length === 0) {
        return {
            literal, act: literal.act, implicature: false, resolvedBy: 'literal',
            note: '缺上一轮她的话（previousHerWords 未给／空串）⇒ 按「无」处理，只跑字面判定',
        };
    }
    if (implicatureModel === undefined) {
        return {
            literal, act: literal.act, implicature: false, resolvedBy: 'literal',
            note: 'app/data/act-judge-model.json 缺 models.implicature ⇒ 按「无」处理，只跑字面判定（与改前逐字相同）',
        };
    }
    checkedLabels(implicatureModel, IMPLICATURE_IDS, '行为判定：models.implicature.classes');
    const feats = featuresOf(`${prevHerWords}\n${sentence}`, data);
    const has = score(implicatureModel, feats).label;
    if (!IMPLICATURE_IDS.includes(has)) {
        throw new Error(`行为判定：model.implicature 产出非法标签「${has}」（合法：${IMPLICATURE_IDS.join('／')}）`);
    }
    if (has === '无')
        return { literal, act: literal.act, implicature: false, resolvedBy: 'literal' };
    // 判「有」：**只换读法，不换行为**。这里不查 `models.trueAct`（本单不猜真意行为）。
    return { literal, act: literal.act, implicature: true, resolvedBy: 'implicature' };
}
/**
 * **矩阵行原样**（`act-weights.json:acts[act]`；**未乘**力度／确定性系数）。
 * 〔H233·单 A〕s5 读数要「行为三元组＋矩阵行＋推动量」写在同一处；行与推动量必须同一个来源，
 * 故把查表单独开口，`pushOfAct` 也走同一出口（不另算第二份）。
 */
export function matrixRowOf(act, data) {
    const weights = requireActData(data).weights;
    const row = weights.acts[act];
    if (row === undefined)
        throw new Error(`act-weights 缺行为行「${act}」`);
    return row;
}
/** 两条系数（读数用；与 `pushOfAct` 同一出口取数，缺项同样抛错点名）。 */
export function factorsOf(act, data) {
    const weights = requireActData(data).weights;
    const f = weights.forceFactor[act.force];
    const c = weights.certaintyFactor[act.certainty];
    if (typeof f !== 'number')
        throw new Error(`act-weights 缺力度系数「${act.force}」`);
    if (typeof c !== 'number')
        throw new Error(`act-weights 缺确定性系数「${act.certainty}」`);
    return { forceFactor: f, certaintyFactor: c };
}
/** 行为 ⇒ 推动量（矩阵查表 × 力度系数 × 确定性系数）。 */
export function pushOfAct(act, data) {
    const row = matrixRowOf(act.act, data);
    const { forceFactor: f, certaintyFactor: c } = factorsOf(act, data);
    const push = {};
    for (const [dim, w] of Object.entries(row))
        push[dim] = w * f * c;
    return { act, push };
}
/** 一步到位：句子 ⇒ 行为 ＋ 推动量。 */
export function actDeltaOf(sentence, data) {
    return pushOfAct(judgeAct(sentence, data), data);
}
/*
 * 〔H262〕**翻旧账旁路已删**（`REHASH_CLUES`／`RehashMark`／`rehashOf`）。
 * 所有者裁定：翻旧账由模型自己检索（记忆侧的事），软件不负责——
 * 所以这里不再有「句中出现上次／上回／还记得… ⇒ 另加一笔」的判据表，也不再有标记出口。
 */
//# sourceMappingURL=act-judge.js.map