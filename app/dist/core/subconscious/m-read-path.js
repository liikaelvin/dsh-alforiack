/**
 * core/subconscious/m-read-path.ts —— **实时出文本的唯一入口：只看 `m`**（F-07 的接线件）
 *
 * ## 出处
 * - `team/spec-forgetting.md:36`「**实时**：只看 `m`」；`:37`「**可读度**：只在**睡眠结算**时算」
 *   —— 可读度台账 `f` **不进实时**（`./erode-settle.ts` 才是它的归处）。
 * - `team/spec-forgetting.md:8`「细节存全文，按细节自身的性质算一个模糊度，**按比例**把它最不重要的意群替换成乱码」
 *   ＋`:53-55`（单位＝意群、按重要程度从最不重要的开始丢）＝`./detail-m-erosion.ts` 的既有口径，本件不复制算式。
 * - 丢序的来源＝`./sense-importance.ts`（F-14／S-03）：本件只把它接成 `recall.ts:161-167` 要的 `orderOf` 形状。
 *
 * ## 本件只做三件事（不新造判据）
 * 1. `realtimeDetailViewOf`：**一条细节的实时读出**，唯一实现仍是 `recall.ts:385` 的 `detailViewOf`
 *    （本件不写第二份侵蚀／贴图逻辑）。走没走 `m` **显式交出**（`path`／`mNotRunReason`），
 *    **不是**悄悄回退：没注入 `mErosion` ⇒ `path='ledger'` 且给出原因串。
 * 2. `mErosionInjectionOf`：把「曲线参数＋龄期＋重要度序」拼成 `RecallMErosion`（注入面）。
 *    **一个数都不给**：四参数来自 `RETENTION_PARAM_PENDING`（`numeric/retention-curve.ts:67`，产品链一个数都没有），
 *    龄期与焦点都由调用方给（本件不读时钟、不自造焦点）。
 * 3. `M_EROSION_NOT_INJECTED_REASON`：不注入时的**留痕**原因串（写进 `PipelineResult.mErosionNotRun`）。
 *
 * ## 边界（如实登记）
 * - **不把产品默认翻成 `m`**：翻默认需要四个参数的点值（`mem.retention_floor_by_level`／`_tau0_seconds`／
 *   `_weight_coeff`／`_shock_factor`），仓内一个都没有，`numeric/undetermined.ts` 铁律禁止自造
 *   ⇒ 本件只到「注入即只走 `m`；不注入＝原路 ＋ 留痕」。
 * - **一行不改**的件：`./erode.ts`（档序）、`./erode-by-m.ts`（按序丢）、`./detail-m-erosion.ts`（按 `m` 渲染）、
 *   `./erode-settle.ts`（可读度的归处）、`./readability.ts`（台账只读）、`./turn-write.ts`（写入口仍是 5 条）。
 * - **不静默**：入参键不符／`mErosion` 形状不对／注入后读出却不在 `m` 支路 ⇒ 抛并点名。
 *
 * ## 追加 H145·sw：把 token 显著性档表（`salience`）接进丢序〔以上各段一字未删，以本段为准〕
 *
 * H142 把丢序主判据换成 token 显著性四档（`./sense-importance.ts`），但 `orderOf` 一直**没往
 * `senseImportanceOrder` 里传 `salience`** ⇒ 全档为 `null`、本键恒并列 ⇒ 实盘丢序退化成位置序。
 * 本件补上这一格：
 * - `MInjectionInput.salience?`（可选，形状＝`../memory/token-significance.ts` 的 `SalienceTable`）——
 *   **档表由调用方给**，本件不读数据件、不判档（判定归 `../memory/token-two-tier.ts:salienceTableOf`）。
 * - 给了 ⇒ `orderOf` 原样转交（`senseImportanceOrder({…, salience})`）；不给 ⇒ **逐字退回 H142 前行为**
 *   （全档 `null`、旧两键序），旧调用方逐字兼容。
 * - **本件不补默认档**：取不到档的意群由 `sense-importance.ts` 按 `SENSE_IMPORTANCE_DEFAULT_TIER`
 *   （`low`）处理，逐意群的「有没有档」只能由调用方数（`shadow-read.ts` 的 `salience` 读数格）。
 * - **不改**四档定义、切分、曲线：本段只多传一个入参。
 *
 * ## 追加 〔H150·mw〕合并词中心名词定档也由装配点注入〔以上各段一字未删，以本段为准〕
 *
 * 档表查不到的意群（「修饰语＋名词」这类合并词）原先一律落默认档 `low`。本段多一格可选入参：
 * - `MInjectionInput.compoundTierOf?`（`sense-importance.ts:CompoundTierLookup` 的结构化函数类型）——
 *   **由装配点给**（本体＝`core/memory/compound-tier.ts:resolveCompoundTier`，`core/salience-wire.ts` 的
 *   `reading.compoundTierOf`）；本件不判档、不建解析器。
 * - 给了就沿 `orderOf` 原样转交 `senseImportanceOrder({…, compoundTierOf})`；不给 ⇒ 逐字退回改前行为。
 * - 与 `salience` 的关系由 `sense-importance.ts` 自己校验（只给解析器不给档表 ⇒ 抛），本件不重复判定。
 */
