/**
 * adapters/model-local-endpoint.ts —— **本地端点的 Llm 接线**（适配层；`task-57`）
 *
 * ## 为什么另起一个适配器（而不是用 `model-remote.ts`）
 * `createRemoteModel` **硬要求凭据**（环境变量缺 ⇒ `reject('missing-credential')`）；
 * 而本机 `llama-server`（`E:\local-ai\runtime\llama-server.exe`，llama.cpp **b11560**）
 * 自述 **no API key**、**仅监听 `127.0.0.1`** ⇒ 用远端适配器**必然失败**。
 * ⇒ 本文件是**同一端口契约（`ports/llm.ts` 的 `Llm`）下的另一个实现**：
 *   **本地、无凭据、OpenAI 兼容**。**不改既有导出语义**（新增文件，不动 `model-remote.ts`）。
 *
 * ## 边界（团队构造 · 文档未载）
 * - 端点形状（`POST /v1/chat/completions`、`choices[0].message.content`）＝**OpenAI 兼容惯例**；
 *   本库文档未载本地端点形态 ⇒ **标团队构造**。
 * - **不发 `authorization` 头**（本地服务无鉴权）；若将来端点要鉴权，**另立单**，不在本文件里加开关。
 * - **不起定时器**：只在**发起前**检查 `request.deadline`（绝对截止时刻）；在途超时待裁（同 `model-remote`）。
 * - **HTTP 能力由宿主注入**（`adapters/http-post.ts` 的 `createHostHttpPost`），不在本文件里发明 `fetch`。
 * - **失败只有一种表示**：`Promise` reject（错误原文保留）。
 */
