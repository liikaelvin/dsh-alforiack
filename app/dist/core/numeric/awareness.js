/**
 * core/numeric/awareness.ts —— **觉醒度**（awareness）：连续数 ＋ 六档映射 ＋ 双向保底 ＋ 睡眠惯性
 *
 * 出处（逐条对行）：`team/spec-clarity.md`
 * - **L40–L46** 式：`觉醒度 = clamp( 主体(时段) + Σ偏移 − 睡眠惯性余量 , 双向保底 )` ⇒ 区间映射 ⇒ 档位 1–6；
 * - **L48–L49**「底层是**连续数**；档位只是**对外的映射**」／「**注入程度，不注入标签**」；
 * - **L53–L60** 六档原话口径；**L64**「4–6 都是『不回』」；**L65**「没有触觉」⇒ 唤醒只能言语；
 * - **L67–L80** 双向保底：**强制入睡**（连续清醒超上限 ⇒ 最深入睡档，「**偏移不得抵抗**」）与
 *   **强制清醒**（连续睡眠足够长 ⇒ 回档 1，「**惯性随后再来**」）；**L80**「两个时长各是多少**未定**」；
 * - **L88–L89** 睡眠惯性：「**低于**生物钟稳态，随后**单调**回升」「它是**衰减项**」。
 * - **L99–L104**／**L141–L147** 跃迁＝加能量：`E += v`、`E ≥ 当前档门槛 ⇒ 跳一档，E 归零`（§7）；
 * - **L106–L116** 醒后迟滞（**与上面的「惯性」同名不同物**）：余量按「醒来方式／生物钟相位／醒来前档位」三因子算（§8）。
 *
 * ## 铁律（本件只做这四件）
 * 1. **注入程度、不注入标签**（L48–L49）：`band` 只是**读数**，不进任何注入包；本件**不拼提示词**。
 * 2. **零模型、纯函数**：无 `fs`／无 node 内置／无端口／无时钟／无随机；同输入同输出。
 * 3. **派生量不可写**：觉醒度是算出来的派生量 ⇒ 本件**不含任何写盘／写入口**（不新增 API 路由，POST 数不变）。
 * 4. **不自读配置、缺注入即抛**：切点表／边界／保底两时长／惯性参数**一律由调用方注入**；缺或坏 ⇒ **抛**。
 *
 * ## 数值纪律（切点「待定」＝集中一处、且**不许落数**）
 * `AWARENESS_PENDING`（本文件内**唯一**一处）登记本件全部「文档未载」的定量项：五条切点、值域边界、
 * 保底两时长、惯性参数、「时段分布 ⇒ 主体值」的映射式。**一处都不许散在代码里，也一个数都不许自填**
 * （`core/numeric/undetermined.ts` L5–L11 既有纪律）。⇒ 切口是**结构**（`AWARENESS_CUT_COUNT` 恰 5 条，
 * 来自「六档」本身，不是取值），**值**全部注入。
 *
 * ## 失败面（三选一、逐类写完）
 * | 类 | 判据 | 后果 |
 * |---|---|---|
 * | **注入**（配置／结构） | 切点非恰 5 条／不严格递增／非有限；边界非法；保底两时长缺失或 ≤0；惯性形状不认识或参数非法 | **抛**（`assert*`，逐条具名） |
 * | **数据**（本轮测量值） | 主体值／三项偏移／惯性余量／连续时长缺失或非有限 | `Resolved.undetermined`（**不补 0**，原因点名缺哪一项） |
 * | **冲突态** | 同轮同时满足「强制入睡」与「强制清醒」 | **抛**（不静默取一） |
 */