import { requireRetentionParams } from '../numeric/retention-curve.js';
import { assertSalienceTable } from '../memory/token-significance.js';
import { detailViewOf } from './recall.js';
import { assertDetail } from './model.js';
import { assertReadabilityLedger, senseKey } from './readability.js';
import { senseImportanceOrder } from './sense-importance.js';
/** 统一抛法（同仓 subconscious 风格）。 */
function fail(message) {
    throw new Error(`[subconscious] ${message}`);
}
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
/**
 * **没走 `m` 的原因串**（不注入 `mErosion` 时由调用方记进读数；本件不把它当错误）。
 * 只说事实：产品链上没有那四个数、龄期与丢序只能由调用方给。
 */
export const M_EROSION_NOT_INJECTED_REASON = '实时渲染未走 m：未注入 mErosion（曲线四参数 mem.retention_floor_by_level／_tau0_seconds／_weight_coeff／'
    + '_shock_factor 在产品链无来源，龄期与意群丢序须调用方给）⇒ 本轮原路按可读度台账 f 出文本'
    + '（spec-forgetting.md:36「实时：只看 m」尚未成为产品默认）';
/** `realtimeDetailViewOf` 的入参键集（三个必填，一个可选）。 */
const REALTIME_REQUIRED_KEYS = ['detail', 'senseGroups', 'ledger'];
const REALTIME_OPTIONAL_KEYS = ['mErosion'];
function assertRealtimeKeys(value) {
    const keys = Object.keys(value);
    for (const key of keys) {
        if (!REALTIME_REQUIRED_KEYS.includes(key) && !REALTIME_OPTIONAL_KEYS.includes(key)) {
            fail(`实时读出有多余的键：${JSON.stringify(key)}（只认 ${[...REALTIME_REQUIRED_KEYS, ...REALTIME_OPTIONAL_KEYS].join('/')}）`);
        }
    }
    for (const key of REALTIME_REQUIRED_KEYS) {
        if (!keys.includes(key))
            fail(`实时读出缺键：${JSON.stringify(key)}（必填 ${REALTIME_REQUIRED_KEYS.join('/')}）`);
    }
}
/**
 * **实时出一条细节的文本**（F-07 的唯一入口）。
 *
 * - 注入 `mErosion` ⇒ 只走 `m` 支路（`./detail-m-erosion.ts` 现算 `m`，按 `./sense-importance.ts` 的序从最不重要开始丢）；
 *   台账 `f` **不参与**（`detailMViewOf` 不读它）；
 * - 不注入 ⇒ 原路（台账支路）**逐字不变**，并把原因串交出（`mNotRunReason`），不冒充「已走 m」。
 */
