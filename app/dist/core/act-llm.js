import { ACT_IDS, CERTAINTY_IDS, EMOTION_IDS, FORCE_IDS } from './act-judge.js';
const SYSTEM = [
    '你只做一件事：判断「用户这一句」在对话里属于七种行为中的哪一种。',
    '七种行为：',
    '- 露：表露自己的心情、经历、感受（诉苦、分享、撒娇式自述）',
    '- 给：给出/关心/赞美/安慰对方',
    '- 要：向对方要东西、要回应、要安慰、要陪伴',
    '- 挡：拒绝、拉开距离、不让靠近、划清界限',
    '- 攻：指责、攻击、挑衅、逼问、发火',
    '- 退：退让、回避、害怕、道歉、想离开',
    '- 平：日常陈述，不含以上意图',
    '另外判断：力度（轻/中/重）、确定性（确定/试探）、表达情绪（无/喜/悲/怒/惧/厌/惊）。',
    '只输出一行 JSON，不要解释、不要台词：',
    '{"act":"露|给|要|挡|攻|退|平","force":"轻|中|重","certainty":"确定|试探","emotion":"无|喜|悲|怒|惧|厌|惊"}',
].join('\n');
/** 从模型回复里抽出 JSON（容忍前后有废话）。 */
function jsonOf(raw) {
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start < 0 || end <= start)
        return null;
    try {
        const parsed = JSON.parse(raw.slice(start, end + 1));
        return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed : null;
    }
    catch {
        return null;
    }
}
const membership = (value, allowed) => (typeof value === 'string' && allowed.includes(value) ? value : undefined);
/**
 * 调一次模型做判行（级联第二级）。
 *
 * @throws 模型没回合法 JSON／没给出合法 `act` ⇒ 抛（调用方回退本地并记 gap）。
 */
export async function judgeActByLlm(sentence, llm, options = {}) {
    const text = sentence.trim();
    if (text === '')
        throw new Error('[act-llm] 句子为空');
    /* `LlmRequest` 的形状：`system` 是**顶层字段**（不是 messages[0]），messages 只放对话。 */
    const requestBase = {
        system: SYSTEM + (options.context === undefined || options.context.trim() === ''
            ? ''
            : `\n\n上一句（用于理解承前省略，不要判断它）：${options.context.trim()}`),
        messages: [{ role: 'user', content: text }],
        maxTokens: 64,
        temperature: 0,
    };
    if (options.deadline === undefined)
        throw new Error('[act-llm] 缺绝对截止时刻（调用方须给 deadline）⇒ 本次不调模型判行');
    const request = { ...requestBase, deadline: options.deadline };
    const raw = await llm.complete(request);
    const parsed = jsonOf(raw);
    if (parsed === null)
        throw new Error(`[act-llm] 模型回复里没有 JSON：${JSON.stringify(raw.slice(0, 120))}`);
    const act = membership(parsed['act'], ACT_IDS);
    if (act === undefined)
        throw new Error(`[act-llm] 模型没给出合法 act（读到 ${JSON.stringify(parsed['act'])}，合法：${ACT_IDS.join('／')}）`);
    return Object.freeze({
        act,
        ...(membership(parsed['force'], FORCE_IDS) === undefined ? {} : { force: membership(parsed['force'], FORCE_IDS) }),
        ...(membership(parsed['certainty'], CERTAINTY_IDS) === undefined ? {} : { certainty: membership(parsed['certainty'], CERTAINTY_IDS) }),
        ...(membership(parsed['emotion'], EMOTION_IDS) === undefined ? {} : { emotion: membership(parsed['emotion'], EMOTION_IDS) }),
        raw,
    });
}
/** 本地判定「拿不准」的阈值（第一名与第二名分差小于它 ⇒ 交给模型）。可按实测调。 */
export const ACT_MARGIN_THRESHOLD = 0.5;
/** 当前生效的判行模式（改这里一处；级联代码保留，等数据攒够再切回）。 */
export const ACT_JUDGE_MODE = 'llm';
//# sourceMappingURL=act-llm.js.map