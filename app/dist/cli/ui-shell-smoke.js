/**
 * cli/ui-shell-smoke.ts —— PC 端壳的两段 smoke 读数（自 `cli/ui-shell.ts` 按职责分出；纯函数，无副作用）
 *
 * 拆分口径（`fix-lines`，400 行红线）：把「哪几步算通过」的**判据**搬出来成两个纯函数 ——
 * **四步（握手→对话→呈现→清单）**与**她自己的东西（日记／记忆／关系阶段，全 GET）**。
 * 壳只把**已经跑出来的 HTTP 状态码**传进来；本文件**不发请求、不改状态**。返回对象与拆分前**逐键相同**。
 */
/** 四步 smoke 的步名（顺序即页上／留档里的顺序）。 */
export const SMOKE2_STEPS = ['handshake', 'turn', 'present', 'plugins'];
/** 「她自己的东西」三步 smoke 的步名（**全 GET**）。 */
export const SMOKE3_STEPS = ['diary', 'memory', 'relation'];
/** 四步 smoke：握手→对话→呈现→清单。 */
export function buildSmoke2(status) {
    return {
        steps: SMOKE2_STEPS.map((step) => ({ step, status: status[step] })),
        allOk: SMOKE2_STEPS.every((step) => status[step] === 200),
    };
}
/** 「她自己的东西」三步 smoke（日记／长期记忆／关系阶段；**只读**）。 */
export function buildSmoke3(status) {
    return {
        steps: SMOKE3_STEPS.map((step) => ({ step, status: status[step] })),
        allOk: SMOKE3_STEPS.every((step) => status[step] === 200),
    };
}
//# sourceMappingURL=ui-shell-smoke.js.map