export function realtimeDetailViewOf(input) {
    if (!isRecord(input))
        fail(`实时读出须为对象：${JSON.stringify(input)}`);
    assertRealtimeKeys(input);
    const detail = input['detail'];
    assertDetail(detail);
    const groups = input['senseGroups'];
    if (!Array.isArray(groups))
        fail(`实时读出.senseGroups 须为数组：${JSON.stringify(groups)}`);
    const ledger = input['ledger'];
    assertReadabilityLedger(ledger);
    const mErosion = input['mErosion'];
    if (mErosion === undefined) {
        const view = detailViewOf(detail, groups, ledger);
        return Object.freeze({ path: 'ledger', view, mNotRunReason: M_EROSION_NOT_INJECTED_REASON });
    }
    const view = detailViewOf(detail, groups, ledger, mErosion);
    if (view.path !== 'm-erosion' || view.mReading === undefined) {
        fail(`注入 mErosion 后读出却不在 m 支路上（view.path=${String(view.path)}，mReading=${view.mReading === undefined ? '无' : '有'}）`
            + '——两条支路不许悄悄互换');
    }
    return Object.freeze({ path: 'm-erosion', view, mNotRunReason: null });
}
/** `mErosionInjectionOf` 的入参键集（五个必填，三个可选：`focusHits`／`salience`／`compoundTierOf`）。 */
const INJECTION_REQUIRED_KEYS = ['params', 'elapsedSecondsOf', 'ledger', 'emotionStrengthOf', 'coveredOf'];
const INJECTION_OPTIONAL_KEYS = ['focusHits', 'salience', 'compoundTierOf'];
function assertInjectionKeys(value) {
    const keys = Object.keys(value);
    for (const key of keys) {
        if (!INJECTION_REQUIRED_KEYS.includes(key) && !INJECTION_OPTIONAL_KEYS.includes(key)) {
            fail(`m 注入面有多余的键：${JSON.stringify(key)}（只认 ${[...INJECTION_REQUIRED_KEYS, ...INJECTION_OPTIONAL_KEYS].join('/')}）`);
        }
    }
    for (const key of INJECTION_REQUIRED_KEYS) {
        if (!keys.includes(key))
            fail(`m 注入面缺键：${JSON.stringify(key)}（必填 ${INJECTION_REQUIRED_KEYS.join('/')}）`);
    }
}
/** 焦点集校验（只校验形状；「是不是本批的键」由排序件逐细节校验）。 */
function focusSetOf(raw) {
    if (raw === undefined)
        return Object.freeze([]);
    if (!Array.isArray(raw))
        fail(`m 注入面.focusHits 须为意群键数组：${JSON.stringify(raw)}`);
    const seen = new Set();
    for (const key of raw) {
        if (typeof key !== 'string' || key === '')
            fail(`m 注入面.focusHits[] 须为非空意群键：${JSON.stringify(key)}`);
        if (seen.has(key))
            fail(`m 注入面.focusHits 含重复意群键：${JSON.stringify(key)}`);
        seen.add(key);
    }
    return Object.freeze([...seen]);
}
/**
 * **把「参数＋龄期＋重要度序」拼成 `recall.ts:161-167` 的 `RecallMErosion`**（注入面）。
 *
 * `orderOf` 逐细节调 `senseImportanceOrder`（全序、升序＝最不重要在前）：焦点集是**跨细节**的，
 * 故只把属于这条细节的键交下去（键口径＝`senseKey`，`./readability.ts:101`）。
 * 〔H145〕`salience`（档表）给了就原样转交——这就是「丢序主判据＝token 显著性四档」真正生效的那一格。
 */
export function mErosionInjectionOf(input) {
    if (!isRecord(input))
        fail(`m 注入面须为对象：${JSON.stringify(input)}`);
    assertInjectionKeys(input);
    const params = requireRetentionParams(input['params']);
    const elapsedSecondsOf = input['elapsedSecondsOf'];
    if (typeof elapsedSecondsOf !== 'function') {
        fail(`m 注入面.elapsedSecondsOf 须为函数（龄期由调用方给，本件不读时钟）：${JSON.stringify(elapsedSecondsOf)}`);
    }
    const emotionStrengthOf = input['emotionStrengthOf'];
    if (typeof emotionStrengthOf !== 'function') {
        fail(`m 注入面.emotionStrengthOf 须为函数（情绪强度由调用方给，缺了算不出情绪调制）：${JSON.stringify(emotionStrengthOf)}`);
    }
    const coveredOf = input['coveredOf'];
    if (typeof coveredOf !== 'function') {
        fail(`m 注入面.coveredOf 须为函数（该细节是否被 ≥1 个记忆点绑定；缺了算不出下界 L）：${JSON.stringify(coveredOf)}`);
    }
    const ledger = input['ledger'];
    assertReadabilityLedger(ledger);
    const focusHits = focusSetOf(input['focusHits']);
    // 〔H145〕档表：给了就校验形状（不合法 ⇒ 由 `assertSalienceTable` 抛并点名），不给 ⇒ 不转交（旧序）。
    const salienceRaw = input['salience'];
    let salience;
    if (salienceRaw !== undefined) {
        assertSalienceTable(salienceRaw);
        salience = salienceRaw;
    }
    // 〔H150·mw〕合并词定档查口：只校验形状（词形 → {tier} 的函数），不给 ⇒ 不转交（旧序）。
    const compoundRaw = input['compoundTierOf'];
    if (compoundRaw !== undefined && typeof compoundRaw !== 'function') {
        fail(`m 注入面.compoundTierOf 须为函数（词形 → {tier}）：${JSON.stringify(compoundRaw)}`);
    }
    const compoundTierOf = compoundRaw === undefined ? undefined : compoundRaw;
    return Object.freeze({
        params,
        elapsedSecondsOf,
        emotionStrengthOf,
        coveredOf,
        orderOf: (detail, senseGroups) => {
            const keys = new Set();
            for (const group of senseGroups)
                keys.add(senseKey(group.sentenceId, group.start));
            const scoped = focusHits.filter((key) => keys.has(key));
            return senseImportanceOrder({
                senseGroups,
                ledger,
                ...(scoped.length === 0 ? {} : { focusHits: scoped }),
                ...(salience === undefined ? {} : { salience }),
                ...(compoundTierOf === undefined ? {} : { compoundTierOf }),
            });
        },
    });
}
//# sourceMappingURL=m-read-path.js.map