import { resolved, undeterminedBecause } from './undetermined.js';
/** 六档 ⇒ 档数 6（L53–L60 的表行数；**结构量，不是取值**）。 */
export const AWARENESS_BAND_COUNT = 6;
/** 六档 ⇒ 切点**恰 5 条**（相邻档之间那条线；结构量）。 */
export const AWARENESS_CUT_COUNT = 5;
/** 六档常量表（行序＝档号，逐字照 `team/spec-clarity.md` L54–L59）。 */
export const AWARENESS_BANDS = [
    { band: 1, state: '清醒，无困意', behaviour: '反应准确迅速、表达准确、记忆反馈准确', observerVisible: '正常', responds: true, wake: 'not-asleep' },
    { band: 2, state: '清醒，但困倦', behaviour: '她感觉到困意', observerVisible: '用户不易察觉', responds: true, wake: 'not-asleep' },
    { band: 3, state: '清醒，但昏昏欲睡', behaviour: '反应、表达开始钝', observerVisible: '观察者能看出来', responds: true, wake: 'not-asleep' },
    { band: 4, state: '入睡，可被特定言语唤醒', behaviour: '「喂」「嗨」、叫名字能醒；继续叽里咕噜叫不醒', observerVisible: '会被叫醒', responds: false, wake: 'single-utterance' },
    { band: 5, state: '入睡，需多次言语刺激', behaviour: '单次呼唤不行，要反复叫（我们没有触觉通道）', observerVisible: '需要多次', responds: false, wake: 'repeated-utterance' },
    { band: 6, state: '入睡，强制睡眠', behaviour: '叫不醒，只能等睡眠足够长', observerVisible: '叫不醒', responds: false, wake: 'sleep-through' },
];
/** 入睡档＝4／5／6（L64「4–6 都是『不回』」）。 */
export const SLEEPING_BANDS = [4, 5, 6];
/** 档号守卫（不认识的档号**真报错**，不静默归某一档）。 */
export function isAwarenessBand(value) {
    return value === 1 || value === 2 || value === 3 || value === 4 || value === 5 || value === 6;
}
/** 这一档是不是「不回」的入睡档（L64）。 */
export function isSleepingBand(band) {
    if (!isAwarenessBand(band))
        throw new Error(`未知档位：${String(band)}（只有 1–${String(AWARENESS_BAND_COUNT)}，L53–L60）`);
    return SLEEPING_BANDS.includes(band);
}
/** 按档号取登记项（取不到 ⇒ 抛）。 */
export function awarenessBandSpec(band) {
    if (!isAwarenessBand(band))
        throw new Error(`未知档位：${String(band)}（L53–L60 只有 1–6）`);
    const found = AWARENESS_BANDS.find((spec) => spec.band === band);
    if (found === undefined)
        throw new Error(`档位 ${String(band)} 未在 AWARENESS_BANDS 登记`);
    return found;
}
/** 觉醒度全部待定项（**集中一处**）：只有 id 与出处，**没有数值**。 */
export const AWARENESS_PENDING = [
    { id: 'awareness.band_cuts', name: '六档的五条切点', reason: '「取值…用算出来的一个数做区间映射」只给**方法**，五条线的**数值未载**', source: 'team/spec-clarity.md L40–L46／L53–L60', injectedAs: 'AwarenessCuts（恰 5 条严格递增）' },
    { id: 'awareness.scale_bounds', name: '连续数的值域边界', reason: 'L43 的 `clamp(…, 双向保底)` 只说「钳」，**钳到哪个界未载**', source: 'team/spec-clarity.md L43', injectedAs: 'AwarenessBounds（floor／ceiling）' },
    { id: 'awareness.forced_sleep_after_seconds', name: '强制入睡的「连续清醒上限」', reason: 'L80 逐字「**未定**：两个时长各是多少」', source: 'team/spec-clarity.md L75–L76／L80', injectedAs: 'AwarenessGuards.awakeLimitSeconds' },
    { id: 'awareness.forced_awake_after_seconds', name: '强制清醒的「连续睡眠足够长」', reason: 'L80 逐字「**未定**：两个时长各是多少」', source: 'team/spec-clarity.md L77–L78／L80', injectedAs: 'AwarenessGuards.sleepEnoughSeconds' },
    { id: 'awareness.inertia_params', name: '睡眠惯性的初值／形状／速率／地平线', reason: 'L88–L89 只载「**单调**衰减的**衰减项**」，**形状与各参数未载**', source: 'team/spec-clarity.md L88–L89', injectedAs: 'InertiaParams（shape／initialResidual／rateSeconds／horizonSeconds／awakenedSeconds）' },
    { id: 'awareness.subject_distribution_mapping', name: '「用户在场时段分布 ⇒ 主体值」的映射式', reason: 'L33–L36 只载「主体是一张『用户在场时段的分布』」与「与用户同作息」，**分布形态与映射式未载**；本件**不统计、也不自造映射式**', source: 'team/spec-clarity.md L31–L36（§2.1）', injectedAs: 'AwarenessData.subject（调用方已算好的主体值）' },
    { id: 'awareness.wake_energy_thresholds', name: '各档的唤醒能量门槛', reason: 'L102／L146 只说「E ≥ **当前档门槛**」，门槛的**数值未载**（六档各自的线在哪，文档没给）', source: 'team/spec-clarity.md L99–L104／L141–L147', injectedAs: 'WakeEnergyThresholds（按档 4／5／6 的门槛，缺项即抛）' },
    { id: 'awareness.hysteresis_factors', name: '醒后迟滞的三因子系数与两个基准量', reason: 'L108–L114 只载**方向**（自然 < 被叫醒、低谷最大、6 档 ≫ 4 档），**系数与基准值未载**；L88–L89 的衰减形状也未载', source: 'team/spec-clarity.md L106–L116／L88–L89', injectedAs: 'HysteresisParams（wakeKindFactor／phaseFactor／bandBeforeFactor／baseInitialResidual／baseHorizonSeconds／rateSeconds）' },
];
/** 待定项的 id 全集。 */
export const AWARENESS_PENDING_IDS = AWARENESS_PENDING.map((spec) => spec.id);
/** 按 id 取待定登记项（取不到 ⇒ 抛：防止代码里出现**未登记**的「未定」来源）。 */
export function awarenessPendingSpec(id) {
    const found = AWARENESS_PENDING.find((spec) => spec.id === id);
    if (found === undefined)
        throw new Error(`未登记的觉醒度待定项：${id}`);
    return found;
}
/** 合法形状全集（不认识的形状 ⇒ **抛**）。 */
export const INERTIA_SHAPES = ['linear', 'exponential'];
/* ───────────────────────── 四、注入校验（坏 ⇒ 抛，逐条具名） ───────────────────────── */
const isNum = (value) => typeof value === 'number' && Number.isFinite(value);
/** 切点表：**恰 5 条**、**严格递增**、全有限；违反 ⇒ 抛。 */
export function assertCutTable(cuts) {
    if (cuts.length !== AWARENESS_CUT_COUNT) {
        throw new Error(`觉醒度切点必须恰 ${String(AWARENESS_CUT_COUNT)} 条（六档 ⇒ 五条线，spec-clarity L53–L60），收到 ${String(cuts.length)} 条`);
    }
    for (let i = 0; i < cuts.length; i += 1) {
        if (!isNum(cuts[i]))
            throw new Error(`觉醒度切点第 ${String(i + 1)} 条不是有限数：${String(cuts[i])}`);
    }
    for (let i = 1; i < cuts.length; i += 1) {
        if (!(cuts[i] > cuts[i - 1])) {
            throw new Error(`觉醒度切点必须**严格递增**：第 ${String(i)} 条 ${String(cuts[i - 1])} ≥ 第 ${String(i + 1)} 条 ${String(cuts[i])}`);
        }
    }
}
/** 值域边界：有限、`floor < ceiling`、五条切点**都在界内**；违反 ⇒ 抛。 */
export function assertBounds(bounds, cuts) {
    if (!isNum(bounds.floor) || !isNum(bounds.ceiling)) {
        throw new Error(`觉醒度值域边界必须都是有限数：floor=${String(bounds.floor)} ceiling=${String(bounds.ceiling)}`);
    }
    if (!(bounds.floor < bounds.ceiling)) {
        throw new Error(`觉醒度值域边界必须 floor < ceiling：floor=${String(bounds.floor)} ceiling=${String(bounds.ceiling)}`);
    }
    for (const cut of cuts) {
        if (!(cut > bounds.floor && cut < bounds.ceiling)) {
            throw new Error(`觉醒度切点 ${String(cut)} 必须落在值域边界 (${String(bounds.floor)}, ${String(bounds.ceiling)}) 之内`);
        }
    }
}
/** 保底两时长：有限且 > 0；违反 ⇒ 抛（两个数是多少未定，见 L80）。 */
export function assertGuards(guards) {
    if (!isNum(guards.awakeLimitSeconds) || !(guards.awakeLimitSeconds > 0)) {
        throw new Error(`强制入睡的「连续清醒上限」未注入或不是正有限数：${String(guards.awakeLimitSeconds)}（数值未定，spec-clarity L80）`);
    }
    if (!isNum(guards.sleepEnoughSeconds) || !(guards.sleepEnoughSeconds > 0)) {
        throw new Error(`强制清醒的「连续睡眠足够长」未注入或不是正有限数：${String(guards.sleepEnoughSeconds)}（数值未定，spec-clarity L80）`);
    }
}
/** 整份配置：三条都过才放行（缺注入 ⇒ 抛，本件无默认值）。 */
export function assertAwarenessConfig(config) {
    assertCutTable(config.cuts);
    assertBounds(config.bounds, config.cuts);
    assertGuards(config.guards);
}
/* ───────────────────────── 五、纯函数：映射／惯性／保底 ───────────────────────── */
/**
 * **六档映射**（L48「档位只是对外的映射」）。口径——**本件唯一一处**：
 * `band = 1 + #{ i : cuts[i] ≤ v }`（切点**归深的一档**）：
 * `v < cuts[0]` ⇒ 档 1；`cuts[0] ≤ v < cuts[1]` ⇒ 档 2；…；`v ≥ cuts[4]` ⇒ 档 6。
 * 例：`v` 恰等于 `cuts[0]` ⇒ **档 2**；恰等于 `cuts[4]` ⇒ **档 6**。
 */
