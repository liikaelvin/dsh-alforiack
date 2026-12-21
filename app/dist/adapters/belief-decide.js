import { applyBelief, beliefMemoOf } from '../core/memory/belief.js';
import { unknownRefsOf } from '../core/memory/belief-material.js';
import { renderBeliefPromptOf } from './belief-prompt.js';
/** 单桩判定最多问几次（首次 ＋ 2 次带原因重问）。 */
export const BELIEF_MAX_ATTEMPTS = 3;
/** 把「上一轮被拒的原因」拼成追加的一轮用户消息（只带原因与可用 ref，不重发整份材料）。 */
function retryMessageOf(reason, allowedRefs) {
    return [
        '【上一轮被拒的原因】',
        reason,
        '【本桩材料里可作支撑／反对的 ref（只能从这里取，别的一律不认）】',
        allowedRefs.length === 0 ? '（这一桩没有带原文的条目 ⇒ 不要写 supports／counters）' : allowedRefs.join('、'),
        '按上面那条原因改一次，仍然只输出那一个 JSON 对象。',
    ].join('\n');
}
export async function decideBeliefOf(input) {
    const prompt = renderBeliefPromptOf(input.request.material, input.request.current);
    const promptSize = {
        systemChars: prompt.system.length,
        userChars: prompt.messages.map((message) => message.content).join('').length,
    };
    const allowedRefs = input.request.material.entries.map((entry) => entry.ref);
    let lastReason = '';
    let calls = 0;
    for (let attempt = 1; attempt <= BELIEF_MAX_ATTEMPTS; attempt += 1) {
        const messages = lastReason === ''
            ? prompt.messages
            : [...prompt.messages, { role: 'user', content: retryMessageOf(lastReason, allowedRefs) }];
        calls += 1;
        let raw;
        try {
            raw = await input.llm.complete({ system: prompt.system, messages, deadline: input.deadline });
        }
        catch (error) {
            return { store: input.store, calls, promptSize, applied: null, error: `模型调用失败：${error instanceof Error ? error.message : String(error)}` };
        }
        let decision;
        try {
            decision = input.parse(raw);
        }
        catch (error) {
            lastReason = `形状不合：${error instanceof Error ? error.message : String(error)}`;
            continue;
        }
        /* 引用闸：材料里没有的 ref 一律不认（否则分数可以被凭空写高）。 */
        const unknown = unknownRefsOf({
            refs: decision.refs ?? [],
            counters: decision.counters ?? [],
        }, input.request.material);
        if (unknown.length > 0) {
            lastReason = `refs／counters 里引用了材料里不存在的 ref：${unknown.join('、')}`;
            continue;
        }
        try {
            const memo = beliefMemoOf({ pegId: input.request.peg, entries: input.request.material.entries, chains: input.request.material.chains, params: input.params, at: input.at });
            const applied = applyBelief(input.store, { peg: input.request.peg, face: input.faceOf(input.request.peg), decision, at: input.at, memo });
            return { store: applied.store, calls, promptSize, applied: applied.reading, error: null };
        }
        catch (error) {
            lastReason = `判定落地失败：${error instanceof Error ? error.message : String(error)}`;
        }
    }
    return { store: input.store, calls, promptSize, applied: null, error: `${String(BELIEF_MAX_ATTEMPTS)} 次都没过：${lastReason}` };
}
//# sourceMappingURL=belief-decide.js.map