/**
 * adapters/entry-pipeline.ts —— **三入口接 `runPipeline` 的唯一组装点**（U5；`team/PIPE-CHECK.md` §二 1→16）
 *
 * 分工：`core/pipeline.ts`（U1）只编排、不取数；本件只把**入口手里已有的真值**搬进 `PipelineSnapshot`，
 * **不算任何式子、不发明数值、不补默认值**。
 *
 * 入口自动搬的两样（`turn-feed.ts` 已经有来源）：
 * - `world`：世界两维（会话／状态文件）＋种子（调用方给）＋天气权重（缺省＝资产常数）⇒ 段 12；
 * - `window`：窗口轮数（调用方给）＋情绪逐维（状态文件）⇒ 现 `runPipeline` **无对应段**，喂进去只作承载。
 *
 * 产品侧**暂无来源**、只由调用方直通的段输入（`body.pipeline`／`--pipeline` ／mobile 同名字段）：
 * 滑档项、编译七步、派生槽位、世界观察、**评价六维**（八步第 1 步＝[模型]：给了 `deps.appraisal.llm`
 * ⇒ 段 5 每轮由模型重算，不再靠直通；直通只在没接模型时生效）、**情绪静息／区间／速率／β／k**、
 * 记忆写三输入、检索库与配置、日记库、飞升三闸门。**没给就不带** ⇒ 那一段在 `readings` 里记
 * `{status:'missing', missing:[缺哪项]}`（缺即 fail-closed 的取舍属 U6，本件不裁）。
 * ⚠️ `deps.appraisal` 的**评价模型端口由入口调用方给**（`runSnapshotTurn` 的 deps 一路传下来）；
 * 不给 ⇒ 段 5 沿用快照 `appraisal`（旧路），不抛也不补。
 */
import { runPipeline } from '../core/pipeline.js';
import { readVadLoads } from './vad-loads.js';
// 〔R03〕情绪十维入参的装配：算式与维表只在 `core/emotion10.ts`（本件只搬值、只补一处有出处的初值）。
import { EMOTION10, EMOTION10_PERSISTENT, LEVEL_RANGE, PULLED } from '../core/emotion10.js';
// 〔R03〕拉动系数＝已批表唯一来源（与 `preset-feed` 的 `emotion.gain` 同一份文件、同一个标量）。
import { APPROVED_STAGE3_FILE, approvedValues } from './snapshot-params.js';
// 〔R02〕`act` 档（判行 → 矩阵 → 人格/关系增益）的数据件：**入口侧一次性装载**（`core/pipeline.ts` 纪律「main 侧不读文件」）。
import { loadActData } from '../core/init/act-data.js';
// 〔DECISIONS #81〕原来这里还装「自我行为」推动量的数据件；工作块摘出后那一路已删。
// 〔H258〕静息成长染色：算式在纯函数模块（零 I/O），本件只做**装配**（把表＋初值＋感情当前值合起来算一轮）。
import { driftOf } from '../core/resting-drift.js';
// 〔R113〕调制生效面的读数（`modulationLoadOf`＋段类型；本件只读 `s5.tuning`、不算数）。
import { modulationLoadOf } from '../core/numeric/modulation.js';
// `w-entry`：入口三步的后两步（结算／判断／交付）——**本段不 import 任何 Llm 端口**；真开口那一次调用在 `proactive-open.ts`。
import { existsSync, readFileSync } from 'node:fs';
import { settle } from '../core/refresh.js';
import { parseRefreshConfig, REFRESH_CONFIG_FILE } from '../core/refresh-config.js';
import { shouldInitiate } from '../core/proactive.js';
import { readSnapshotRaw, SNAPSHOT_FILE } from '../core/snapshot.js';
import { readDerivedSnapshot } from '../core/derive/derived-read.js';
import { proactiveAxesOfSnapshot, readRateMemory } from './proactive-refresh.js';
/** 段输入键（逐字＝`PipelineSnapshot` 里 `TurnInput` 之外的专用字段）。
 *  `worldAnchor`（她的创生日）与 `modulationAmplitude`（一档＝多少）**仓内无来源** ⇒ 只由调用方显式给；
 *  缺 ⇒ 对应段记 missing／只产档不落值（本件不补默认值，S5 注意接进回合）。 */