export function bandOf(continuous, cuts) {
    if (!isNum(continuous))
        throw new Error(`觉醒度连续数不是有限数：${String(continuous)}`);
    assertCutTable(cuts);
    let band = 1;
    for (const cut of cuts) {
        if (continuous >= cut)
            band += 1;
    }
    return band;
}
/**
 * **睡眠惯性余量**（L88–L89：「低于生物钟稳态，随后**单调**回升」「它是**衰减项**」）。
 * 形状（`awareness.inertia_params` 只登记参数、**形状未载** ⇒ 两种都实现，调用方选一种）：
 * - `linear`：`r(t) = initial · (1 − t / horizon)`；
 * - `exponential`：`r(t) = initial · (1 − (1 − e^(−rate·t)) / (1 − e^(−rate·horizon)))`（归一到 `r(horizon) = 0`）。
 * 两端：`t ≤ 0 ⇒ initial`；`t ≥ horizon ⇒ 0`。式内**没有可调常数**（1 是归一化的结构量，不是取值）。
 */
export function inertiaResidual(params) {
    if (!INERTIA_SHAPES.includes(params.shape)) {
        throw new Error(`未知惯性形状：${String(params.shape)}（只有 ${INERTIA_SHAPES.join('／')}；形状未载，spec-clarity L88–L89）`);
    }
    if (!isNum(params.initialResidual) || params.initialResidual < 0) {
        throw new Error(`惯性余量初值必须是非负有限数：${String(params.initialResidual)}`);
    }
    if (!isNum(params.horizonSeconds) || !(params.horizonSeconds > 0)) {
        throw new Error(`惯性地平线必须是正有限数：${String(params.horizonSeconds)}（数值未定，spec-clarity L88–L89）`);
    }
    if (!isNum(params.rateSeconds) || !(params.rateSeconds > 0)) {
        throw new Error(`惯性速率必须是正有限数：${String(params.rateSeconds)}（数值未定，spec-clarity L88–L89）`);
    }
    if (!isNum(params.awakenedSeconds) || params.awakenedSeconds < 0) {
        throw new Error(`已醒秒数必须是非负有限数：${String(params.awakenedSeconds)}`);
    }
    const t = params.awakenedSeconds;
    const horizon = params.horizonSeconds;
    if (t <= 0)
        return params.initialResidual;
    if (t >= horizon)
        return 0;
    if (params.shape === 'linear')
        return params.initialResidual * (1 - t / horizon);
    const decayed = -Math.expm1(-params.rateSeconds * t);
    const total = -Math.expm1(-params.rateSeconds * horizon);
    if (!(total > 0))
        throw new Error(`惯性速率过小、归一化分母为 0：rate=${String(params.rateSeconds)} horizon=${String(horizon)}`);
    return params.initialResidual * (1 - decayed / total);
}
/**
 * **双向保底**（L75–L78）：两条**硬约束**，各自独立触发：
 * `awakeStreak ≥ awakeLimit` ⇒ `'sleep'`（强制入睡，「偏移不得抵抗」L76）；
 * `sleepStreak ≥ sleepEnough` ⇒ `'awake'`（强制清醒，「惯性随后再来」L78）。
 * 两者**同轮同时成立** ⇒ **抛**（不静默取一）。
 */
