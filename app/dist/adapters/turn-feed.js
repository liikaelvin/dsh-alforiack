/**
 * adapters/turn-feed.ts —— **产品入口把真值喂进编排**（管道 12 世界 ＋ 相位 G 窗口）
 *
 * 出处与本文件的分工（本件**只组装入参**，不算任何式子）：
 * - **世界（W5 改造）**：**调用方传世界那一段已删**（旧的「两维＋调用方权重／资产常数」路径）。
 *   现在的来源只有一个：`POST /init/confirm` 写进既有 `statePath` 的 `world` 块
 *   （两维＋种子＋seedSource＋描述＋权重＝`shapeOf` 的形状）；本件用 `readWorldShape` 读回，
 *   以 `worldShape:{shape,seed}` 交出去，**形状⇒状态**由 `core/perception/world-state.ts:worldAt` 算（本件不另写公式）。
 * - **种子**：`初始化清单.md` L78「用户填,或随机」⇒ 初始化那一刻定下并落盘；调用方仍可用
 *   `/turn` 的 `body.world.seed`／CLI 的 `--world-seed` **覆盖**（读数里如实标出来源）。
 * - **窗口轮数 N**：〔R58〕**已废止**（`参数清单.md` #32 标「废止：已被『未整理段』取代」）。
 *   窗口样本＝**上一次整理之后**的全部轮次（边界＝断面 `character.lastTidyAt`，见 `./window-boundary.ts`）；
 *   调用方仍可给 `windowRounds`（声明「这一轮喂窗口」），但它**不再截断**样本。
 *   小时上限「或 24 小时」同属 #32，**由整理边界接管**（`WINDOW_HOURS_STATED` 只剩兜底）。
 * - **窗口的情绪逐维**：缺省吃**状态文件里的 `emotion`**（真状态；注入里无效、但窗口统计要用）。
 * - **判定线**（`参数清单.md` L170「形状有了,判定的线还没有」）：本件一律传 `null`／`levels` 原样上抛
 *   ⇒ 五量如实 `undetermined`，**不补默认线**（`core/numeric/window-stats.ts` 同口径）。
 */
import { readWorldShape } from './world-store.js';
import { readSnapshotRaw } from '../core/snapshot.js';
import { readTidyBoundary, untidiedSamples } from './window-boundary.js';
import { windowLinesOfSnapshot } from './window-lines-wire.js';
/**
 * 窗口小时上限的**已载**默认（`感情更新机制.md` L114「最近 N 轮…**或 24 小时**」）。
 *
 * 〔R58〕**这个 24 小时由整理边界接管**：窗口＝未整理段（`参数清单.md` #32 的「N 轮(20–30) 或 24 小时」
 * 已标废止）⇒ 本常量只剩「调用方没给、段内无样本」时的兜底值，**不再用来截断未整理段**
 * （段跨过 24 小时也整段喂进去，见 `feedWindow` 里 `segmentHours` 的算法）。
 */
