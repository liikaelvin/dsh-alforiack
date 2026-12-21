/**
 * core/matrix-fn.ts —— 〔R90〕**矩阵＝当前情感的函数**（无手感旋钮）
 *
 * ## 所有者裁定（逐字，`team/` 与简报同文）
 * 「把行为转化成推动的几个向量矩阵，是可以变的。是一套实时根据角色状态判断行为推动的系统。」
 * 「是情感没错。而且是当前情感。」「这就是我说的不该出现可调手感的参数的原因。」
 *
 * ## 唯一形式（每个格 act × dim；不许加旋钮）
 * ```
 * 端点 e      ＝ 既有客观表里那一格的位移（腿一 `act-weights.json`；腿二 `affection-impulse.json` #39）——本件不改数
 * 相关维集合 S ＝ 读这一格要看哪几维当前情感（`app/data/act-matrix.json`，**分类信息，不是数值旋钮**）
 * 读法位置 p  ＝ mean( 当前情感[f] for f in S )      ← 位置 ∈ [0,1]
 * 实际位移 d  ＝ e × (2p − 1)
 * ```
 * ⇒ `p = 0.5`（读法位置的中点）时 `d = 0`；`p > 0.5` 正向；`p < 0.5` 反向。
 * ⇒ **翻转点是结构给的**：因为位置的定义域是 [0,1]，`(2p − 1)` 的零点就在 1/2——代码里没有「阈值」这个量，
 *    也没有 weight／floor／curve 一类的数值参数（本件一个数字字面量都没有，除了 `2`／`1` 这两个式子里的常数）。
 *
 * ## 两条腿（同一个式子、同一个内核，只有被推动的维与端点来源不同）
 * ```
 * leg:'emotion'（情绪推动，`core/act-feel.ts`）  被推动维＝七推动维 d_*／端点＝act-weights.json 那一格
 * leg:'affect' （情感波动，`core/pipeline.ts` s7）被推动维＝感情五维（不含 aff_longing）／端点＝#39 那一格
 * ```
 * `aff_longing` **不在这条腿上**：该维仍由期待链驱动（R87 乙方案），本件不给它登记格。
 *
 * ## 纪律
 * - **数据件里没有一个数**：只有「读哪几维当前情感」＋ 一句依据。装载校验按键名**白名单**核（`act`／`dim`／`read`／`basis`），
 *   出现 `threshold`／`weight`／`floor`／`curve` 之类键 ⇒ 装载即抛（这是「不许加手感旋钮」在代码里的落点）。
 * - **端点不改**：`e` 原样取自既有表（本件不存也不改端点，只接收调用方读好的那一份）。
 * - **缺就报缺**：缺 S、缺端点、读法维缺值 ⇒ 该格进 `missing`（附原话），**不落位移**：不按 0 顶、不退回常数、
 *   不拿「p 取 0.5」凑一个 0。是否因此让整条腿不作用，由调用方按自己那条腿的缺件纪律决定（/turn 仍 200）。
 * - **确定性**：纯函数、无 I/O、无时钟、无随机；同一输入两次逐位相同（浮点运算顺序固定：先逐维 clamp，再按 `S` 的顺序求和）。
 */
import { ACT_IDS } from './act-judge.js';
/** 两条腿（数据件 `legs` 的键）。 */
export const MATRIX_LEGS = ['emotion', 'affect'];
/**
 * 读法维＝**当前情感六维**（`id-authority.ts`／`parameters.json` 的 id 逐字相同；与
 * `numeric/affection-impact.ts:AFFECTION_DIMENSIONS` 同一串）。
 */
export const MATRIX_READ_DIMS = ['aff_intimacy', 'aff_trust', 'aff_commitment', 'aff_attach_anx', 'aff_attach_avo', 'aff_longing'];
/**
 * 腿一的被推动维（七维）——**与 `act-feel.ts:FEEL_DIMS` 逐字同序同名**（那边是感受层的口径来源，
 * 这里只用于装载校验「这一格的 dim 认不认」，不另立一套语义）。
 */