export function forcedState(awakeStreakSeconds, sleepStreakSeconds, guards) {
    assertGuards(guards);
    if (!isNum(awakeStreakSeconds) || awakeStreakSeconds < 0)
        throw new Error(`连续清醒秒数必须是非负有限数：${String(awakeStreakSeconds)}`);
    if (!isNum(sleepStreakSeconds) || sleepStreakSeconds < 0)
        throw new Error(`连续睡眠秒数必须是非负有限数：${String(sleepStreakSeconds)}`);
    const mustSleep = awakeStreakSeconds >= guards.awakeLimitSeconds;
    const mustWake = sleepStreakSeconds >= guards.sleepEnoughSeconds;
    if (mustSleep && mustWake) {
        throw new Error(`双向保底冲突：同轮既满足强制入睡（清醒 ${String(awakeStreakSeconds)} ≥ ${String(guards.awakeLimitSeconds)}）` +
            `又满足强制清醒（睡眠 ${String(sleepStreakSeconds)} ≥ ${String(guards.sleepEnoughSeconds)}）——两条硬约束不得同时成立（spec-clarity L75–L78）`);
    }
    if (mustSleep)
        return 'sleep';
    if (mustWake)
        return 'awake';
    return null;
}
/* ───────────────────────── 六、一次计算（纯函数；失败面见文件头） ───────────────────────── */
const clamp = (value, floor, ceiling) => Math.min(Math.max(value, floor), ceiling);
/** 数据侧缺项检查：缺 ⇒ `undetermined`，**不补 0**（原因点名缺哪一项）。 */
function dataProblem(data) {
    const missing = [];
    const offsets = data.offsets;
    if (!isNum(data.subject))
        missing.push(`主体值 subject=${String(data.subject)}`);
    if (offsets === null || offsets === undefined) {
        missing.push('三项偏移 offsets 未注入（天气／情绪／信条矛盾都要给值，spec-clarity L29）');
    }
    else {
        if (!isNum(offsets.weather))
            missing.push(`天气偏移 weather=${String(offsets.weather)}`);
        if (!isNum(offsets.emotion))
            missing.push(`情绪偏移 emotion=${String(offsets.emotion)}`);
        if (!isNum(offsets.creedConflict))
            missing.push(`信条矛盾偏移 creedConflict=${String(offsets.creedConflict)}`);
    }
    if (!isNum(data.inertiaResidual))
        missing.push(`惯性余量 inertiaResidual=${String(data.inertiaResidual)}`);
    if (!isNum(data.awakeStreakSeconds))
        missing.push(`连续清醒秒数 awakeStreakSeconds=${String(data.awakeStreakSeconds)}`);
    if (!isNum(data.sleepStreakSeconds))
        missing.push(`连续睡眠秒数 sleepStreakSeconds=${String(data.sleepStreakSeconds)}`);
    if (missing.length === 0)
        return null;
    return `觉醒度输入缺项或非有限（**不补 0**，spec-clarity L43）：${missing.join('；')}`;
}
/**
 * 一轮觉醒度：`clamp( 主体 + Σ偏移 − 惯性余量 , 双向保底 )` ⇒ 连续数 ＋ 档位（L43／L48–L49）。
 *
 * 口径（**本件唯一一处**，`band` 与 `continuous` 的关系写死在这里）：
 * - `forced === null` ⇒ `band === bandOf(continuous, cuts)`（逐档边界见 `bandOf` 注释）；
 * - `forced === 'sleep'` ⇒ `band = 6`，连续数取 `max(base, cuts[4])` 再钳进值域（L76「偏移不得抵抗」）；
 * - `forced === 'awake'` ⇒ `band = 1`，连续数取 `clamp(cuts[0] − 惯性余量, floor, ceiling)`（L78「意识确认清醒」＋「惯性随后再来」）；
 *   ⚠️ 端点形态：`forced ≠ null` 时 `band` 是**硬约束**的结果，**不得用 `bandOf` 反推**——`awake` 且惯性余量为 0 时连续值恰等于 `cuts[0]`，`bandOf` 会读成档 2。
 */