export const PIPELINE_BLOCK_KEYS = [
    'slide', 'compile', 'derived', 'observation', 'appraisal', 'emotion', 'coefficients',
    'memory', 'retrieval', 'recall', 'diary', 'ascension', 'worldAnchor', 'modulationAmplitude',
];
/** `pipeline` 直通允许的键＝段专用块 ＋ `TurnInput` 里那几样可选入参 ＋ `percept`（世界形状由 `feed` 给，不直通）。
 *  **不是**新口径，只是搬运口：产品侧暂无来源的段输入由调用方经它显式给（缺即该段 missing）。
 *  〔R62〕加 `windowStat`：窗口判定 ⇒ 逐感情维的「窗口统计值」（§9.3 偏移量腿的输入）。这一格
 *  `core/pipeline.ts:499` 早就有、`segments/steps.ts` 也早就在消费者席上，但**产品侧一直没人供给**
 *  ⇒ 偏移量腿从未跑过（R54 报红的那一格）。本件只把搬运口打开，值由 `/turn` 装配侧算好交进来。
 *  〔R110·B-37／E-1〕加 `affectionSettle`：沉淀层给的感情六维落点偏移（`base → base + settle_d`）。
 *  同样只开搬运口：值由 `/turn` 装配侧用**本轮 `roundAt`**算好（`sediment-wire.ts:sedimentWireOf`），
 *  缺件（窗口／settle-map／端点）时那一格**不传**（s7 记「没给」，不按 0 顶）。 */
export const PIPELINE_INPUT_KEYS = [...PIPELINE_BLOCK_KEYS, 'percept', 'forgetting', 'expression', 'affection', 'windowStat', 'affectionSettle'];
let actDataCache;
/**
 * **〔R02〕`act` 档数据件的装载口（入口侧，懒加载一次）**：`core/init/act-data.ts:loadActData(root)` 读
 * `app/data/act-judge-model.json`／`act-weights.json`／`act-persona.json`／`act-relation.json`／`parameters.json`
 * ＋〔H263〕`act-readings.json`，装载时跑形状校验（缺键／越界／`zero` 不等于基线 ⇒ 抛，不补默认值）。
 *
 * 为什么在这里：`core/pipeline.ts` 的纪律是「main 侧不读文件、只吃对象」，装载属**装配侧**
 * （与 `readVadLoads`／`loadRestingDriftTable`／`refresh-config` 同一先例）。`root` 缺省 `'.'`＝工作区根
 * （数据件按 `<root>/app/data/**` 解析，见 `core/init/act-data.ts:137-139`）——产品 `/turn` 的 cwd 即工作区根。
 *
 * @param root 工作区根（自测／换盘时显式给；不给＝cwd）
 */
export function actDataOf(root = '.') {
    if (actDataCache === undefined)
        actDataCache = loadActData(root);
    return actDataCache;
}
/* ══════════════════════════════════════════════════════════════════════════════════════════════
 * 〔R03〕**情绪十维入参（`PipelineSnapshot.emotion9`）的供给点**
 *
 * 改前：`grep -n emotion9 app/src/adapters/*.ts` ⇒ **0 命中**（只有 `core/pipeline.ts` 的读侧）。
 * ⇒ 产品链上 `core/pipeline.ts:1247` 的 `snap.emotion9` 恒 `undefined` ⇒ s6 记 `missing`（`:1257`）
 * ⇒ `adapters/turn-assembly.ts:turnContextOf` 无 `pushes`／`composed` 可搬 ⇒ 轮末
 * `core/trace-store.ts:264` 的写入校验抛 12 条「缺字段」⇒ `POST /turn` 500（本单实测原文见
 * `_tmp/r03/entry-raw.json`）。下面这一处就是**补上的供给**（入口唯一组装点，与 `entrySnapshot` 同一处）。
 *
 * 每一格的出处（本件**不发明数值**）：
 * - `state.levels` ← 上一轮情绪水平：产品侧＝`snapshot.emotion.current`（`adapters/preset-feed.ts:129-130`
 *   按断面 `character.emotion` 填的**当前值**）；没有 `emotion` 块时退到 `snapshot.state.emotion`（状态文件）。
 *   只取 `EMOTION10_PERSISTENT` **九个持续维**——`emo_surprise` 是瞬时维，不进累积状态（`core/emotion10.ts:51-56`）。
 * - `state.instantSurprise` ＝ `null`：上一轮轮末 `clearInstant` 已清（`core/emotion10.ts:240-242`），不残留。
 * - `coeffs` ← 已批标量 `app/data/approved-values-stage3.json:inertia.push_gain_k`：与
 *   `adapters/preset-feed.ts:119` 放进 `emotion.gain` 的**同一个数、同一份文件**；既有仪器
 *   （`app/scripts/h179`／`h193`／`h207`）的夹具也是这一条。本件不自定系数。
 * - `emo_relief` 的**初值**：`restingOf` 的九维里**没有**它（`app/data/resting-weights.json` 九行：
 *   joy／acceptance／disgust／fear／anger／sadness／approach／distance／surprise），断面因而也没有这一维。
 *   〔R22〕⇒ 按 `app/data/parameters.json` 的 `emo_relief` 条 source 字段现算「既有九维格的中位数」，
 *   **只作动力学占位**（`applyDelta` 要吃 `d_relief` 就得先有"当前值"，否则整轮 500）：
 *   〔R44 订正〕`R44` 起断面 `character.emotion`／`emotionResting` 是**十维**（`core/init/snapshot-emotion.ts:restingTenOf`
 *   把 `emo_relief` 用端点表 baseFallback 补进来）⇒ 下面的占位分支在**新断面**上不再触发；它只为「旧断面（十维里没有这一维）」保留。
 *   **它不是真值**——断面没有这一维＝没有舒缓。渲染侧按断面真值过滤（`expressionStateOfSnapshot` 的
 *   `truthDims` → `prompt-sections.ts` 的 skipped）⇒ 这一格**永远不进提示词**。
 *   改前没有这道过滤 ⇒ 提示词凭空多出「完全放松了」（R22 实测：断面十维无 `emo_relief`，提示词却有第 6 级措辞）。
 * ══════════════════════════════════════════════════════════════════════════════════════════════ */
