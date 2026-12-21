/**
 * core/tool-steps.ts —— **带工具的步骤循环**（照 `@deepseek-ai/dsh-agent-loop` 的形状）
 *
 * ## 参考与取舍
 * DSH 的 agent 循环每个步骤：发会话历史 ＋ 可见工具 schema → 模型回台词或 `tool_calls`
 * → 调用的**事实**追加进会话 → 下一步从会话重新派生 → 直到出最终台词。
 * 本件把这一步循环收在 `Llm` 的包装里：**说话那一次调用就带 tools**，不再另起「事后工具回合」。
 *
 * 与 DSH 的差异（如实写）：DSH 的会话是持久日志、每步重新派生 prompt；我们这里的
 * `LlmRequest` 是一次性传入（system ＋ messages），所以本件把「调用与结果」追加进**本轮消息流**，
 * 只在这一轮里可见；跨轮的事实仍由剧本/聊天记录承载。
 *
 * ## 纪律（同 DSH）
 * - **工具失败不关闭这一轮**：每条调用都有结果（成功或错误文本），模型看见后自己决定怎么说；
 * - 步数有上限（默认 3），到顶就用最后一次文本返回，不静默丢；
 * - 纯调度：不读盘、不取时钟；执行器由调用方注入。
 */
/** 默认步数上限（模型最多连着调几批工具；到顶就用最后一段文本收）。 */
export const TOOL_STEP_LIMIT = 3;
/** 把一次调用的结果变成 `role:'tool'` 的消息。 */
function toolMessages(results) {
    return results.map((result) => ({ role: 'tool', toolCallId: result.id, content: result.content }));
}
/** assistant 那条（带 tool_calls，内容可能是空串——模型只说「我去查」）。 */
function assistantMessage(text, calls) {
    return { role: 'assistant', content: text, toolCalls: calls };
}
/**
 * 用一个「带工具步骤」的 Llm 包住真的端口。
 *
 * 每次调用：补上 `tools` → 收集 `tool_calls` → 有就执行、追加、再调；没有就直接返回文本。
 */
export function withToolSteps(llm, executor, limit = TOOL_STEP_LIMIT, hooks = {}) {
    const wrapped = {
        async complete(request) {
            let messages = request.messages;
            let text = '';
            let pending = 0;
            for (let step = 0; step < limit; step += 1) {
                const calls = [];
                text = await llm.complete({
                    ...request,
                    messages,
                    tools: request.tools ?? executor.specs,
                    onToolCalls: (got) => { calls.push(...got); },
                });
                pending = calls.length;
                if (calls.length === 0)
                    return text;
                const results = executor.execute(calls.map((call) => ({ id: call.id, name: call.name, arguments: call.arguments })));
                messages = [...messages, assistantMessage(text, calls), ...toolMessages(results)];
            }
            // 到顶还在要工具 ⇒ 那几条这次不执行，但**说出来**（不静默丢）。
            if (pending > 0)
                hooks.onExhausted?.(pending);
            return text;
        },
    };
    if (llm.stream !== undefined) {
        const inner = llm.stream.bind(llm);
        wrapped.stream = async (request, onDelta, onReasoning) => {
            let messages = request.messages;
            let text = '';
            let pending = 0;
            for (let step = 0; step < limit; step += 1) {
                const calls = [];
                text = await inner({ ...request, messages, tools: request.tools ?? executor.specs, onToolCalls: (got) => { calls.push(...got); } }, onDelta, onReasoning);
                pending = calls.length;
                if (calls.length === 0)
                    return text;
                const results = executor.execute(calls.map((call) => ({ id: call.id, name: call.name, arguments: call.arguments })));
                messages = [...messages, assistantMessage(text, calls), ...toolMessages(results)];
            }
            if (pending > 0)
                hooks.onExhausted?.(pending);
            return text;
        };
    }
    return wrapped;
}
//# sourceMappingURL=tool-steps.js.map