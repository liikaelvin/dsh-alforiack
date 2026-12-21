/**
 * core/memory/topic-agent-line.ts —— 取料：v9 话题线数据结构 ＋ 云端视图（`topicLibraryOf`／`topicContextOf`）。
 */
import { themeContextOf } from './theme-of-event.js';
import { fail, isRecord } from './topic-agent-shared.js';
// ─────────────────────────────────────────────────────────────────────────────
// 参数（与 `app/data/topic-line-schema.json` 及简报同值；自检 T1 逐项比对）
// ─────────────────────────────────────────────────────────────────────────────
/** 数据件路径（只作指针；本件不读文件）。 */
export const TOPIC_LINE_SCHEMA_PATH = 'app/data/topic-line-schema.json';
/** 线的 id 前缀（身份靠 id，名字可迭代）。 */
export const TOPIC_LINE_ID_PREFIX = 'ts:';
/** 喂给云端的每条线「最近 N 条摘要」。 */
export const TOPIC_LINE_RECENT_SUMMARIES = 5;
/** 提示词版本（读数挂载点；H291 起＝v8 三动作版）。 */
export const TOPIC_AGENT_PROMPT_VERSION = 'h291-v8';
/** 模型调用上限（简报硬要求 ≥300）。 */
export const TOPIC_AGENT_MAX_TOKENS = 400;
/** 采样温度。 */
export const TOPIC_AGENT_TEMPERATURE = 0;
/** 思考链开关（简报硬要求必带：不带会空回复）。 */
export const TOPIC_AGENT_THINKING = Object.freeze({ type: 'disabled' });
/** 摘要字数上限（简报逐字 ≤25 字）。 */
export const TOPIC_SUMMARY_MAX_CHARS = 25;
/** 改名理由字数上限（H280 与提示词同值 ≤40 字）。 */
export const TOPIC_RENAME_WHY_MAX_CHARS = 40;
/** 决策理由字数上限（H280 与提示词同值 ≤40 字）。 */
export const TOPIC_WHY_MAX_CHARS = 40;
/** 线名字数上限（团队构造·可调：简报只说「要具体」，本件给一个可校验上界，超了不拦内容只登记）。 */
export const TOPIC_NAME_MAX_CHARS = 12;
/** 虚词表（简报逐字：东西／事情／时候／那个）；线名不得是这些。 */
export const TOPIC_VIRTUAL_WORDS = Object.freeze(['东西', '事情', '时候', '那个']);
/** 一次对话段最多尝试次数＝首次 ＋ 2 次重下（简报逐字 ≤2 次）。 */
export const TOPIC_AGENT_MAX_ATTEMPTS = 3;
/** 对话段直接喂给模型的最大句数：**不设上限**（H285 订正：整段喂）。此常量保留仅为兼容旧读数。 */
export const TOPIC_DIRECT_MAX = Number.POSITIVE_INFINITY;
/** 取料：话题库 → 云端视图（取最近 `TOPIC_LINE_RECENT_SUMMARIES` 条摘要，按线上顺序给）。 */
export function topicLibraryOf(lines) {
    if (!Array.isArray(lines))
        fail(`topicLibraryOf.lines 须为数组：${JSON.stringify(lines)}`);
    const typed = lines;
    return Object.freeze(typed.map((line) => {
        const tail = line.entries.slice(-TOPIC_LINE_RECENT_SUMMARIES);
        return Object.freeze({
            id: line.id,
            name: line.name,
            recentSummaries: Object.freeze(tail.map((entry) => entry.summary)),
            recentEntryIds: Object.freeze(tail.map((entry) => entry.eventId)),
        });
    }));
}
/** 取料：对话段 → 喂模型的句子视图（≤6 句全给；超长取首 2 末 2 并标 truncated）。 */
export function topicContextOf(segment) {
    if (!isRecord(segment) || !Array.isArray(segment.sentences)) {
        fail(`topicContextOf.segment.sentences 须为数组：${JSON.stringify(segment)}`);
    }
    return themeContextOf(segment.sentences);
}
//# sourceMappingURL=topic-agent-line.js.map