/** 十维拉动系数的来源（已批标量；与 `preset-feed` 的 `emotion.gain` 同一条）。 */
export const EMOTION_PUSH_COEFF_ID = 'inertia.push_gain_k';
/** 舒缓动力学占位的口径出处：`parameters.json:emo_relief` 的 source 字段（**不是渲染真值**）。 */
export const RELIEF_SEED_FILE = 'app/data/s4-defaults.json';
/** 中位数（偶数个取中间两个的均值；空表 ⇒ `null`，不按 0 顶）。 */
function medianOf(values) {
    if (values.length === 0)
        return null;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = sorted.length / 2;
    return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[Math.floor(mid)];
}
/**
 * 舒缓 `emo_relief` 的**动力学占位**＝`s4-defaults.json` 里既有九维情绪格的中位数
 * （口径出处见上：`parameters.json:emo_relief` 的 source 字段）。
 * ⚠️ 只给 `applyDelta` 当"当前值"，**不当渲染真值**（渲染侧按断面真值过滤，见文件头）。
 * @param file 数据件路径（自测可换；缺省＝仓内真件）
 */
export function reliefSeedOf(file = RELIEF_SEED_FILE) {
    if (!existsSync(file))
        return null;
    const raw = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/u, ''));
    const rows = typeof raw === 'object' && raw !== null && Array.isArray(raw.rows)
        ? raw.rows : [];
    // 「既有九维」＝十维去掉舒缓本身（`emo_surprise` 在列：它是 resting 表里那九维之一）。
    const dims = new Set(EMOTION10.filter((dim) => dim !== 'emo_relief'));
    const cells = [];
    for (const row of rows) {
        if (typeof row.paramId !== 'string' || !dims.has(row.paramId))
            continue;
        if (typeof row.value === 'number' && Number.isFinite(row.value))
            cells.push(row.value);
    }
    const value = medianOf(cells);
    return value === null ? null : { value, cells: cells.length };
}
/**
 * 断面 → `emotion9`（`core/pipeline.ts:452` 的入参）。**给不齐就不给**：
 * 九个持续维里缺一维、或系数缺失 ⇒ 返回 `{ emotion9: undefined, gaps }`，
 * 由 s6 记 missing 并点名（不按 0 顶、不拿静息值顶当前值）。
 *
 * 〔R22〕`emo_relief` 例外：它**不在九个持续维的必给清单里**（`rest` 过滤掉了它），
 * 断面没有它就**整格不给**（改前给中位数当"初值"）⇒ `levels` 里没有这个键 ⇒ 渲染器不渲染、记 skipped。
 */