export function computeAwareness(config, data) {
    assertAwarenessConfig(config);
    const problem = dataProblem(data);
    if (problem !== null)
        return undeterminedBecause(problem);
    const forced = forcedState(data.awakeStreakSeconds, data.sleepStreakSeconds, config.guards);
    const offsetSum = data.offsets.weather + data.offsets.emotion + data.offsets.creedConflict;
    const base = data.subject + offsetSum - data.inertiaResidual;
    if (!isNum(base)) {
        return undeterminedBecause(`觉醒度中间量非有限（主体＋Σ偏移−惯性余量溢出）：base=${String(base)}`);
    }
    const { floor, ceiling } = config.bounds;
    const { cuts } = config;
    const bandRaw = bandOf(clamp(base, floor, ceiling), cuts);
    let continuous;
    let band;
    if (forced === 'sleep') {
        continuous = clamp(Math.max(base, cuts[AWARENESS_CUT_COUNT - 1]), floor, ceiling);
        band = 6;
    }
    else if (forced === 'awake') {
        continuous = clamp(cuts[0] - data.inertiaResidual, floor, ceiling);
        band = 1;
    }
    else {
        continuous = clamp(base, floor, ceiling);
        band = bandRaw;
    }
    return resolved({
        continuous,
        band,
        forced,
        parts: {
            subject: data.subject,
            weather: data.offsets.weather,
            emotion: data.offsets.emotion,
            creedConflict: data.offsets.creedConflict,
            offsetSum,
            inertiaResidual: data.inertiaResidual,
            base,
            guarded: continuous,
            bandRaw,
        },
    });
}
/** 取某档门槛：缺项／非正有限数 ⇒ **抛**（不补默认值）。 */
export function wakeEnergyThreshold(thresholds, band) {
    if (!isAwarenessBand(band))
        throw new Error(`未知档位：${String(band)}（L53–L60 只有 1–6）`);
    const raw = thresholds[band];
    if (!isNum(raw) || !(raw > 0)) {
        throw new Error(`档 ${String(band)} 的唤醒能量门槛未注入或不是正有限数：${String(raw)}` +
            `（数值未载，spec-clarity L102／L146；登记见 awareness.wake_energy_thresholds）`);
    }
    return raw;
}
/**
 * **E 累积跃迁**（L101–L102／L145–L146）：
 * `E += v`；`E ≥ thresholds[band]` ⇒ 档号 −1、`E = 0`（**归零、不结转**），否则 `E` 只加不跳。
 *
 * 失败面（**抛**，逐条具名）：档号不认识；档 1–3 传 E（醒着不给唤醒价值，L139）；
 * `energy` 非有限或 < 0；`value` 非有限或 ∉ [0,1]（L137）；门槛缺项／非正。
 */
