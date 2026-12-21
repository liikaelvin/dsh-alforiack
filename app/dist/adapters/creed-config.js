/**
 * adapters/creed-config.ts —— 〔H316〕**信念归纳的参数与提示词装载口（唯一读文件的地方）**
 *
 * ## 为什么在这里
 * `core/memory/omen.ts`／`creed-recommend.ts`／`creed-elect.ts`／`creed-store.ts` 是纯函数（零 I/O）：
 * 阈值、词表、参数、提示词正文全部由调用方注入。本件就是那个调用方的取料口：
 * ```
 * loadOmenConfig()     读 app/data/omen.json    ⇒ OmenConfig（另从 event-points.ts 取 PROMISE 表的正则源串）
 * loadCreedConfig()    读 app/data/creed.json   ⇒ 推荐／选举／形式约束／升核心／成本
 * loadCreedPrompt()    读 prompts/creed-*.v1.md ⇒ {path, body, sha256, chars}
 * ```
 *
 * ## 三条纪律
 * - **单一事实源**：`PROMISE` 表**不复制**——本件从 `core/subconscious/event-points.ts:EVENT_EDGE_TABLES` 取，
 *   与 `event-segmenter.ts` 同一口径（team/spec-memory-arch-v3.md §5「值 import 不复制」）。
 * - **缺项就抛**：数据件里每个数都按 `{value, source|gap}` 登记；`value` 缺、类型不对、数组为空 ⇒ 抛并点名
 *   （不拿缺省值顶，缺省值只会让「谁也没定过这个数」这件事消失）。
 * - **不缓存、不写盘**：每次调用都读一次（参数件小；宁可慢一点，也不让改参数后旧值还在内存里）。
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { EVENT_EDGE_TABLES } from '../core/subconscious/event-points.js';
import { resolvePromptFile } from './prompt-files.js';
/** 数据件路径（可配；本件不自定位）。 */
export const OMEN_CONFIG_FILE = 'app/data/omen.json';
export const CREED_CONFIG_FILE = 'app/data/creed.json';
/** 〔R109〕初始化轴表（13 根轴 id 的**唯一权威**；本件只读，不手抄清单）。 */
export const PRESET_AXIS_FILE = 'app/data/preset-axis.json';
function fail(message) {
    throw new Error(`[creed-config] ${message}`);
}
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
function readJson(file) {
    let text;
    try {
        text = readFileSync(file, 'utf8');
    }
    catch (error) {
        throw new Error(`[creed-config] 读不到 ${file}（工作目录须为工作区根）：${error instanceof Error ? error.message : String(error)}`);
    }
    let parsed;
    try {
        parsed = JSON.parse(text.replace(/^\uFEFF/u, ''));
    }
    catch (error) {
        throw new Error(`[creed-config] ${file} 不是合法 JSON：${error instanceof Error ? error.message : String(error)}`);
    }
    if (!isRecord(parsed))
        fail(`${file} 须为 JSON 对象：${JSON.stringify(parsed)}`);
    return parsed;
}
/** 一条 `{value, source|gap}` 登记的读取：`value` 缺 ⇒ 抛（点名键与出处字段）。 */
function valueOf(container, path) {
    const entry = container[path];
    if (!isRecord(entry))
        fail(`${path} 须为 {value, source|gap} 登记项：${JSON.stringify(entry)}`);
    if (entry.value === undefined)
        fail(`${path} 缺 value（${JSON.stringify(entry)}）`);
    if (entry.source === undefined && entry.gap === undefined)
        fail(`${path} 缺 source 或 gap（参数必须有出处或标为团队构造）`);
    return entry.value;
}
function numberOf(container, path) {
    const value = valueOf(container, path);
    if (typeof value !== 'number' || !Number.isFinite(value))
        fail(`${path}.value 须为有限数：${JSON.stringify(value)}`);
    return value;
}
function stringOf(container, path) {
    const value = valueOf(container, path);
    if (typeof value !== 'string' || value === '')
        fail(`${path}.value 须为非空串：${JSON.stringify(value)}`);
    return value;
}
/** 单价这类**不需要出处字段**的数（出处已在上层 `priceSource` 整段登记）。 */
function plainNumberOf(container, key) {
    const value = container[key];
    if (typeof value !== 'number' || !Number.isFinite(value))
        fail(`${key} 须为有限数：${JSON.stringify(value)}`);
    return value;
}
function wordsOf(container, path) {
    const value = valueOf(container, path);
    if (!Array.isArray(value) || value.length === 0)
        fail(`${path}.value 须为非空字符串数组：${JSON.stringify(value)}`);
    value.forEach((word, index) => {
        if (typeof word !== 'string' || word === '')
            fail(`${path}.value[${String(index)}] 须为非空串：${JSON.stringify(word)}`);
    });
    return Object.freeze(value);
}
/** **征兆参数**（`app/data/omen.json`）：阈值、表态词表、句长上限 ＋ `PROMISE` 表源串。 */
export function loadOmenConfig(file = OMEN_CONFIG_FILE) {
    const root = readJson(file);
    if (root.kind !== 'omen')
        fail(`${file} 的 kind 须为 'omen'：${JSON.stringify(root.kind)}`);
    const params = root.params;
    if (!isRecord(params))
        fail(`${file} 缺 params 段`);
    if (!isRecord(params.statementWords))
        fail(`${file} 缺 params.statementWords 段`);
    const statementWords = Object.freeze({
        declaration: wordsOf(params.statementWords, 'declaration'),
        boundary: wordsOf(params.statementWords, 'boundary'),
    });
    const config = Object.freeze({
        impactTheta: numberOf(params, 'impactTheta'),
        otherHighTheta: numberOf(params, 'otherHighTheta'),
        // 单一事实源：PROMISE 表从事件层取（不复制一份到数据件，免得两处漂）。
        promiseTable: EVENT_EDGE_TABLES.PROMISE,
        statementWords,
        sentenceMaxChars: numberOf(params, 'sentenceMaxChars'),
    });
    if (!Number.isInteger(config.sentenceMaxChars) || config.sentenceMaxChars < 1) {
        fail(`${file}:params.sentenceMaxChars 须为 ≥1 的整数：${JSON.stringify(config.sentenceMaxChars)}`);
    }
    return config;
}
/** 〔R109〕一条读数的轴 id 清单（`preset-axis.json` 的 `axes[]` ＋ `personalityAxes[]`，逐字、不手抄）。 */
export function loadPresetAxisIds(file = PRESET_AXIS_FILE) {
    const root = readJson(file);
    const blocks = ['axes', 'personalityAxes'];
    const ids = [];
    for (const block of blocks) {
        const rows = root[block];
        if (!Array.isArray(rows) || rows.length === 0) {
            fail(`${file} 的 ${block} 应为非空数组（轴清单不从代码里手抄，见 R109 纪律）`);
        }
        rows.forEach((row, index) => {
            if (!isRecord(row) || typeof row['id'] !== 'string' || row['id'] === '') {
                fail(`${file}:${block}[${String(index)}].id 应为非空字符串`);
            }
            ids.push(row['id']);
        });
    }
    const dup = ids.filter((id, index) => ids.indexOf(id) !== index);
    if (dup.length > 0)
        fail(`${file} 的轴 id 重复（axes[] 与 personalityAxes[] 不许重名）：${[...new Set(dup)].join('、')}`);
    return Object.freeze(ids);
}
/** **信念参数**（`app/data/creed.json`）。 */
export function loadCreedConfig(file = CREED_CONFIG_FILE) {
    const root = readJson(file);
    if (root.kind !== 'creed')
        fail(`${file} 的 kind 须为 'creed'：${JSON.stringify(root.kind)}`);
    const params = root.params;
    if (!isRecord(params))
        fail(`${file} 缺 params 段`);
    const prompts = root.prompts;
    if (!isRecord(prompts))
        fail(`${file} 缺 prompts 段`);
    const recommend = params.recommend;
    const elect = params.elect;
    const claimForm = params.claimForm;
    const promote = params.promote;
    const growthRaw = params.growth;
    const demoteRaw = params.demote;
    const cost = root.cost;
    for (const [name, value] of Object.entries({ recommend, elect, claimForm, promote, growth: growthRaw, demote: demoteRaw, cost })) {
        if (!isRecord(value))
            fail(`${file} 缺 params.${name} 段`);
    }
    const costPrice = cost.price;
    if (!isRecord(costPrice))
        fail(`${file} 缺 cost.price 段`);
    const promptPathOf = (key) => {
        const value = prompts[key];
        if (typeof value !== 'string' || value === '')
            fail(`${file}:prompts.${key} 须为非空串：${JSON.stringify(value)}`);
        return value;
    };
    return Object.freeze({
        prompts: Object.freeze({
            recommend: promptPathOf('recommend'),
            elect: promptPathOf('elect'),
            growth: promptPathOf('growth'),
        }),
        recommend: Object.freeze({
            maxTokens: numberOf(recommend, 'maxTokens'),
            temperature: numberOf(recommend, 'temperature'),
            reasoningEffort: stringOf(recommend, 'reasoningEffort'),
            maxAttempts: numberOf(recommend, 'maxAttempts'),
            promptVersion: 'creed-recommend.v1',
        }),
        elect: Object.freeze({
            maxTokens: numberOf(elect, 'maxTokens'),
            temperature: numberOf(elect, 'temperature'),
            reasoningEffort: stringOf(elect, 'reasoningEffort'),
            maxAttempts: numberOf(elect, 'maxAttempts'),
            promptVersion: 'creed-elect.v1',
        }),
        claimForm: Object.freeze({
            claimMaxChars: numberOf(claimForm, 'claimMaxChars'),
            judgmentWords: wordsOf(claimForm, 'judgmentWords'),
            datePattern: stringOf(claimForm, 'datePattern'),
            numberPattern: stringOf(claimForm, 'numberPattern'),
            properNouns: Object.freeze([]),
            duplicateOverlap: numberOf(claimForm, 'duplicateOverlap'),
        }),
        promote: Object.freeze({
            supportsLead: numberOf(promote, 'supportsLead'),
            countersMax: numberOf(promote, 'countersMax'),
            holdDays: numberOf(promote, 'holdDays'),
            // 〔R61b〕容量口径：按面 15 槽（每面 coresPerFace 条）；`coreMax` 已取消，读它就再没有兜底。
            coresPerFace: numberOf(promote, 'coresPerFace'),
            daySeconds: numberOf(promote, 'daySeconds'),
        }),
        growth: Object.freeze({
            dims: wordsOf(growthRaw, 'dims'),
            // 〔R109〕成长的作用面**从感情六维扩到全部初始化轴**（所有者裁定 #52）：13 根轴 id 逐字取数据件。
            axisIds: loadPresetAxisIds(),
            pushMaxAbs: numberOf(growthRaw, 'pushMaxAbs'),
            minFacts: numberOf(growthRaw, 'minFacts'),
            maxFacts: numberOf(growthRaw, 'maxFacts'),
            maxTokens: numberOf(growthRaw, 'maxTokens'),
            temperature: numberOf(growthRaw, 'temperature'),
            reasoningEffort: stringOf(growthRaw, 'reasoningEffort'),
            maxAttempts: numberOf(growthRaw, 'maxAttempts'),
            promptVersion: 'creed-growth.v1',
        }),
        demote: Object.freeze({
            idleMs: numberOf(demoteRaw, 'idleDays')
                * numberOf(demoteRaw, 'daySeconds') * 1000,
        }),
        cost: Object.freeze({
            model: typeof cost.model === 'string'
                ? String(cost.model)
                : 'deepseek-flash',
            price: Object.freeze({
                inputMissPerM: plainNumberOf(costPrice, 'inputMissPerM'),
                inputHitPerM: plainNumberOf(costPrice, 'inputHitPerM'),
                outputPerM: plainNumberOf(costPrice, 'outputPerM'),
                fxUsdCny: plainNumberOf(costPrice, 'fxUsdCny'),
            }),
        }),
    });
}
/** 把数据件里的形式约束配成一份 `ClaimFormLimits`（专名表与桩问句由调用方给）。 */
export function claimFormOf(config, pegQuestion, properNouns = []) {
    return Object.freeze({ ...config.claimForm, pegQuestion, properNouns: Object.freeze([...properNouns]) });
}
/**
 * **读一条提示词正文**（路径来自 `app/data/creed.json:prompts`）。
 *
 * 〔取料口统一〕路径解析走 `prompt-files.ts:resolvePromptFile`（先 cwd/相对路径，再逐级上溯 ≤4 层）：
 * 改前这里直接 `readFileSync(相对路径)` ⇒ 成品（cwd＝`product/`）里 ENOENT、信念链断在②推荐；
 * 现在与整理链（`topic-agent.ts:loadTidyPromptBody`）同一个取料口径，成品自带 `product/prompts/` 即可独立跑。
 */
export function loadCreedPrompt(kind, config) {
    const path = kind === 'recommend'
        ? config.prompts.recommend
        : kind === 'elect' ? config.prompts.elect : config.prompts.growth;
    let body;
    try {
        body = readFileSync(resolvePromptFile(path, '提示词'), 'utf8');
    }
    catch (error) {
        throw new Error(`[creed-config] 读不到提示词 ${path}：${error instanceof Error ? error.message : String(error)}`);
    }
    if (body.trim() === '')
        fail(`提示词 ${path} 为空文件`);
    return Object.freeze({
        path,
        body,
        sha256: createHash('sha256').update(body, 'utf8').digest('hex'),
        chars: body.length,
    });
}
//# sourceMappingURL=creed-config.js.map