export function emotion9OfSnapshot(snapshot) {
    const gaps = [];
    const block = snapshot.emotion;
    const current = block?.current ?? snapshot.state?.emotion;
    if (current === undefined)
        return { gaps: ['〔R03〕情绪十维入参：断面既无 emotion.current 也无 state.emotion ⇒ 上轮水平没有来源（不补 0）'] };
    const levels = {};
    const absent = [];
    for (const dim of EMOTION10_PERSISTENT) {
        const value = current[dim];
        if (typeof value !== 'number' || !Number.isFinite(value)) {
            absent.push(dim);
            continue;
        }
        const [low, high] = LEVEL_RANGE;
        if (value < low || value > high) {
            gaps.push(`〔R03〕情绪十维入参：断面「${dim}」=${String(value)} 越出 ${String(low)}–${String(high)} ⇒ 该维不供给（不夹、不改写断面值）`);
            absent.push(dim);
            continue;
        }
        levels[dim] = value;
    }
    // 〔R22〕舒缓：断面没有这一维 ⇒ 动力学仍要一个"当前值"才吃得下 `d_relief` 的推动量，
    // 这里按 parameters.json:emo_relief 的 source 现算中位数当**动力学占位**（不是真值）；
    // 渲染侧按断面真值过滤（truthDims）⇒ 这一格永远不进提示词，读数记 skipped。
    if (levels['emo_relief'] === undefined) {
        const seed = reliefSeedOf();
        if (seed === null)
            gaps.push('〔R03/R22〕情绪十维入参：舒缓无断面值，且算不出动力学占位（不按 0 顶）⇒ 若本轮要推舒缓则整轮缺当前值');
        else {
            levels['emo_relief'] = seed.value;
            gaps.push(`〔R03/R22〕情绪十维入参：舒缓无断面值 ⇒ 动力学占位取 ${String(seed.value)}（s4-defaults 既有九维 ${String(seed.cells)} 格中位数）；**渲染侧按断面真值过滤，不写进提示词**`);
        }
    }
    const rest = absent.filter((dim) => dim !== 'emo_relief');
    if (rest.length > 0) {
        gaps.push(`〔R03〕情绪十维入参缺维：${rest.join('、')}（上轮水平没有来源 ⇒ 不按 0 顶、不拿静息值顶）`);
        return { gaps };
    }
    const approved = approvedValues(APPROVED_STAGE3_FILE);
    const coeff = approved.get(EMOTION_PUSH_COEFF_ID);
    if (coeff === undefined || !Number.isFinite(coeff)) {
        gaps.push(`〔R03〕情绪十维入参：拉动系数缺（${APPROVED_STAGE3_FILE} 无「${EMOTION_PUSH_COEFF_ID}」有限数值）⇒ 不供给（本件不自定系数）`);
        return { gaps };
    }
    const coeffs = Object.fromEntries(PULLED.map((dim) => [dim, coeff]));
    return {
        emotion9: { state: { levels: Object.freeze(levels), instantSurprise: null }, coeffs },
        gaps,
    };
}
/** 把已知键的段输入挑出来（不认识的键 ⇒ 真抛，不静默丢）。 */
export function readPipelineBlocks(raw) {
    if (raw === undefined || raw === null)
        return {};
    if (typeof raw !== 'object' || Array.isArray(raw))
        throw new Error(`pipeline 段输入必须是 JSON 对象（可用键：${PIPELINE_INPUT_KEYS.join('／')}）`);
    const out = {};
    for (const [key, value] of Object.entries(raw)) {
        if (!PIPELINE_INPUT_KEYS.includes(key))
            throw new Error(`pipeline.${key} 不是已知段输入（可用：${PIPELINE_INPUT_KEYS.join('／')}）`);
        out[key] = value;
    }
    return out;
}
/** 派生段的**唯一** VAD 数值来源：调用方显式给的 `vad.loads/resting` 不被覆盖，缺的从单一事实源
 *  `app/data/vad-loads.json` 读（`readVadLoads`，缺文件/字段即抛）。**本件不写死任何数值。** */
export function fillVadInputs(derived) {
    if (derived === undefined)
        return undefined;
    const vad = derived.inputs?.vad ?? {};
    if (vad.loads !== undefined && vad.loads !== null && vad.resting !== undefined && vad.resting !== null)
        return derived;
    const table = readVadLoads();
    const filled = { ...vad, ...(vad.loads === undefined || vad.loads === null ? { loads: table.loads } : {}), ...(vad.resting === undefined || vad.resting === null ? { resting: table.resting } : {}) };
    return { ...derived, inputs: { ...(derived.inputs ?? {}), vad: filled } };
}
/**
 * 入口入参 → 快照：`feed` 里的**世界形状**／窗口补进快照（显式给的不被覆盖）；
 *  `world`（旧「调用方传世界」的那一份）**不再由 `feed` 产出**（W5：形状只有一个来源＝初始化确认写下的 `world` 块）；
 *  派生段的 VAD 负载／基线由本件按 `fillVadInputs` 补齐（派生段在时才读文件）。
 */