export const MATRIX_EMOTION_DIMS = ['d_joy', 'd_sadness', 'd_disgust', 'd_fear', 'd_anger', 'd_relief', 'surprise'];
/** 腿二的被推动维（感情五维：**不含 `aff_longing`**，该维由期待链驱动，不走这条）。 */
export const MATRIX_AFFECT_DIMS = ['aff_intimacy', 'aff_commitment', 'aff_trust', 'aff_attach_anx', 'aff_attach_avo'];
/** 数据件 `_meta.status` 的原文（构造值不许冒充定稿；与 #39／调制件同一口径）。 */
export const MATRIX_STATUS = '团队构造·待所有者确认';
/** 一格允许出现的键（**白名单**；出现别的键 ⇒ 装载即抛，档掉一切「手感旋钮」）。 */
export const CELL_KEYS = ['act', 'dim', 'read', 'basis'];
/* ───────────────────────── 位置与位移 ───────────────────────── */
/** 读法位置的定义域是 [0,1]：越界按定义截到端点（**不是阈值**，是「位置」的定义域；原始值留在读数里）。 */
function positionOf01(raw) {
    return raw < 0 ? 0 : raw > 1 ? 1 : raw;
}
/**
 * **读法位置**：`p = mean( 当前情感[f] for f in S )`（各维先按定义截到 [0,1]，原始值留在 `terms` 里）。
 *
 * 缺值（某读法维读不到当前值）⇒ `ok:false` 并逐维点名（**不按 0 顶、不默认中点**）。
 */
export function readPositionOf(read, affection) {
    const gaps = [];
    const terms = [];
    let sum = 0;
    for (const dim of read) {
        const raw = affection[dim];
        if (typeof raw !== 'number' || !Number.isFinite(raw)) {
            gaps.push(`读法维缺值：${dim}=${JSON.stringify(raw) ?? 'undefined'}`);
            continue;
        }
        const position = positionOf01(raw);
        terms.push(Object.freeze({ dim, raw, position }));
        sum += position;
    }
    if (gaps.length > 0)
        return { ok: false, gaps: Object.freeze(gaps) };
    if (terms.length === 0)
        return { ok: false, gaps: ['S 为空（这一格没有任何读法维可读）'] };
    return { ok: true, value: Object.freeze({ p: sum / terms.length, terms: Object.freeze(terms) }) };
}
/**
 * **实际位移**：`d = e × (2p − 1)`。
 *
 * `p` 是 [0,1] 上的读法位置 ⇒ `2p − 1` 的零点固定在 1/2，**翻转点是结构给的，不是参数**。
 */
export function displacementOf(endpoint, p) {
    return endpoint * (2 * p - 1);
}
/** 取一格的登记（没有 ⇒ `undefined`；由调用方按缺 S 处理，不猜）。 */
export function cellOf(file, leg, act, dim) {
    const legFile = file.legs[leg];
    if (legFile === undefined)
        return undefined;
    return legFile.cells.find((cell) => cell.act === act && cell.dim === dim);
}
/**
 * **一条腿在一个行为上的位移**：
 * 对每一个被推动维 `dim`：取该格的 S 与端点 `endpoints[dim]`，读当前情感算 p，落 `d = e × (2p − 1)`。
 *
 * @param file      `app/data/act-matrix.json`（已装载校验）
 * @param leg       哪条腿
 * @param act       行为（`ACT_IDS` 之一）
 * @param endpoints 端点 e（逐维；腿一＝`act-weights.json:acts[act]`（经读法表 zero 档，逐位同一），
 *                  腿二＝`affection-impulse.ts:impulseOfAct` 的 `perDim`）。**缺维／null ⇒ 该维报缺**。
 * @param affection 当前情感六维
 */
