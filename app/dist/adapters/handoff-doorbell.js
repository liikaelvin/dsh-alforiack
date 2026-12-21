const headersOf = (config) => ({
    'content-type': 'application/json',
    ...(config.token === undefined || config.token === '' ? {} : { authorization: `Bearer ${config.token}` }),
});
const baseOf = (config) => config.baseUrl.replace(/\/+$/u, '');
/**
 * 造一个 `HandoffSend`：送话 → 轮询取回话 → 返回他那句原话（空串＝到点还没回话，由上层判成「没回话」）。
 *
 * 失败一律**如实抛**（送不出去／门铃不在／回执坏），不返回空串冒充"他没说话"。
 */
export function createDoorbellSend(config) {
    const headers = headersOf(config);
    const base = baseOf(config);
    return async (sessionId, content) => {
        const said = await config.post({
            url: `${base}/handoff/say`,
            headers,
            body: JSON.stringify({
                sessionId,
                ...(content.text === undefined ? {} : { text: content.text }),
                ...(content.path === undefined ? {} : { path: content.path }),
            }),
        });
        if (said.status !== 202 && said.status !== 200) {
            throw new Error(`门铃拒收（HTTP ${String(said.status)}）：${said.body.slice(0, 200)}`);
        }
    };
}
//# sourceMappingURL=handoff-doorbell.js.map