export function entrySnapshot(input) {
    const { feed, emotionClass: _emotionClass, ...rest } = input;
    const window = rest.window ?? feed?.window;
    const derived = fillVadInputs(rest.derived);
    const base = {
        ...rest,
        ...(feed?.worldShape === undefined ? {} : { worldShape: feed.worldShape }),
        ...(window === undefined ? {} : { window }),
        ...(derived === undefined ? {} : { derived }),
    };
    // 〔R03〕**情绪十维入参的供给**（改前产品路径上 0 处供给 ⇒ s6 missing ⇒ `/turn` 500，见 `emotion9OfSnapshot` 头注）。
    // 调用方显式给的不被覆盖（既有仪器 `h179`／`h193`／`h207` 仍按自己的夹具走）。
    if (rest.emotion9 !== undefined)
        return base;
    const supplied = emotion9OfSnapshot(base);
    return supplied.emotion9 === undefined ? base : { ...base, emotion9: supplied.emotion9 };
}
/** 〔H254〕把初始化侧的**两份值**装进快照（`emotion.resting`／`affection.resting`）。不给 ⇒ 快照原样（与改前逐字相同）。
 *  给了就必须是「逐维有限数」的记录：空表／非数 ⇒ 抛错点名（不猜、不拿旧值顶）。
 *  ⚠️ 只覆盖 `resting` 位、不动 `current`：静息是人格参数（不变），当前值是状态（会变），两份值语义不同。 */
export function withInitProducts(snapshot, initProducts) {
    if (initProducts === undefined)
        return { snapshot, gaps: [] };
    const gaps = [];
    const numbersOf = (raw, label) => {
        if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
            throw new Error(`[entry-pipeline] initProducts.${label} 应为对象（逐维有限数）`);
        const out = {};
        for (const [id, value] of Object.entries(raw)) {
            if (typeof value !== 'number' || !Number.isFinite(value))
                throw new Error(`[entry-pipeline] initProducts.${label}「${id}」不是有限数：${String(value)}（不猜、不按 0 顶）`);
            out[id] = value;
        }
        if (Object.keys(out).length === 0)
            throw new Error(`[entry-pipeline] initProducts.${label} 为空表（缺项不默认）`);
        return out;
    };
    const resting = numbersOf(initProducts.resting, 'resting');
    const affectionBase = numbersOf(initProducts.affectionBase, 'affectionBase');
    gaps.push(`〔H254〕静息／感情基础：入口按初始化侧产出覆盖快照（静息 ${String(Object.keys(resting).length)} 维、感情基础 ${String(Object.keys(affectionBase).length)} 维；逐维含人格端点表（逐格独立系数 a）修正）`);
    // 快照原本没有 `emotion` 块（入口没经 `preset-feed` 给 current／bounds／decayRate／beta／gain）⇒ **只装 resting**：
    // 段 6 的静息优先级正是 `snap.emotion?.resting`（`core/pipeline.ts:1039`），其余位**不造值**、逐条记缺口。
    const emotion = snapshot.emotion === undefined
        ? { resting }
        : { ...snapshot.emotion, resting };
    if (snapshot.emotion === undefined)
        gaps.push('〔H254〕快照原本没有 `emotion` 块（current／bounds／decayRate／beta／gain 缺）⇒ 只装 resting，其余位不造值');
    const affection = { ...(snapshot.affection ?? {}), resting: affectionBase };
    return {
        snapshot: {
            ...snapshot,
            emotion,
            affection,
        },
        gaps,
    };
}
/**
 * 〔H258〕**把本轮静息染上成长**（装配侧的唯一一处调用 `driftOf`）。
 *
 * 口径（三句）：
 * 1. **初值** ＝ `initProducts.resting`（有）否则 `snapshot.emotion.resting`；**永远不是上一轮的 `rest`**（不无界累积）；
 * 2. **感情基础值** ＝ `initProducts.affectionBase`（有）否则 `snapshot.affection.resting`（入口按断面
 *    `character.affectionBase` 给的那份）；两者都没有 ⇒ **不漂移**并把原因写进 `gaps`（不按 0 顶）；
 * 3. 产出的 `rest` 只覆盖**算得出来**的维，算不出来的维保留初值并在 `gaps` 点名（`driftOf` 的 `gaps`）。
 *
 * 不给 `drift` 入参 ⇒ 快照原样（与改前逐字相同）。空表／非数一律由纯函数抛（本件不兜底）。
 */