export function matrixLegOf(file, leg, act, endpoints, affection) {
    const legFile = file.legs[leg];
    if (legFile === undefined)
        throw new Error(`act-matrix：数据件缺腿「${leg}」（合法：${MATRIX_LEGS.join('／')}）`);
    const push = {};
    const cells = [];
    const missing = [];
    const notCovered = [];
    // 腿二：感情六维里不在这条腿上的那一维，逐次点名（不是「缺」，是**归属别处**）。
    if (leg === 'affect') {
        const off = MATRIX_READ_DIMS.filter((dim) => !MATRIX_AFFECT_DIMS.includes(dim));
        for (const dim of off)
            notCovered.push(Object.freeze({ dim, why: '该维仍由期待链驱动（R87 乙方案），不走这条推动腿' }));
    }
    for (const dim of legFile.dims) {
        const cell = cellOf(file, leg, act, dim);
        if (cell === undefined) {
            missing.push(Object.freeze({ dim, why: `矩阵缺这一格的 S（行为「${act}」× 维「${dim}」没有登记读哪几维当前情感）⇒ 该维不落位移（不按 0 顶、不退回常数）` }));
            continue;
        }
        const endpoint = endpoints[dim];
        if (endpoint === undefined || endpoint === null) {
            missing.push(Object.freeze({ dim, why: `端点 e 缺（既有表那一格没有值）⇒ 该维不落位移（不按 0 顶、不退回常数）` }));
            continue;
        }
        const position = readPositionOf(cell.read, affection);
        if (!position.ok) {
            missing.push(Object.freeze({ dim, why: `${position.gaps.join('；')} ⇒ 该维不落位移（不按 0 顶、不默认中点）` }));
            continue;
        }
        const displacement = displacementOf(endpoint, position.value.p);
        push[dim] = displacement;
        cells.push(Object.freeze({
            act, dim, read: cell.read, endpoint, p: position.value.p,
            terms: position.value.terms, displacement, basis: cell.basis,
        }));
    }
    return Object.freeze({
        leg, act, push: Object.freeze(push), cells: Object.freeze(cells),
        missing: Object.freeze(missing), notCovered: Object.freeze(notCovered),
    });
}
/* ───────────────────────── 装载校验（装载口调用） ───────────────────────── */
function fail(where, why) {
    throw new Error(`act-matrix：${where} ⇒ ${why}`);
}
function textOf(value, where) {
    if (typeof value !== 'string' || value.trim().length === 0)
        fail(where, `应为非空字符串（读到 ${JSON.stringify(value) ?? 'undefined'}）`);
    return value;
}
function dimsNeedOf(leg) {
    return leg === 'emotion' ? MATRIX_EMOTION_DIMS : MATRIX_AFFECT_DIMS;
}
/**
 * **装载校验**（由 `core/init/act-data.ts:loadActData` 在装载口调用；判据不合格 ⇒ 抛错点名）。
 *
 * 判据：
 * 1. `version`／`_formula` 非空；`_meta.status` ＝「团队构造·待所有者确认」；
 * 2. 两条腿都在；每腿 `endpoint`／`readFrom` 非空、`dims` **逐字等于**该腿的被推动维；
 * 3. 每格：键名**白名单**（`act`／`dim`／`read`／`basis` —— 出现 `threshold`／`weight`／`floor`／`curve` 之类
 *    即抛，这是「不许加手感旋钮」的代码落点）、`act` 在 `ACT_IDS` 里、`dim` 在该腿的维表里、
 *    `read` 非空且都在 {@link MATRIX_READ_DIMS} 里且不重复、`basis` 非空；
 * 4. 同一腿同一 `(act, dim)` 不许重复；
 * 5. **不要求格数齐全**：缺格是**运行时报缺**（「缺 S ⇒ 报缺、不退回常数、/turn 200」），装载不替它补、也不拦。
 */
