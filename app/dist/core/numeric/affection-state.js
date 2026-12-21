/**
 * core/numeric/affection-state.ts —— 管道 7 的**产品读口**：感情六维初值/基线/区间 ＋ 已批 θ／C／r／β_aff／k
 *
 * 数据件（唯一）：`app/data/approved-values-stage3.json`（经 `buildApprovedConfig` 聚合已批标量）。
 * 本件**不产生数值**：
 * - 六维初值/基线 ＝ **入参 `resting` 原样**（＝断面 `character.affectionBase` 的六维 `aff_*` 值，由入口给）；
 * - 区间 ＝ `compile/param-ranges.ts:PARAM_RANGE_BANDS` 的 #1–#6 行（文档区间／外部参照带，**按维**不按类）；
 * - θ／C／回归速率／β_aff／k ＝ 已批标量。
 *
 * ## 订正（2026-10-20，「删八类」单）
 * 旧口径：由情绪静息值在 S4 表（`app/data/s4-defaults.json`）里**反查「类」**（静息向量与某类 `emo_*` 逐位相等）
 * ⇒ 再按类取六维初值/区间。该反查在本产品断面下**恒 0 命中**（断面静息值是连续值，「八类」是 0.2／0.5／0.8
 * 离散格）⇒ **反查函数与其调用点已删**；本件**不再依赖任何「类」**，也不再读 `s4-defaults.json`。
 * 取不到六维值／区间／已批标量 ⇒ **真抛并点名缺哪项**（不自选默认类、不按 0 顶）。
 *
 * `classId` 位保留为空串：旧链（`core/turn.ts`／`loop/l4-turn.ts`→`segments/steps.ts`）的返回形状里有这一格，
 * 类概念取消后它**没有事实来源**，故恒 `''`（不拿类号猜、不留下游臆断）。
 */
import { readFileSync } from 'node:fs';
import { AFFECTION_DIMENSIONS } from './affection-impact.js';
import { buildApprovedConfig } from './approved-config.js';
import { PARAM_RANGE_BANDS } from '../compile/param-ranges.js';
/** S4 默认值表的路径常量（**本件不再读它**；情绪侧 `adapters/snapshot-params.ts` 仍按类读 `emo_*` 十行）。 */
export const S4_DEFAULTS_FILE = 'app/data/s4-defaults.json';
export const APPROVED_STAGE3_FILE = 'app/data/approved-values-stage3.json';
/** 暂缺维标记的**唯一数据源**（本件按行上的 `status` 现读，不写死维清单）。 */
export const AFFECTION_WEIGHTS_FILE = 'app/data/affection-weights.json';
function readJson(path) {
    try {
        return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/u, ''));
    }
    catch (error) {
        throw new Error(`${path}：读不到／解析失败（工作目录须为工作区根）：${error instanceof Error ? error.message : String(error)}`);
    }
}
/* ───────────────────────── 〔R49·三〕感情六维**值域校验**（越界即抛，不 clamp、不静默收下） ───────────────────────── */
/** 某一感情维在 `compile/param-ranges.ts:PARAM_RANGE_BANDS` 里的那一行（没有 ⇒ `undefined`，调用方**抛**）。 */
export function affectionBandOf(id) {
    return PARAM_RANGE_BANDS.find((row) => row.id === id);
}
/**
 * **越界即抛并点名**（〔R49〕审计 §二⑤：`affection-state.ts:83-105` 只抄 bounds、不校验 ⇒ 负控制
 * `intimacy=2`／`trust=−2` 原样被收下）。口径与仓内其它数值件一致：**缺就是缺、坏就是坏**，不 clamp 掩盖。
 *
 * @param where 边界名（读入＝断面 `character.affection`／写入＝段 7 的 `step.after`）
 * @throws 值不是有限数 ⇒ 抛（点名维与收到的原值）；越出该维区间 ⇒ 抛（点名维、允许区间、区间出处行）
 */
export function assertAffectionValueWithinBand(id, value, where) {
    const band = affectionBandOf(id);
    if (band === undefined)
        throw new Error(`感情维「${id}」无区间：compile/param-ranges.ts:PARAM_RANGE_BANDS 无此行（不代拟；${where}）`);
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new Error(`感情维「${id}」不是有限数：${String(value)}（${where}）⇒ 坏数据不静默收下；允许区间 [${String(band.low)}, ${String(band.high)}]`);
    }
    if (value < band.low || value > band.high) {
        throw new Error(`感情维「${id}」=${String(value)} 越界：允许区间 [${String(band.low)}, ${String(band.high)}]`
            + `（出处 compile/param-ranges.ts:PARAM_RANGE_BANDS #${String(band.index)}；${band.basisRef}）`
            + `；越界即抛、不 clamp、不静默收下（${where}）`);
    }
    return value;
}
/** 一张感情维读数表的**逐维**校验（只校验表里出现的维；缺维由调用方另行点名）。 */
export function assertAffectionValuesWithinBand(values, where) {
    for (const [id, value] of Object.entries(values)) {
        if (!AFFECTION_DIMENSIONS.includes(id))
            continue;
        assertAffectionValueWithinBand(id, value, where);
    }
}
/**
 * **暂缺维解析（纯）**：`app/data/affection-weights.json` 的对象 → 标了 `status:'pendingDriver'` 的行。
 * - 行上有 `status` 但不是 `pendingDriver` ⇒ 抛（不认识的标记不猜）；
 * - `pendingDriver` 行**必须**带非空 `pendingDriverReason`（理由不代拟）；
 * - 没有 `rows` ⇒ 抛（读不到就报错，**不猜「没有暂缺维」**）。
 * 依据：`team/spec-longing-origin.md` §四「渴望＝暂缺维；不进组话；不编值」。
 */