export function withRestingDrift(snapshot, initProducts, drift) {
    if (drift === undefined)
        return { snapshot, gaps: [] };
    const gaps = [];
    // 优先级：显式给的初值（装配侧知道的初始化产出）> `initProducts.resting` > 快照里的静息（`preset-feed` 那条腿）。
    // 三档都**不是**上一轮的 `rest`——上一轮染到哪只记在 `character.restingDrift`（留痕），不参与本轮算式。
    const initRest = drift.initRest ?? initProducts?.resting ?? snapshot.emotion?.resting;
    if (initRest === undefined || Object.keys(initRest).length === 0) {
        gaps.push('〔H258〕静息初值未给（`restingDrift.initRest`／`initProducts.resting`／`snapshot.emotion.resting` 都没有）⇒ 本轮不做成长染色；不按 0 顶');
        return { snapshot, gaps };
    }
    const affectionBase = drift.affectionBase ?? initProducts?.affectionBase ?? snapshot.affection?.resting;
    if (affectionBase === undefined || Object.keys(affectionBase).length === 0) {
        gaps.push('〔H258〕感情基础值未给（`restingDrift.affectionBase`／`initProducts.affectionBase`／`snapshot.affection.resting` 都没有）⇒ 算不出「偏离基础值多少」，本轮不做成长染色；不按 0 顶');
        return { snapshot, gaps };
    }
    const result = driftOf(drift.table, drift.affectionCurrent, affectionBase, initRest);
    // 算不出来的维保留初值（不是 0、也不是「无漂移」）——它们已在 `result.gaps` 里逐条点名。
    const resting = { ...initRest, ...result.rest };
    const emotion = snapshot.emotion === undefined
        ? { resting }
        : { ...snapshot.emotion, resting };
    gaps.push(`〔H258〕静息成长染色：本轮静息 ＝ 初值（${String(Object.keys(initRest).length)} 维）＋ 当前漂移（${String(Object.keys(result.rest).length)} 维出值／${String(result.clamped.length)} 格被夹住）`);
    gaps.push(...result.gaps);
    gaps.push(...result.clamped.map((c) => `〔H258〕钳制｜「${c.dim}」初值＋漂移＝${String(c.raw)} 越出 [${String(c.low)}, ${String(c.high)}] ⇒ 夹到 ${String(c.value)}`));
    return { snapshot: { ...snapshot, emotion }, result, gaps };
}
/** 入口唯一实跑点：组装快照 → （H254：装初始化侧两份值）→ （H258：静息成长染色）→ 跑 1→16 → 回交快照与读数（读数两态：有产／缺依据＋缺哪项）。 */
export async function runEntryPipeline(deps, input) {
    const applied = withInitProducts(entrySnapshot(input), deps.initProducts);
    const drifted = withRestingDrift(applied.snapshot, deps.initProducts, deps.restingDrift);
    return {
        snapshot: drifted.snapshot,
        result: await runPipeline(deps, drifted.snapshot),
        initGaps: applied.gaps,
        ...(drifted.result === undefined ? {} : { restingDrift: drifted.result }),
        driftGaps: drifted.gaps,
    };
}
/** 段读数摘要（入口回给调用方；`missing` 原样带出，供 U6 决定缺即拒／缺即见）。 */
export function summarizePipeline(result) {
    return Object.entries(result.readings).map(([segment, reading]) => ({
        segment,
        status: reading.status,
        missing: reading.status === 'missing' ? reading.missing : [],
    }));
}
/**
 * 〔R113〕**调制生效面的读数**（`s5.tuning` 是本轮唯一的调制段；`pipeline.ts:1843` 装配、`modulationLoadOf` 读数）。
 * 改前这一段**只在 `result.readings` 的内存里**：`/turn` 回执只给段名／缺项，`turn-assembly.ts:turnContextOf` 也不搬它
 * ⇒ 幅度缺了没人看见（`modulationAmplitude` 全仓无来源）。这里把它并进回执，缺振幅时读数出现「调制未载（缺振幅）」。
 * 段没产（s5 missing）／段里没有 `tuning` 键 ⇒ `null`（不摆空对象、不冒充「已载」）。
 */
