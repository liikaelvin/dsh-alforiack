/**
 * `ui-api-routes-write.ts` —— **写动作路由装配**（`buildWriteRoutes`；仍恰 5 条写入口）。
 *
 * 按"历史 / 初始化 / 回合"三组装配；handler 实现在各自职责件里（装配只做三组拼接）。
 */
// 〔memory-v2·R10〕插队一句话：窗口登记处（进程内）＋ 队列语义（core 纯件）。
import { pushSteer, steerWindowState } from './steer-bus.js';
import { feedbackHandler } from './ui-api-feedback.js';
import { turnHandler } from './ui-api-turn-handler.js';
import { withTurnSlot } from './turn-slot.js';
import { historyWriteRoutesOf } from './ui-api-history-write.js';
import { initWriteRoutesOf } from './ui-api-init-routes.js';
/** **写动作**（`task-112`）：**只这五条**，且**都在既定动作之内**（见 `WRITE_ACTIONS` 的注释）。 */
export function buildWriteRoutes(config) {
    return [...historyWriteRoutesOf(config), ...initWriteRoutesOf(config), ...turnWriteRoutesOf(config)];
}
/** `/turn`（一轮对话）＋ `/feedback`（采集口）＋ `/turn/steer`（插队一句话）的装配。 */
function turnWriteRoutesOf(config) {
    return [
        // 〔并发〕前台一轮走进程级串行闸：两条 /turn 同时读改写断面会丢更新（详见 `turn-slot.ts`）。
        { method: 'POST', path: '/turn', handler: (request) => withTurnSlot(config.log ?? (() => undefined), () => turnHandler(config, request)) },
        { method: 'POST', path: '/feedback', handler: (request) => feedbackHandler(config, request) },
        {
            method: 'POST',
            path: '/turn/steer',
            handler: (request) => turnSteerHandler(config, request),
        },
    ];
}
function turnSteerHandler(config, request) {
    const body = request.body;
    const text = body !== null && typeof body === 'object' ? body['text'] : undefined;
    const reading = pushSteer(text, config.clock.now().epochSeconds * 1000);
    const state = steerWindowState();
    if (reading.reason === 'no-window') {
        return {
            status: 409,
            body: {
                ok: false,
                code: 'no-turn-in-flight',
                reason: '这一轮已经说完（或还没开始）⇒ 这句没递进去；下一轮再发一次',
                result: { accepted: false, reason: 'no-window', pending: 0, windowId: null },
            },
        };
    }
    if (!reading.accepted) {
        return {
            status: 400,
            body: {
                ok: false,
                code: 'steer-empty',
                reason: 'text 为空（或不是字符串）⇒ 没有可递的话',
                result: { accepted: false, reason: 'empty', pending: state.pending, windowId: state.id },
            },
        };
    }
    return {
        status: 200,
        body: { ok: true, result: { accepted: true, reason: null, pending: reading.pending, windowId: reading.windowId } },
    };
}
//# sourceMappingURL=ui-api-routes-write.js.map