export function pendingDriverDimsOf(weights) {
    const rows = weights?.rows;
    if (!Array.isArray(rows))
        throw new Error(`${AFFECTION_WEIGHTS_FILE}：没有 rows 数组（暂缺维标记读不到 ⇒ 不猜「没有暂缺维」）`);
    const out = [];
    for (const row of rows) {
        if (row.status === undefined)
            continue;
        if (row.status !== 'pendingDriver')
            throw new Error(`${AFFECTION_WEIGHTS_FILE}：行状态「${String(row.status)}」不在册（只有 pendingDriver；不猜别的含义）`);
        if (typeof row.d !== 'string')
            throw new Error(`${AFFECTION_WEIGHTS_FILE}：pendingDriver 行缺维 id（d）`);
        if (typeof row.pendingDriverReason !== 'string' || row.pendingDriverReason.trim() === '')
            throw new Error(`${AFFECTION_WEIGHTS_FILE}：「${row.d}」标了 pendingDriver 却没写 pendingDriverReason（理由不代拟）`);
        out.push({ id: row.d, reason: row.pendingDriverReason });
    }
    return out;
}
/**
 * **驱动维解析（纯）**〔R60〕：数据件 `app/data/affection-weights.json` 的对象 → 带 `driver` 的行。
 * - 行上的 `driver` 须为非空串（驱动源名，如 `expectation-window`），否则抛；
 * - 没有 `rows` ⇒ 抛（读不到就报错，**不猜「没有驱动维」**）。
 * 依据：`team/spec-longing-origin.md` §二「驱动源＝窗口统计里的『亲近被满足比例』」。
 */
export function drivenDimsOf(weights) {
    const rows = weights?.rows;
    if (!Array.isArray(rows))
        throw new Error(`${AFFECTION_WEIGHTS_FILE}：没有 rows 数组（驱动维标记读不到 ⇒ 不猜「没有驱动维」）`);
    const out = [];
    for (const row of rows) {
        if (row.driver === undefined)
            continue;
        if (typeof row.driver !== 'string' || row.driver.trim() === '')
            throw new Error(`${AFFECTION_WEIGHTS_FILE}：driver 须为非空串（行 ${String(row.d)}）`);
        if (typeof row.d !== 'string')
            throw new Error(`${AFFECTION_WEIGHTS_FILE}：驱动维行缺维 id（d）`);
        out.push({ id: row.d, driver: row.driver });
    }
    return out;
}
/**
 * **注入口（纯）**：`resting`（断面 `character.affectionBase`）＋ **已批标量文件的对象**（`approved`）
 * ＋ **暂缺维清单**（`pending`，由装载层从数据件现读）＋ **驱动维清单**（`driven`，〔R60〕同上现读）
 * → 初值/基线/区间 ＋ θ／C／r／β_aff／k ＋ `skipped`／`driven`。
 * **不读盘**：文件怎么来的不归本件管（D1：main 注入）。
 * **必填维＝六维 − 暂缺维 − 驱动维（即基础五维）**：暂缺维／驱动维缺基座 ⇒ **不抛**；
 * 基础维缺值／无区间／已批缺项 ⇒ 仍**真抛并点名**（**不按 0 顶、不自选默认类**）。
 *
 * 〔R49·二〕`current`（可选）＝**断面 `character.affection` 的当前值**（入口按断面 `affectionPrevious` 给）。
 * 改前这里把 `current` 写死成 `{ ...current }`（＝基线本身）⇒ 位移 `d = current − base` **恒 0**
 * ⇒ `affectionStep` 的回归量 `−d·r`（§9.3）恒 0 ⇒ 感情永远不动（审计 §二③「四轮 `s7.changed=[]`」的结构性根因之一）。
 * 不给 `current` ⇒ **与改前逐字相同**（current＝base；负控制）。
 * 〔R49·三〕基线与当前值都在这里**按 `PARAM_RANGE_BANDS` 逐维校验**，越界/非有限数**抛错点名**。
 * 〔R60〕驱动维（`driven`）：**不要求 resting 里有基座**（`aff_longing` 本行无 `main`，`affectionBaseOf` 产不出），
 * 只交区间与 `driven` 清单；当前值有就校验并收下（只用于记「这一轮动没动」），没有就不出（不是 0）。
 */