export function modulationReadingOf(result) {
    const s5 = result.readings['s5'];
    if (s5 === undefined || s5.status !== 'produced')
        return null;
    const value = s5.value;
    if (typeof value !== 'object' || value === null)
        return null;
    const tuning = value['tuning'];
    if (typeof tuning !== 'object' || tuning === null)
        return null;
    return modulationLoadOf(tuning);
}
/** 一份可直接回交／打印的段读数（有产几段、缺哪几段、每段缺什么）。 */
export function pipelineReading(result) {
    const segments = summarizePipeline(result);
    return { produced: segments.length - result.missing.length, total: segments.length, missing: result.missing, segments, modulation: modulationReadingOf(result) };
}
/**
 * 〔H39·FA〕**两套结算的分界（登记，不是「已合并」）**——`h39-A.md` §②2 要求「settleAtEntry 与 due-settlement
 * 二选一」。逐条核过后的事实（本件与 `core/modules/due-settlement.ts` 都在本单写域内，可当场读）：
 * | 件 | 结的是什么 | 落什么 | 谁在调 |
 * |---|---|---|---|
 * | 本段的 `settleAtEntry` | **入口结算**：`core/refresh.ts:settle` 的区间事件回放（`proactive_cross`／记忆跌破／日切事件）＋`shouldInitiate` 判断 | 断面 `character.proactive.settle`（`withSettleState`） | `/turn`（`deliver-entry.ts`）、`GET /heartbeat`、CLI |
 * | `core/modules/due-settlement.ts` | **到期作业结算**：日切日记／巩固／合并／侵蚀／入睡＋两个作业驱动 | `<settlementRoot>/state.json`＋`memory.json`＋日记＋`steps.jsonl`，**从不碰断面**（`grep -n 'snapshot\|proactive' due-settlement.ts` ⇒ 0 命中） | `main.pump()` 的 `beforeSignal` |
 * ⇒ **不是同一份断面／账本的两个写者**：审计 `h39-A.md:45`「现两套都写同一份断面/账本」与实测不符（证据：
 *   `due-settlement.ts` 对 `snapshot`／`proactive` 零命中；指纹见报告）。故本单**不删任何一套**（删了等于把
 *   `proactive_cross` 队列或日切日记链整条卸掉），「二选一」若确指「只留一套实现」⇒ 需先裁谁吸收谁（**待归属**：
 *   归 main 装配／结算口径的所有者），本件不自选。
 *
 * ────────── `w-entry`：回合开始前的三步（结算 → 判断 → 甲案交付）──────────
 * 口径：`team/spec-refresh.md` §2／§3（区间事件回放、真实时间戳、甲案不丢不并不改时间、交付后清空）
 * ＋`team/spec-proactive.md` §7（判断是读、结果写断面、**不新增写入口**）。
 * ⚠️ **本段不调模型**：结算与判断是纯算；只有「真开口」那一刻的生成在 `adapters/proactive-open.ts`。
 * 数值：阈值／跳过面／日切／周期全部读 `app/data/refresh-config.json`（再由其指针读 `proactive-config.json`），
 * 本段**无默认数值**；开口阈值的唯一来源是 `proactive-config.json` 的 `heartbeat.rateFallback.threshold`。
 */
/** 结算状态在断面里的落点：`character.proactive.settle`。
 *  为什么不是 `core/refresh.ts` 注释里写的 `character.refresh`：`core/snapshot.ts` 的 `ordered()` 只搬八段＋`proactive`
 *  （该件在本单写域之外）⇒ 目前只有 `proactive` 里的键会随断面落盘。见报告「未决」。 */
const SETTLE_FIELD = 'settle';
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const readJsonFile = (file) => {
    if (!existsSync(file))
        throw new Error(`入口结算缺文件（不补默认值）：${file}`);
    try {
        return JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/u, ''));
    }
    catch (error) {
        throw new Error(`入口结算读到坏 JSON（${file}）：${error.message}`);
    }
};
function proactiveRecord(snapshot) {
    const raw = snapshot.character['proactive'];
    return isObj(raw) ? raw : {};
}
/** 读回上次的结算状态（缺键／形状不对 ⇒ `undefined`：视为首次，不猜值）。 */
export function readSettleState(snapshot) {
    const raw = proactiveRecord(snapshot)[SETTLE_FIELD];
    if (!isObj(raw))
        return undefined;
    const last = raw['lastRefreshAt'];
    const events = raw['pendingEvents'];
    const days = raw['dayRollovers'];
    const merged = raw['consolidations'];
    if (!Number.isFinite(last) || !Array.isArray(events) || !Array.isArray(days) || typeof merged !== 'number')
        return undefined;
    return { lastRefreshAt: last, pendingEvents: events, dayRollovers: days, consolidations: merged };
}
/** 把结算状态写进断面（**同一份断面**，落盘仍走既有 `writeSnapshot`；不新增写入口）。 */
export function withSettleState(snapshot, state) {
    const proactive = { ...proactiveRecord(snapshot), [SETTLE_FIELD]: state };
    // 类型面：`SnapshotCharacter.proactive` 声明为 `Record<string, number|string>`，嵌套状态不在其内 ⇒ 此处一次显式转换；
    // 落盘由 `core/snapshot.ts` 的 `ordered()` 逐字搬运（本单不改该件）。
    return { ...snapshot, character: { ...snapshot.character, proactive } };
}
/** `memory_recall_drop` 的 `detail` 在 `core/refresh.ts` 只有一种写法（`记忆 <id> 激活值跌破 recallThreshold（…）`）
 *  ⇒ 从它反解 id；**没有反解来源的事件（如开口那句台词）记 `null`，不编**。 */