export function assertActMatrix(file) {
    if (typeof file !== 'object' || file === null)
        fail('数据件', '应为对象');
    textOf(file.version, 'version');
    textOf(file._formula, '_formula');
    const meta = file._meta;
    if (meta === undefined || meta === null)
        fail('缺 _meta', '来路必须写在数据件里');
    if (meta['status'] !== MATRIX_STATUS)
        fail('_meta.status', `＝${String(meta['status'])}，不是「${MATRIX_STATUS}」⇒ 构造值不许冒充定稿`);
    for (const leg of MATRIX_LEGS) {
        const legFile = file.legs?.[leg];
        if (legFile === undefined)
            fail(`legs.${leg}`, '缺这一条腿');
        textOf(legFile.endpoint, `legs.${leg}.endpoint`);
        textOf(legFile.readFrom, `legs.${leg}.readFrom`);
        const need = dimsNeedOf(leg);
        if (!Array.isArray(legFile.dims) || legFile.dims.length !== need.length || legFile.dims.some((dim, i) => dim !== need[i])) {
            fail(`legs.${leg}.dims`, `应为 ${need.join('／')}（读到 ${JSON.stringify(legFile.dims)}）`);
        }
        if (!Array.isArray(legFile.cells))
            fail(`legs.${leg}.cells`, '应为数组');
        const seen = new Set();
        legFile.cells.forEach((cell, i) => {
            const where = `legs.${leg}.cells[${String(i)}]`;
            const raw = cell;
            if (typeof raw !== 'object' || raw === null)
                fail(where, '应为对象');
            const extra = Object.keys(raw).filter((key) => !CELL_KEYS.includes(key));
            if (extra.length > 0) {
                fail(`${where} 出现白名单以外的键：${extra.join('／')}`, `本件只许「读哪几维」这一条分类信息（白名单：${CELL_KEYS.join('／')}）；threshold／weight／floor／curve 一类的数值旋钮不许出现在这里`);
            }
            const act = textOf(raw['act'], `${where}.act`);
            if (!ACT_IDS.includes(act))
                fail(`${where}.act`, `＝「${act}」不是七行为之一（合法：${ACT_IDS.join('／')}）`);
            const dim = textOf(raw['dim'], `${where}.dim`);
            if (!need.includes(dim))
                fail(`${where}.dim`, `＝「${dim}」不是这条腿的被推动维（合法：${need.join('／')}）`);
            textOf(raw['basis'], `${where}.basis`);
            const read = raw['read'];
            if (!Array.isArray(read) || read.length === 0)
                fail(`${where}.read`, '应为非空数组（这一格读哪几维当前情感）');
            const seenRead = new Set();
            read.forEach((entry, k) => {
                if (typeof entry !== 'string' || entry.length === 0)
                    fail(`${where}.read[${String(k)}]`, '应为非空字符串');
                if (!MATRIX_READ_DIMS.includes(entry)) {
                    fail(`${where}.read[${String(k)}]`, `＝「${entry}」不是当前情感六维之一（合法：${MATRIX_READ_DIMS.join('／')}）`);
                }
                if (seenRead.has(entry))
                    fail(`${where}.read`, `同一维重复出现「${entry}」（S 是集合，不许重复计权）`);
                seenRead.add(entry);
            });
            const key = `${act}｜${dim}`;
            if (seen.has(key))
                fail(`${where}`, `同一腿同一格重复「${key}」（一格只许一条 S）`);
            seen.add(key);
        });
    }
}
/**
 * **装载规范化**：先跑 {@link assertActMatrix}（坏件照抛），再把每格冻成规范形状
 * （只保留白名单四键；`read` 去重后的数组按原顺序）。
 */
export function normalizeActMatrix(file) {
    assertActMatrix(file);
    const legs = {};
    for (const leg of MATRIX_LEGS) {
        const legFile = file.legs[leg];
        legs[leg] = Object.freeze({
            endpoint: legFile.endpoint,
            readFrom: legFile.readFrom,
            dims: Object.freeze([...legFile.dims]),
            cells: Object.freeze(legFile.cells.map((cell) => Object.freeze({
                act: cell.act, dim: cell.dim, read: Object.freeze([...cell.read]), basis: cell.basis,
            }))),
        });
    }
    return Object.freeze({
        version: file.version,
        _meta: Object.freeze({ ...file._meta }),
        _formula: file._formula,
        legs: Object.freeze(legs),
    });
}
//# sourceMappingURL=matrix-fn.js.map