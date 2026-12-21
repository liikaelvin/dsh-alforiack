/**
 * core/subconscious/detail-forgetting-payload.ts —— **细节遗忘载荷**（正文／weight／情绪两维／冲击／巩固级别）
 *
 * ## 出处（逐条）
 * - `team/spec-forgetting.md:12`「算在每个细节上，不写在每个意群上」⇒ 载荷挂在**细节**上，不挂在意群上；
 * - `:13-16` 式：`保留率 = 艾宾浩斯曲线(龄期) × 情绪调制 × 激活叠加`、`m = 1 − 保留率`（曲线本体在
 *   `core/numeric/retention-curve.ts`，本件**只承载输入字段**）；
 * - 简报逐字：「细节载荷结构：正文／weight／情绪标签两维／冲击布尔／巩固级别；τ 与 L 由参数常量算」；
 * - 情绪两维的上限用**既有常量** `EMOTION_TAG_LIMIT`（`./emotion-tag.ts:61-64`，＝2，「最强的 1–2 维」）；
 * - 巩固级别三值校验用**既有件** `core/memory/consolidation-level.ts:21-33` 的 `requireConsolidationLevel`。
 *
 * ## 为什么不加在 `Detail` 上
 * `Detail` 是落盘形状，`assertDetail` 用**严格键集**（`./model.ts:209-219`：`DETAIL_KEYS`／`DETAIL_OPTIONAL_KEYS`）
 * ⇒ 加字段等于改既有落盘形状。而 `weight`／`shock` 在仓里只属于**记忆库条目** `RecallEntry`
 * （`core/memory/evolution.ts:6-14`；尺子 `app/data/memory-schema.json` 的 `blocks.recall`）
 * ——两套结构。故本件做**独立纯数据结构**，与 `Detail` 的关系只是「同一个 `detailId`」。
 *
 * ## 数值纪律
 * 本件**不含任何数值取值**：`weight` 非有限即拒，**不设上下界**（`memory-schema.json` 的 `weight` 是 `range: null`）；
 *   情绪维数上限**只引用**既有常量；巩固级别的 L 点值与 τ 参数一概不在此（在 `retention-curve.ts` 的登记表里，
 *   且**只有 id／理由／出处，没有数**）。
 */
import { requireConsolidationLevel } from '../memory/consolidation-level.js';
import { EMOTION_TAG_LIMIT } from './emotion-tag.js';
/** 统一抛法（同仓 subconscious 风格：前缀标模块，不兜底）。 */
function fail(message) {
    throw new Error(`[subconscious] ${message}`);
}
/** 严格键集（多一键／缺一键即抛）。 */
const PAYLOAD_KEYS = ['detailId', 'text', 'weight', 'emotionTags', 'emotionStrength', 'shock', 'consolidationLevel'];
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
function assertText(value, where) {
    if (typeof value !== 'string' || value.length === 0)
        fail(`${where} 须为非空串：${JSON.stringify(value)}`);
    return value;
}
/** 情绪标签：非空串、条数 ≤ 既有上限、不重复；空数组＝无情绪（合法）。 */
function assertEmotionTagsOf(value, where) {
    if (!Array.isArray(value))
        fail(`${where} 须为数组：${JSON.stringify(value)}`);
    if (value.length > EMOTION_TAG_LIMIT) {
        fail(`${where} 最多 ${EMOTION_TAG_LIMIT} 维（情绪标签上限＝./emotion-tag.ts 的 EMOTION_TAG_LIMIT）：收到 ${value.length} 项`);
    }
    const seen = new Set();
    for (const tag of value) {
        const text = assertText(tag, `${where}[]`);
        if (seen.has(text))
            fail(`${where} 含重复标签：${JSON.stringify(text)}`);
        seen.add(text);
    }
    return Object.freeze([...value]);
}
/**
 * 构造并校验一份遗忘载荷：严格键集、`text` 非空、`weight` 有限（**不设上下界**）、
 * `shock` 为布尔、`consolidationLevel` 走既有 `requireConsolidationLevel`（缺字段不许顶成「普通」）。
 * 通过 ⇒ 返回**冻结副本**；任一不满足 ⇒ 抛并点名哪一项。
 */
export function makeDetailForgettingPayload(input) {
    if (!isRecord(input))
        fail(`细节遗忘载荷不是对象：${JSON.stringify(input)}`);
    const actual = Object.keys(input).sort().join(',');
    const want = [...PAYLOAD_KEYS].sort().join(',');
    if (actual !== want)
        fail(`细节遗忘载荷键不符（应为 ${want}）：${actual}`);
    const detailId = assertText(input['detailId'], '细节遗忘载荷.detailId');
    const text = assertText(input['text'], '细节遗忘载荷.text');
    const weight = input['weight'];
    if (typeof weight !== 'number' || !Number.isFinite(weight)) {
        fail(`细节遗忘载荷.weight 须为有限数（memory-schema.json 的 weight 为 range: null，本件不设上下界）：${JSON.stringify(weight)}`);
    }
    const emotionTags = assertEmotionTagsOf(input['emotionTags'], '细节遗忘载荷.emotionTags');
    const emotionStrength = input['emotionStrength'];
    if (typeof emotionStrength !== 'number' || !Number.isFinite(emotionStrength)) {
        fail(`细节遗忘载荷.emotionStrength 须为有限数（当时情绪强度；spec-forgetting.md:29 的驱动量。缺即抛——不按 0 顶、不默认「无情绪」）：${JSON.stringify(emotionStrength)}`);
    }
    const shock = input['shock'];
    if (typeof shock !== 'boolean')
        fail(`细节遗忘载荷.shock 须为布尔：${JSON.stringify(shock)}`);
    const level = requireConsolidationLevel(input['consolidationLevel']);
    if (level === undefined)
        fail('细节遗忘载荷.consolidationLevel 缺字段：不补默认值（巩固级别只有 普通／重要／核心，资产 L216）');
    return Object.freeze({
        detailId,
        text,
        weight,
        emotionTags,
        emotionStrength,
        shock,
        consolidationLevel: level,
    });
}
//# sourceMappingURL=detail-forgetting-payload.js.map