const MEMORY_ID_IN_DETAIL = /^记忆 (.+?) 激活值跌破 recallThreshold/u;
/** 一条事件对应的 `memoryId`：先取队列自带那份，再从 `detail` 反解，都没有 ⇒ `null`。 */
export function memoryIdOf(event) {
    return event.memoryId ?? MEMORY_ID_IN_DETAIL.exec(event.detail)?.[1] ?? null;
}
/** 甲案交付清单：**按真实时间戳升序**；不丢弃、不合并、不改时间（同刻多条按入队序稳定排列）。 */
export function deliverPending(pending) {
    return [...pending].sort((a, b) => a.at - b.at).map((event) => ({ at: event.at, text: event.detail, memoryId: memoryIdOf(event) }));
}
/** 把「真开口」那一刻生成的话按**真实时刻**排进队列（追加；既有条目不重写时间戳）。 */
export function queueOpenings(pending, lines) {
    return [...pending, ...lines.map((line) => ({
            kind: 'proactive_cross', at: line.at, deliver: true, detail: line.text,
            ...(line.memoryId === undefined ? {} : { memoryId: line.memoryId }),
        }))].sort((a, b) => a.at - b.at);
}
/** 交付后清空队列（`lastRefreshAt` 由 `settle` 推进／跳过面不推进，本件不碰）。 */
export function clearedState(state) { return { ...state, pendingEvents: [] }; }
/** **回合开始前**：① `settle(断面, now)` ② `shouldInitiate(...)`（**不调模型**）。 */
export function settleAtEntry(deps) {
    const file = deps.snapshotFile ?? SNAPSHOT_FILE;
    const now = deps.at ?? deps.clock.now().epochSeconds;
    const cfgFile = parseRefreshConfig(readJsonFile(deps.refreshConfigFile ?? REFRESH_CONFIG_FILE));
    const config = readJsonFile(cfgFile.rateConfigFile);
    const memory = readRateMemory(cfgFile.memoryFile);
    // 〔B-39〕五个派生量的自变量：四根人格轴由断面原文现读（缺 ⇒ 抛并点名，不按 0.5 顶）。
    const axes = proactiveAxesOfSnapshot(readSnapshotRaw(file));
    // `M1`（P0-1）：**算率／判断经派生读口，状态与写回仍用盘上原样**——
    // `settle`（区间内 `proactive_cross` 要 `proactiveRate`）与 `shouldInitiate`（本件每一回合都调）都会读
    // `character.emotionResting`；盘上瘦身后没有它 ⇒ 直取即抛（`/heartbeat?visible=1` 500，
    // 且 `deliverAtEntry` 把这条抛错吞成「送达未做」⇒ `/app/open`、`/app/close` 静默不结算）。
    // `read.snapshot`＝输入态＋现算派生块（只内存，用于算）；`read.disk`＝盘上原样（`before` 写回／落 `settle` 状态用它，
    // 免得把派生块写回文件）。
    const read = readDerivedSnapshot(file, deps.clock);
    const before = read.disk;
    const compute = read.snapshot;
    const previous = readSettleState(before);
    const settled = settle(previous === undefined ? compute : { ...compute, refresh: previous }, now, { rate: config, memory, ...cfgFile.numbers }, axes);
    // 首次（无 `lastRefreshAt`）：`settle` 不产事件；锚点立在**现在**（不造一段过去的区间）。
    const state = settled.snapshot.refresh ?? { lastRefreshAt: now, pendingEvents: [], dayRollovers: [], consolidations: 0 };
    const decision = shouldInitiate({ character: compute.character }, memory, now, config, axes);
    const threshold = config.heartbeat?.rateFallback?.threshold ?? null;
    const open = threshold !== null && decision.initiate && decision.rate >= threshold;
    // `R3`：闸门文案的符号必须是**这次实际比较的结果**，不是「有没有开口」的代名词。
    // 改前写成 `open ? '≥' : '<'`：判断为「不开口」（未过闸／冷却／无料）时，哪怕率 0.980 明明 ≥ 阈值 0.6，
    // 也印成 `率 0.980 < 阈值 0.6` ⇒ 读数自相矛盾（核验方以它为「符号反了」的证据）。
    const comparison = threshold === null ? null : (decision.rate >= threshold ? '≥' : '<');
    const gate = threshold === null
        ? '开口闸：阈值未载（proactive-config.json 的 heartbeat.rateFallback.threshold=null）⇒ 不开口'
        : `开口闸：率 ${decision.rate.toFixed(3)} ${String(comparison)} 阈值 ${String(threshold)} ⇒ ${open ? '开口' : (decision.initiate ? '不开口' : '判断未过（见上「判断」）')}`;
    return { before, state, settled, decision, threshold, open, pending: state.pendingEvents,
        reason: `结算：${settled.reason}｜判断：${decision.reason}｜${gate}` };
}
//# sourceMappingURL=entry-pipeline.js.map