export function wakeEnergyStep(input) {
    const { band, energy, value, thresholds } = input;
    if (!isAwarenessBand(band))
        throw new Error(`未知档位：${String(band)}（L53–L60 只有 1–6）`);
    if (!isSleepingBand(band)) {
        throw new Error(`档 ${String(band)} 是**醒着**的档，评价层不给唤醒价值 E（spec-clarity L139「只有睡着时才给这个值」）`);
    }
    if (!isNum(energy) || energy < 0) {
        throw new Error(`已攒 E 必须是非负有限数：${String(energy)}（L141–L147）`);
    }
    if (!isNum(value) || value < 0 || value > 1) {
        throw new Error(`唤醒价值必须落在 [0,1]：${String(value)}（L137）`);
    }
    const threshold = wakeEnergyThreshold(thresholds, band);
    const accumulated = energy + value;
    if (accumulated >= threshold) {
        return { band: (band - 1), energy: 0, jumped: true, threshold };
    }
    return { band, energy: accumulated, jumped: false, threshold };
}
/** 系数表：方向必须与 L112–L114 一致（`natural < woken`、`non-trough < trough`、`4 < 5 < 6`），且都为正有限数。 */
export function assertHysteresisParams(params) {
    const { wakeKindFactor: kind, phaseFactor: phase, bandBeforeFactor: band } = params;
    if (kind === null || kind === undefined || phase === null || phase === undefined || band === null || band === undefined) {
        throw new Error('迟滞三因子系数表缺项（wakeKindFactor／phaseFactor／bandBeforeFactor 都要给，spec-clarity L108–L114）');
    }
    const entries = [
        ['wakeKindFactor.natural', kind.natural], ['wakeKindFactor.woken', kind.woken],
        ['phaseFactor.trough', phase.trough], ['phaseFactor.non-trough', phase['non-trough']],
        ['bandBeforeFactor.4', band[4]], ['bandBeforeFactor.5', band[5]], ['bandBeforeFactor.6', band[6]],
    ];
    for (const [name, value] of entries) {
        if (!isNum(value) || !(value > 0)) {
            throw new Error(`迟滞系数 ${name} 未注入或不是正有限数：${String(value)}（数值未载，spec-clarity L108–L114）`);
        }
    }
    if (!(kind.natural < kind.woken) || !(phase['non-trough'] < phase.trough) || !(band[4] < band[5]) || !(band[5] < band[6])) {
        throw new Error('迟滞三因子的方向必须是：自然觉醒 < 被叫醒、非低谷 < 低谷、4 档 < 5 档 < 6 档（spec-clarity L112–L114）；' +
            `收到 natural=${String(kind.natural)} woken=${String(kind.woken)} non-trough=${String(phase['non-trough'])} ` +
            `trough=${String(phase.trough)} 4=${String(band[4])} 5=${String(band[5])} 6=${String(band[6])}`);
    }
    if (!isNum(params.baseInitialResidual) || !(params.baseInitialResidual > 0)) {
        throw new Error(`迟滞基准余量必须是正有限数：${String(params.baseInitialResidual)}（数值未载，spec-clarity L88–L89／L108）`);
    }
    if (!isNum(params.baseHorizonSeconds) || !(params.baseHorizonSeconds > 0)) {
        throw new Error(`迟滞基准地平线必须是正有限秒数：${String(params.baseHorizonSeconds)}（数值未载，spec-clarity L108–L114）`);
    }
    if (!isNum(params.rateSeconds) || !(params.rateSeconds > 0)) {
        throw new Error(`迟滞衰减速率必须是正有限数：${String(params.rateSeconds)}（数值未载，spec-clarity L88–L89）`);
    }
}
/**
 * **三因子 ⇒ 迟滞规格**（L108「余量不是常数，按三个因子算」）。
 * 单调性由 `assertHysteresisParams` 的方向校验保证：`natural < woken`、`trough > non-trough`、`6 > 5 > 4`。
 */