export function buildAffectionState(resting, approved, pending = [], current, driven = []) {
    const next = {};
    const base = {};
    const bounds = {};
    const pendingIds = new Map(pending.map((row) => [row.id, row.reason]));
    const drivenIds = new Set(driven.map((row) => row.id));
    const skipped = [];
    for (const id of AFFECTION_DIMENSIONS) {
        const value = resting[id];
        const pendingReason = pendingIds.get(id);
        if (pendingReason !== undefined) {
            // 暂缺维：**不出值**（不按 0 顶、不借别的维）；上游若给了值只记不采用（值本身仍按区间校验：坏值不静默收下）。
            if (typeof value === 'number')
                assertAffectionValueWithinBand(id, value, '感情基线（暂缺维，仅留痕）');
            skipped.push({ id, reason: pendingReason, upstreamValue: typeof value === 'number' && Number.isFinite(value) ? value : null });
            continue;
        }
        if (drivenIds.has(id)) {
            // 〔R60〕驱动维：基座不由加权组合产（本行无 main）⇒ 不要求 resting；区间照给，当前值有就校验收下。
            const band = PARAM_RANGE_BANDS.find((row) => row.id === id);
            if (band === undefined)
                throw new Error(`感情维「${id}」无区间：compile/param-ranges.ts:PARAM_RANGE_BANDS 无此行（不代拟）`);
            bounds[id] = [band.low, band.high];
            const now = current?.[id];
            if (typeof now === 'number' && Number.isFinite(now)) {
                next[id] = assertAffectionValueWithinBand(id, now, '感情当前值（读入：断面 character.affection，驱动维）');
            }
            continue;
        }
        if (typeof value !== 'number' || !Number.isFinite(value)) {
            throw new Error(`感情维「${id}」取不到值（必填＝基础五维）：affection.resting 须是断面 character.affectionBase 的 aff_* 数值（收到 ${String(value)}）⇒ 不按 0 顶、不自选默认类`);
        }
        const band = PARAM_RANGE_BANDS.find((row) => row.id === id);
        if (band === undefined)
            throw new Error(`感情维「${id}」无区间：compile/param-ranges.ts:PARAM_RANGE_BANDS 无此行（不代拟）`);
        // 〔R49·三〕读入边界①：基线（断面 affectionBase / 入口给的 affection.resting）逐维校验。
        assertAffectionValueWithinBand(id, value, '感情基线（读入：affection.resting ← 断面 character.affectionBase）');
        const now = current?.[id];
        if (current !== undefined && current !== null) {
            if (typeof now !== 'number' || !Number.isFinite(now)) {
                throw new Error(`感情维「${id}」取不到当前值：断面 character.affection 缺「${id}」或不是有限数（收到 ${String(now)}）`
                    + '⇒ 要算位移 d=current−base 就得先有当前值（不拿基线顶、不按 0 顶）');
            }
            // 〔R49·三〕读入边界②：当前值逐维校验（负控制 intimacy=2／trust=−2／commitment=−5 在此抛）。
            next[id] = assertAffectionValueWithinBand(id, now, '感情当前值（读入：断面 character.affection）');
        }
        else {
            next[id] = value;
        }
        base[id] = value;
        bounds[id] = [band.low, band.high];
    }
    const built = buildApprovedConfig(approved);
    if (built.status !== 'resolved')
        throw new Error(`感情数值层缺项：${built.reason}`);
    const config = built.value;
    return { classId: '', current: next, base, bounds, skipped, driven, theta: config.theta, capC: config.capC, regressionRate: config.regressionCoefficient, driftCoefficient: config.driftCoefficient, beta: config.betaAff, gain: config.pushGain };
}
/**
 * 取一轮（**装载层**）：读已批标量文件 ＋ 数据件的暂缺维标记 ＋ **驱动维标记**（〔R60〕）后交给 `buildAffectionState`。
 * 缺值／区间／已批缺项 ⇒ 真抛并点名（**不按 0 顶、不自选默认类**）。
 * 〔R49·二〕`current` 可选：断面当前值（`aff_*`）；不给 ⇒ 与改前逐字相同（current＝base）。
 */
export function loadAffectionState(resting, paths = {}, current) {
    const weights = readJson(paths.weights ?? AFFECTION_WEIGHTS_FILE);
    return buildAffectionState(resting, readJson(paths.approved ?? APPROVED_STAGE3_FILE), pendingDriverDimsOf(weights), current, drivenDimsOf(weights));
}
//# sourceMappingURL=affection-state.js.map