import { parseContinuationAnswerOf } from '../core/memory/expectation-continuation.js';
/** 期待续判最多问几次（首次 ＋ 2 次带原因重问）。 */
export const CONTINUATION_MAX_ATTEMPTS = 3;
/** 答案里所有 ref（链的 refs、新事件的 refs、闭合链的 refs）。 */
function refsOfAnswer(answer) {
    const out = [];
    const chains = Array.isArray(answer.chains) ? answer.chains : [];
    for (const chain of chains) {
        if (Array.isArray(chain.refs))
            out.push(...chain.refs);
    }
    const events = Array.isArray(answer.newEvents) ? answer.newEvents : [];
    for (const event of events)
        if (Array.isArray(event.refs))
            out.push(...event.refs);
    return out;
}
function retryMessageOf(reason, allowedRefs) {
    return [
        '【上一轮被拒的原因】',
        reason,
        '【材料里可引用的 ref（只能从这里取）】',
        allowedRefs.length === 0 ? '（这一段没有可用 ref ⇒ 不要写 refs）' : allowedRefs.join('、'),
        '按上面那条原因改一次，仍然只输出那一个 JSON 对象。',
    ].join('\n');
}
/**
 * 问一次；不合格就带原因再问（≤{@link CONTINUATION_MAX_ATTEMPTS} 次）。
 * 两道闸：① 解析不过；② 解析过了但 **refs 里有材料里没有的**（证据必须能回源）。
 */
export async function askContinuationOf(input) {
    const parse = input.parse ?? parseContinuationAnswerOf;
    const known = new Set(input.allowedRefs);
    let lastReason = '';
    let raw = '';
    for (let attempt = 1; attempt <= CONTINUATION_MAX_ATTEMPTS; attempt += 1) {
        const messages = lastReason === ''
            ? input.messages
            : [...input.messages, { role: 'user', content: retryMessageOf(lastReason, input.allowedRefs) }];
        try {
            raw = await input.llm.complete({ system: input.system, messages, deadline: input.deadline });
        }
        catch (error) {
            return { raw, answer: null, calls: attempt, error: `模型调用失败：${error instanceof Error ? error.message : String(error)}` };
        }
        let answer;
        try {
            answer = parse(raw);
        }
        catch (error) {
            lastReason = `形状不合：${error instanceof Error ? error.message : String(error)}`;
            continue;
        }
        const unknown = refsOfAnswer(answer).filter((ref) => !known.has(ref));
        if (unknown.length > 0) {
            lastReason = `refs 里引用了材料里不存在的 ref：${[...new Set(unknown)].join('、')}`;
            continue;
        }
        return { raw, answer, calls: attempt, error: null };
    }
    return { raw, answer: null, calls: CONTINUATION_MAX_ATTEMPTS, error: `${String(CONTINUATION_MAX_ATTEMPTS)} 次都没过：${lastReason}` };
}
//# sourceMappingURL=expectation-continuation-ask.js.map