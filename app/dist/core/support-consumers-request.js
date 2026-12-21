export const REQUEST_ARTIFACT_READERS = [
    {
        /* 〔请求协议·P5〕**提示词渲染**出话前等**记忆库＋断面**（情绪/情感在断面里）；信念库懒建、渲染时才读，
         * 文件不在就不等它（见 `promptRenderWaitKeysOf`）。到本轮 deadline 仍未对齐 ⇒ 可见失败，不用旧版本顶。
         * 这就是「情绪/情感/记忆/信念 → 提示词渲染」那条版本边的落地读者。 */
        id: 'prompt-render-waits-versions',
        kind: 'code',
        anchor: 'app/src/adapters/ui-api-turn-reply.ts:139',
        reads: ['memory-library', 'snapshot'],
    },
    {
        /* 〔请求协议·R5〕**审计读数**：`/request` 每次派发一行（actor/id/ok/code/waited/idempotent），进 stderr。 */
        id: 'request-audit-stderr',
        kind: 'report',
        anchor: 'app/src/adapters/request-route.ts:60',
        reads: ['memory-library'],
    },
];
//# sourceMappingURL=support-consumers-request.js.map