export const WINDOW_HOURS_STATED = 24;
/** 世界那一步：**形状只有一个来源**（`POST /init/confirm` 写下的 `world` 块）；种子可被本轮覆盖。缺一样 ⇒ 不喂。 */
function feedWorld(sources) {
    const read = readWorldShape(sources.statePath);
    const callerSeed = sources.world?.seed;
    const seed = callerSeed ?? read.seed;
    const seedSource = seed === null ? null : callerSeed === undefined ? 'state-file' : 'caller';
    const base = { nature: read.shape?.nature ?? null, civ: read.shape?.civ ?? null, seed, weightsSource: read.shape === null ? null : 'state-file', seedSource };
    if (read.shape === null) {
        return { input: undefined, reading: { ...base, fed: false, reason: `没有合法的世界形状（${read.reason ?? '状态文件里没有 world 块'}）⇒ 本步不跑（形状由 POST /init/confirm 写进 world 块）` } };
    }
    if (seed === null) {
        return { input: undefined, reading: { ...base, fed: false, reason: '缺种子（初始化清单.md L78「用户填,或随机」；world 块里没有 seed，调用方也没给）⇒ 本步不跑' } };
    }
    // `seedSource:'random'` ＝初始化那一刻**留空**：本机没有任何抽取来源（core 零 `Math.random`）⇒ 不拿空串当一条世界跑。
    if (seed === '' && callerSeed === undefined) {
        return { input: undefined, reading: { ...base, fed: false, reason: '种子留空（seedSource=random）且本机无抽取来源 ⇒ 本步不跑（初始化时给出种子，或本轮 body.world.seed／--world-seed）' } };
    }
    return { input: { shape: read.shape, seed }, reading: { ...base, fed: true, reason: null } };
}
/** 窗口那一步：〔R58〕样本＝**未整理段**（上一次整理之后的全部轮次）；情绪逐维缺省吃状态文件；判定线缺载 ⇒ 传 null。 */
function feedWindow(sources) {
    const given = sources.window;
    const hours = given?.windowHours ?? WINDOW_HOURS_STATED;
    const callerValues = given?.emotionValues;
    const values = callerValues ?? sources.state.emotion;
    const valuesSource = callerValues !== undefined ? 'caller' : sources.state.emotion === undefined ? null : 'state-file';
    // 〔R58〕**取样处**：边界＝断面 `character.lastTidyAt`（整理完成时落）。断面文件由 `sources.snapshotPath` 给；
    //   没给 ⇒ `null` 边界（整段历史都算未整理）——**不拿 `statePath` 顶**（那是状态文件，不是断面）。
    // 〔R62〕**四根线**：同一份断面里读承诺／易感度／恢复速度／静息（自变量全部是既有字段；缺 ⇒ `set:null` ＋ 点名）。
    const snapshotRaw = sources.snapshotPath === undefined ? null : readSnapshotRaw(sources.snapshotPath);
    const boundary = snapshotRaw === null ? null : readTidyBoundary(snapshotRaw);
    const lineWire = windowLinesOfSnapshot(snapshotRaw);
    const linesReading = lineWire.set === null
        ? { fed: false, reason: lineWire.reason, freqLine: null, trendDeadband: null, recoveryRounds: null, constantsStatus: null }
        : {
            fed: true,
            reason: null,
            freqLine: lineWire.set.readings.freqLine,
            trendDeadband: lineWire.set.readings.trendDeadband,
            recoveryRounds: lineWire.set.readings.recoveryRounds,
            constantsStatus: lineWire.set.readings.constantsStatus,
        };
    const history = untidiedSamples(given?.history ?? [], boundary);
    const boundaryReading = boundary === null
        ? { atEpochSeconds: null, daypartKey: null, untidiedRounds: history.length }
        : { atEpochSeconds: boundary.atEpochSeconds, daypartKey: boundary.daypartKey, untidiedRounds: history.length };
    const base = { windowRounds: given?.windowRounds ?? null, windowHours: hours, valuesSource, boundary: boundaryReading, lines: linesReading };
    if (given === undefined) {
        return { input: undefined, reading: { ...base, fed: false, reason: '窗口轮数不在调用方手里（R58：窗口＝未整理段，N 已废止）⇒ 由调用方给 body.window.windowRounds／--window-rounds 以声明这一轮喂窗口；未给 ⇒ 本步不跑' } };
    }
    if (values === undefined) {
        return { input: undefined, reading: { ...base, fed: false, reason: '情绪逐维无来源（状态文件无 emotion 且调用方没给）⇒ 本步不跑' } };
    }
    // 〔R58〕N 与 24 小时**不再截断**未整理段：把 `selectWindow` 的两个参数给成「覆盖整段」的值
    //   （轮数＝段内样本数，小时＝段自身跨度），于是 `computeWindowStats` 看到的样本**恰好**是未整理段整段。
    //   算式（`selectWindow`／五量）一行未动，改的只是喂进去的两个边界值。
    const segmentRounds = history.length > 0 ? history.length : given.windowRounds;
    const earliest = history.length === 0 ? null : history.reduce((min, sample) => Math.min(min, sample.atEpochSeconds), Number.POSITIVE_INFINITY);
    const latest = history.length === 0 ? null : history.reduce((max, sample) => Math.max(max, sample.atEpochSeconds), Number.NEGATIVE_INFINITY);
    const segmentHours = earliest === null || latest === null ? hours : Math.max((latest - earliest) / 3600, 1 / 3600);
    // 〔R62〕四根线：给了 ⇒ 三根标量线是**函数算出来的真值**；没给 ⇒ 与改前逐字相同（全 null，五量照旧未定）。
    const lineSet = lineWire.set;
    return {
        input: {
            emotionValues: values,
            history,
            atEpochSeconds: sources.atEpochSeconds,
            config: lineSet === null
                ? { windowRounds: segmentRounds, windowHours: segmentHours, freqLevelByDim: null, trendEpsilon: null, recoveryLowBand: null, recoveryRounds: null }
                : {
                    windowRounds: segmentRounds,
                    windowHours: segmentHours,
                    freqLevelByDim: lineSet.freqLevelByDim,
                    trendEpsilon: lineSet.trendEpsilon,
                    recoveryLowBand: null,
                    recoveryRounds: lineSet.recoveryRounds,
                    recoveryLowBandByDim: lineSet.recoveryLowBandByDim,
                },
            levels: given.levels ?? null,
        },
        reading: { ...base, windowHours: segmentHours, fed: true, reason: null },
    };
}
function asRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : undefined;
}
/** 键→有限数值（情绪逐维用它；非数值 ⇒ 真抛，不静默丢键）。 */
function numberRecord(raw, where) {
    const record = asRecord(raw);
    if (record === undefined)
        throw new Error(`${where} 必须是对象（键→数值）`);
    const out = {};
    for (const [key, value] of Object.entries(record)) {
        if (typeof value !== 'number' || !Number.isFinite(value))
            throw new Error(`${where}.${key} 必须是有限数值`);
        out[key] = value;
    }
    return out;
}
/**
 * `POST /turn` 的 **`body.world`** → 种子**覆盖**（两维／权重不再由调用方传：它们来自初始化确认写下的形状）。
 * 省略（`undefined`）⇒ 返回 `undefined`（用 `world` 块里的种子）；
 * 给了旧字段（`weatherWeights`）⇒ **抛**（可见拒绝，不静默忽略调用方给的东西）。
 */