import { env } from 'node:process';
/** 〔T1〕在途超时：`delay` 给了就与调用赛跑；没给 ⇒ 原样等（只在发起前检查截止时刻的旧口径）。 */
function settleWithDeadline(call, config, deadlineMs) {
    if (config.delay === undefined)
        return call;
    return Promise.race([
        call,
        config.delay(Math.max(0, deadlineMs - config.nowMilliseconds())).then(() => {
            throw new Error('deadline-exceeded(在途超时:已到绝对截止时刻)');
        }),
    ]);
}
/** 本地端点的模型适配器（**无凭据**；OpenAI 兼容）。 */
export function createLocalEndpointModel(config) {
    let lastUsage = null;
    const model = {
        takeUsage: () => lastUsage,
        async complete(request) {
            lastUsage = null;
            const deadlineMs = request.deadline.epochSeconds * 1000; // 发起前检查绝对截止时刻（在途定时器由 settleWithDeadline 管）
            if (config.nowMilliseconds() >= deadlineMs) {
                throw new Error('deadline-exceeded(发起前即已过期)');
            }
            const payload = {
                model: config.model,
                messages: [
                    { role: 'system', content: request.system },
                    ...request.messages.map((message) => ({
                        role: message.role,
                        content: message.content,
                        /* 〔多步〕assistant 的 tool_calls 与 tool 的 tool_call_id 必须原样带回（OpenAI 协议） */
                        ...(message.toolCalls !== undefined && message.toolCalls.length > 0
                            ? {
                                /* 〔协议〕带工具调用的 assistant 消息，正文为空时用 null（OpenAI 形状；空串会被部分端点拒） */
                                content: message.content === '' ? null : message.content,
                                tool_calls: message.toolCalls.map((call) => ({ id: call.id, type: 'function', function: { name: call.name, arguments: call.arguments } })),
                            }
                            : {}),
                        ...(message.toolCallId === undefined ? {} : { tool_call_id: message.toolCallId }),
                    })),
                ],
                stream: false,
            };
            if (config.maxTokens !== undefined)
                payload['max_tokens'] = config.maxTokens;
            if (config.temperature !== undefined)
                payload['temperature'] = config.temperature;
            /* 〔思考等级〕给了才发 `reasoning_effort`（不给 ⇒ 请求体与改前逐字相同）。 */
            if (request.reasoningEffort !== undefined)
                payload['reasoning_effort'] = request.reasoningEffort;
            /* 〔工具直通车〕开了工具才发 tools（不给 ⇒ 请求体与改前逐字相同） */
            if (request.tools !== undefined && request.tools.length > 0)
                payload['tools'] = request.tools;
            /* 〔调试〕`PRODUCT_MODEL_DUMP=<path>` 时把这一次**实际送进模型**的请求写一份
             *（system ＋ messages），供人逐块看提示词。默认关，不影响生产。 */
            const dumpPath = env['PRODUCT_MODEL_DUMP'];
            if (typeof dumpPath === 'string' && dumpPath !== '') {
                try {
                    const { appendFileSync, writeFileSync: writeOnce } = await import('node:fs');
                    const body = `==== request ====\n${JSON.stringify(payload, null, 2)}\n`;
                    void writeOnce;
                    appendFileSync(dumpPath, body, 'utf8');
                }
                catch { /* dump 失败不许影响这一轮 */ }
            }
            const call = config.httpPost({
                url: config.url,
                // 本地路（`headers` 不给）：只发 content-type，不发 authorization（改前口径逐字不变）。
                // 〔R38〕云端路：`headers.authorization` 由调用方从 DSH 凭据取，只进这一处。
                headers: { 'content-type': 'application/json', ...config.headers },
                body: JSON.stringify(payload),
            });
            const response = await settleWithDeadline(call, config, deadlineMs);
            if (response.status < 200 || response.status >= 300) {
                /* 〔诊断〕带一段响应体：400/401 的原因（字段不合法／鉴权）在 body 里，只报状态码看不出问题。 */
                /* 〔思考等级〕端点若因为 `reasoning_effort` 拒收（400/422），错误里点名——不静默当"等级没生效"。 */
                const hint = request.reasoningEffort !== undefined && (response.status === 400 || response.status === 422)
                    ? `（本请求带了 reasoning_effort=${request.reasoningEffort}：该端点可能不支持思考等级）`
                    : '';
                throw new Error(`http-${response.status}${hint}：${String(response.body ?? '').slice(0, 300)}`);
            }
            const parsed = JSON.parse(response.body);
            lastUsage = extractUsage(parsed);
            // 〔⑤ 拒答标识〕把 finish_reason 交出去（调用方没给回调就什么都不做）
            // 〔测试入口〕`PRODUCT_FAKE_FINISH_REASON=refusal` 只在验证时用：让一次真实调用"被拒"，
            // 从而能在不造假内容、不动世界状态的前提下验证"收到拒绝之后我们怎么表现"。
            // 生产不设这个变量 ⇒ 与改前逐字相同。
            const fakeReason = typeof env['PRODUCT_FAKE_FINISH_REASON'] === 'string' ? env['PRODUCT_FAKE_FINISH_REASON'].trim() : '';
            if (request.onFinishReason !== undefined) {
                const reason = fakeReason !== '' ? fakeReason : finishReasonOf(parsed);
                if (reason !== null)
                    request.onFinishReason(reason);
            }
            /* 〔工具直通车〕模型返回 tool_calls ⇒ 逐个交出（name/arguments 原样，解析归调用方） */
            if (request.onToolCalls !== undefined) {
                const calls = toolCallsOf(parsed);
                if (calls.length > 0)
                    request.onToolCalls(calls);
            }
            return extractText(parsed);
        },
    };
    if (config.ssePost !== undefined) {
        const sse = config.ssePost;
        model.stream = async (request, onDelta, onReasoning) => {
            lastUsage = null;
            if (config.nowMilliseconds() >= request.deadline.epochSeconds * 1000)
                throw new Error('deadline-exceeded(发起前即已过期)');
            const payload = {
                model: config.model,
                messages: [
                    { role: 'system', content: request.system },
                    ...request.messages.map((message) => ({
                        role: message.role,
                        content: message.content,
                        /* 〔多步〕assistant 的 tool_calls 与 tool 的 tool_call_id 必须原样带回（OpenAI 协议） */
                        ...(message.toolCalls !== undefined && message.toolCalls.length > 0
                            ? {
                                /* 〔协议〕带工具调用的 assistant 消息，正文为空时用 null（OpenAI 形状；空串会被部分端点拒） */
                                content: message.content === '' ? null : message.content,
                                tool_calls: message.toolCalls.map((call) => ({ id: call.id, type: 'function', function: { name: call.name, arguments: call.arguments } })),
                            }
                            : {}),
                        ...(message.toolCallId === undefined ? {} : { tool_call_id: message.toolCallId }),
                    })),
                ],
                stream: true,
            };
            if (config.maxTokens !== undefined)
                payload['max_tokens'] = config.maxTokens;
            if (config.temperature !== undefined)
                payload['temperature'] = config.temperature;
            /* 〔思考等级〕与 `complete` 同一口径：给了才发（流式那条说话路也吃它）。 */
            if (request.reasoningEffort !== undefined)
                payload['reasoning_effort'] = request.reasoningEffort;
            /* 〔调试〕同 `complete`：`PRODUCT_MODEL_DUMP` 指了就落一份本次真实请求（含流式那条说话路）。 */
            const dumpPathS = env['PRODUCT_MODEL_DUMP'];
            if (typeof dumpPathS === 'string' && dumpPathS !== '') {
                try {
                    const { appendFileSync } = await import('node:fs');
                    appendFileSync(dumpPathS, `==== request(stream) ====\n${JSON.stringify(payload, null, 2)}\n`, 'utf8');
                }
                catch { /* dump 失败不许影响这一轮 */ }
            }
            let text = '';
            let finishReason = null;
            await sse({
                url: config.url,
                headers: { ...config.headers },
                body: JSON.stringify(payload),
                deadlineEpochSeconds: request.deadline.epochSeconds,
                onData: (data) => {
                    if (data === '[DONE]')
                        return;
                    let parsed;
                    try {
                        parsed = JSON.parse(data);
                    }
                    catch {
                        return;
                    } // 非 JSON 帧（心跳等）忽略
                    const choices = parsed.choices;
                    if (!Array.isArray(choices) || choices.length === 0)
                        return;
                    const first = choices[0];
                    // 〔memory-v2·R6〕**思维链**（`reasoning_content`／`reasoning`）：只交给 `onReasoning`，
                    //   **不拼进 `text`**（台词只算 `content`）、不进页面显示（§10.6 思维链不给用户看）。
                    const reasoning = first?.delta?.reasoning_content ?? first?.delta?.reasoning;
                    if (typeof reasoning === 'string' && reasoning !== '')
                        onReasoning?.(reasoning);
                    const content = first?.delta?.content;
                    if (typeof content === 'string' && content !== '') {
                        text += content;
                        onDelta(content);
                    }
                    if (typeof first?.finish_reason === 'string' && first.finish_reason !== '')
                        finishReason = first.finish_reason;
                },
            });
            const fakeReason = typeof env['PRODUCT_FAKE_FINISH_REASON'] === 'string' ? env['PRODUCT_FAKE_FINISH_REASON'].trim() : '';
            const reason = fakeReason !== '' ? fakeReason : finishReason;
            if (reason !== null && request.onFinishReason !== undefined)
                request.onFinishReason(reason);
            return text;
        };
    }
    return model;
}
/** 从响应里取 finish_reason；没有就返回 null（不猜）。 */
function finishReasonOf(payload) {
    if (typeof payload !== 'object' || payload === null)
        return null;
    const choices = payload.choices;
    if (!Array.isArray(choices) || choices.length === 0)
        return null;
    const first = choices[0];
    const reason = typeof first === 'object' && first !== null ? first.finish_reason : undefined;
    return typeof reason === 'string' && reason.trim() !== '' ? reason.trim() : null;
}
/** 从响应里取文本；**取不到即失败**（不猜）。 */
/** 〔工具直通车〕从响应里取 `tool_calls`（OpenAI 形状）；没有 ⇒ 空数组。 */
function toolCallsOf(payload) {
    if (typeof payload !== 'object' || payload === null)
        return [];
    const choices = payload.choices;
    if (!Array.isArray(choices) || choices.length === 0)
        return [];
    const first = choices[0];
    const message = typeof first === 'object' && first !== null ? first.message : undefined;
    const raw = typeof message === 'object' && message !== null ? message.tool_calls : undefined;
    if (!Array.isArray(raw))
        return [];
    const calls = [];
    for (const item of raw) {
        if (typeof item !== 'object' || item === null)
            continue;
        const record = item;
        const fn = typeof record.function === 'object' && record.function !== null ? record.function : undefined;
        const name = fn !== undefined && typeof fn.name === 'string' ? fn.name : '';
        if (name === '')
            continue;
        calls.push({
            id: typeof record.id === 'string' ? record.id : '',
            name,
            arguments: fn !== undefined && typeof fn.arguments === 'string' ? fn.arguments : '{}',
        });
    }
    return calls;
}
function extractText(payload) {
    if (typeof payload !== 'object' || payload === null)
        throw new Error('malformed-response');
    const choices = payload.choices;
    if (!Array.isArray(choices) || choices.length === 0)
        throw new Error('malformed-response(无 choices)');
    const first = choices[0];
    const message = typeof first === 'object' && first !== null ? first.message : undefined;
    const content = typeof message === 'object' && message !== null ? message.content : undefined;
    if (typeof content === 'string')
        return content;
    /* 〔工具直通车〕只回工具调用、正文为 null ⇒ 文本按空串（话由下一轮说；这里不编造） */
    const calls = typeof message === 'object' && message !== null ? message.tool_calls : undefined;
    if (Array.isArray(calls) && calls.length > 0)
        return '';
    throw new Error('malformed-response(无 content)');
}
/** 从响应里取 token 用量；**没有就返回 `null`**（不估算）。 */
function extractUsage(payload) {
    if (typeof payload !== 'object' || payload === null)
        return null;
    const usage = payload.usage;
    if (typeof usage !== 'object' || usage === null)
        return null;
    const prompt = usage.prompt_tokens;
    const completion = usage.completion_tokens;
    if (typeof prompt !== 'number' || typeof completion !== 'number')
        return null;
    const details = usage.prompt_tokens_details;
    const detailCached = typeof details === 'object' && details !== null
        ? details.cached_tokens
        : undefined;
    const cacheRead = usage.prompt_cache_hit_tokens
        ?? usage.cache_read_input_tokens
        ?? usage.cached_tokens
        ?? detailCached;
    return {
        inputTokens: prompt,
        outputTokens: completion,
        ...(typeof cacheRead === 'number' && Number.isFinite(cacheRead) ? { cacheReadInputTokens: cacheRead } : {}),
    };
}
//# sourceMappingURL=model-local-endpoint.js.map