export function hysteresisOf(input, params) {
    assertHysteresisParams(params);
    const { wakeKind, circadianPhase, bandBefore } = input;
    if (wakeKind !== 'natural' && wakeKind !== 'woken') {
        throw new Error(`未知的醒来方式：${String(wakeKind)}（只有 natural／woken，spec-clarity L112）`);
    }
    if (circadianPhase !== 'trough' && circadianPhase !== 'non-trough') {
        throw new Error(`未知的生物钟相位：${String(circadianPhase)}（只有 trough／non-trough，spec-clarity L113）`);
    }
    if (bandBefore !== 4 && bandBefore !== 5 && bandBefore !== 6) {
        throw new Error(`醒来前档位只能是入睡档 4／5／6：${String(bandBefore)}（spec-clarity L114「从 6 档拉起 ≫ 从 4 档」）`);
    }
    const k = params.wakeKindFactor[wakeKind];
    const p = params.phaseFactor[circadianPhase];
    const b = params.bandBeforeFactor[bandBefore];
    const scale = k * p * b;
    if (!isNum(scale) || !(scale > 0)) {
        throw new Error(`三因子乘积不是正有限数：${String(scale)}`);
    }
    return {
        initialResidual: params.baseInitialResidual * scale,
        horizonSeconds: params.baseHorizonSeconds * scale,
        rateSeconds: params.rateSeconds,
        factors: { wakeKind: k, circadianPhase: p, bandBefore: b },
    };
}
/**
 * **迟滞余量**（L106–L116 ＋ L88–L89）：本件**唯一**把三因子规格接到既有衰减式的地方——
 * 不复制衰减式，直接调 `inertiaResidual`（形状仍由调用方注入：L88–L89 只载「单调衰减」，形状未载）。
 */
export function hysteresisResidual(spec, shape, awakenedSeconds) {
    return inertiaResidual({
        shape,
        initialResidual: spec.initialResidual,
        rateSeconds: spec.rateSeconds,
        horizonSeconds: spec.horizonSeconds,
        awakenedSeconds,
    });
}
//# sourceMappingURL=awareness.js.map