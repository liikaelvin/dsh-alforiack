/**
 * core/memory/tidy-params.ts —— 〔memory-v2·R4〕**整理链的模型调用参数**（取料口，只读一个数据件）
 *
 * ## 为什么从这个名字的文件里来
 * 这些参数原来在 `app/data/tidy-vote.json:params`（跟着投票机一起放的）。规格 §11.2 废弃 `tidy-vote`
 * 之后，它们不属于投票、只属于「怎么调模型整理」⇒ 搬到 `app/data/tidy-params.json`，**值一个没改**。
 *
 * ## 纪律
 * - 只读一个数据件；缺件／坏 JSON／字段不合 ⇒ 抛，不兜底（同 `forget-ttl.ts`）；
 * - **这里没有 `runs`**：单跑直采（所有者 2026-11-29）写死在代码里。要恢复多跑＝恢复投票机＝设计变更；
 * - 三档遗忘 TTL 不在这里（在 `app/data/forget-ttl.json`）。
 */
import { readFileSync } from 'node:fs';
function fail(message) {
    throw new Error(`[tidy-params] ${message}`);
}
/** 数据件路径（相对 cwd，与其它数据件同一套口径）。 */
export const TIDY_PARAMS_FILE = 'app/data/tidy-params.json';
/** 缺省快照（与数据件同值；自检逐项比对用）。 */
export const TIDY_PARAMS_DEFAULTS = Object.freeze({
    retriesPerRun: 3,
    summaryMaxChars: 30,
    maxTokens: 16000,
    reasoningEffort: 'low',
    temperature: 0,
});
function intOf(value, where, min, max) {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
        fail(`${where} 须为 ${String(min)}..${String(max)} 的整数：${JSON.stringify(value)}`);
    }
    return value;
}
/** 解析数据件（纯函数；形状不对即抛）。 */
export function parseTidyParams(raw, source = TIDY_PARAMS_FILE) {
    if (raw === null || typeof raw !== 'object')
        fail(`数据件 ${source} 顶层须为对象`);
    const bag = raw;
    if (bag['kind'] !== 'tidy-params')
        fail(`数据件 ${source} 的 kind 应为 'tidy-params'：${JSON.stringify(bag['kind'])}`);
    const params = bag['params'];
    if (params === null || typeof params !== 'object')
        fail(`数据件 ${source} 缺 params 对象`);
    const p = params;
    const effort = p['reasoningEffort'];
    if (effort !== 'low' && effort !== 'medium' && effort !== 'high') {
        fail(`${source}:params.reasoningEffort 只能是 low／medium／high：${JSON.stringify(effort)}`);
    }
    const temperature = p['temperature'];
    if (typeof temperature !== 'number' || !Number.isFinite(temperature) || temperature < 0 || temperature > 2) {
        fail(`${source}:params.temperature 须为 0..2 的有限数：${JSON.stringify(temperature)}`);
    }
    return Object.freeze({
        retriesPerRun: intOf(p['retriesPerRun'], `${source}:params.retriesPerRun`, 0, 3),
        summaryMaxChars: intOf(p['summaryMaxChars'], `${source}:params.summaryMaxChars`, 1, 200),
        maxTokens: intOf(p['maxTokens'], `${source}:params.maxTokens`, 1, 200000),
        reasoningEffort: effort,
        temperature,
    });
}
let cache = null;
/** 读 `app/data/tidy-params.json`（缺件／坏 JSON／字段不合 ⇒ 抛）。 */
export function loadTidyParams(file = TIDY_PARAMS_FILE) {
    if (cache !== null && cache.file === file)
        return cache.params;
    let text;
    try {
        text = readFileSync(file, 'utf8');
    }
    catch (error) {
        fail(`读不到 ${file}（${error instanceof Error ? error.message : String(error)}）`);
    }
    let parsed;
    try {
        parsed = JSON.parse(text.replace(/^\uFEFF/u, ''));
    }
    catch (error) {
        fail(`${file} 不是合法 JSON：${error instanceof Error ? error.message : String(error)}`);
    }
    const params = parseTidyParams(parsed, file);
    cache = Object.freeze({ file, params });
    return params;
}
/** 自检用：清缓存。 */
export function clearTidyParamsCache() {
    cache = null;
}
//# sourceMappingURL=tidy-params.js.map