export function readWorldFeedBody(raw) {
    if (raw === undefined || raw === null)
        return undefined;
    const block = asRecord(raw);
    if (block === undefined)
        throw new Error('body.world 必须是对象 { seed }');
    if (block['weatherWeights'] !== undefined)
        throw new Error('body.world.weatherWeights 不再由调用方传（W5）：天气权重来自初始化确认写入的世界形状');
    const seed = block['seed'];
    if (typeof seed !== 'string' || seed.trim() === '')
        throw new Error('body.world.seed 若给必须非空（初始化清单.md L78：种子＝用户填，或由初始化侧抽好再给）');
    return { seed };
}
/** 窗口样本数组（`{roundIndex, atEpochSeconds, values}`）；形状不对 ⇒ 真抛。 */
function readSamples(raw) {
    if (!Array.isArray(raw))
        throw new Error('body.window.history 必须是数组 [{roundIndex, atEpochSeconds, values}]');
    return raw.map((entry, index) => {
        const item = asRecord(entry);
        if (item === undefined || typeof item['roundIndex'] !== 'number' || typeof item['atEpochSeconds'] !== 'number') {
            throw new Error(`body.window.history[${String(index)}] 必须有 roundIndex／atEpochSeconds（数值）`);
        }
        return { roundIndex: item['roundIndex'], atEpochSeconds: item['atEpochSeconds'], values: numberRecord(item['values'], `body.window.history[${String(index)}].values`) };
    });
}
/**
 * `POST /turn` 的 **`body.window`** → 窗口喂养输入。省略 ⇒ `undefined`（不跑窗口步）；
 * `windowRounds`（N＝20–30 区间，具体值未载）**必填**；`windowHours` 缺省 24（已载）。
 */
export function readWindowFeedBody(raw) {
    if (raw === undefined || raw === null)
        return undefined;
    const block = asRecord(raw);
    if (block === undefined)
        throw new Error('body.window 必须是对象 { windowRounds, windowHours?, levels?, history?, emotionValues? }');
    const rounds = block['windowRounds'];
    if (typeof rounds !== 'number' || !Number.isFinite(rounds) || rounds <= 0) {
        throw new Error('body.window.windowRounds 必填（参数清单.md L167「N = 20–30」只给区间，值由调用方定）');
    }
    const hours = block['windowHours'];
    if (hours !== undefined && (typeof hours !== 'number' || !Number.isFinite(hours) || hours <= 0))
        throw new Error('body.window.windowHours 若给必须是正数（已载默认 24）');
    const levelsRaw = block['levels'];
    const levels = levelsRaw === undefined || levelsRaw === null ? undefined : { high: numberRecord(asRecord(levelsRaw)?.['high'] ?? {}, 'body.window.levels.high'), low: numberRecord(asRecord(levelsRaw)?.['low'] ?? {}, 'body.window.levels.low') };
    const emotionValues = block['emotionValues'] === undefined ? undefined : numberRecord(block['emotionValues'], 'body.window.emotionValues');
    return {
        windowRounds: rounds,
        ...(hours === undefined ? {} : { windowHours: hours }),
        ...(levels === undefined ? {} : { levels }),
        ...(block['history'] === undefined ? {} : { history: readSamples(block['history']) }),
        ...(emotionValues === undefined ? {} : { emotionValues }),
    };
}
/** **入口唯一组装点**：把真值凑成 `worldShape`／`window` 两个可选入参 ＋ 读数。 */
export function buildTurnFeed(sources) {
    const world = feedWorld(sources);
    const window = feedWindow(sources);
    return {
        ...(world.input === undefined ? {} : { worldShape: world.input }),
        ...(window.input === undefined ? {} : { window: window.input }),
        readings: { atEpochSeconds: sources.atEpochSeconds, world: world.reading, window: window.reading },
    };
}
//# sourceMappingURL=turn-feed.js.map