/** 本模块的片区名（＝模块 id）。 */
export const SCHEDULE_ACTION_MODULE_ID = 'schedule-action';
/** 片区数据的 schema。 */
export const SCHEDULE_ACTION_SCHEMA = 'schedule-action/v1';
/**
 * **造作息事件处理器**（`on:['world.sleep','world.wake']`）。
 * @throws 缺 `record`（建库当场抛：没有写口就没有「记忆侧记账」这件事）
 */
export function createScheduleActionModule(deps) {
    if (typeof deps.record !== 'function')
        throw new Error('[schedule-action] 缺注入 record（动作留痕写到哪：adapters/absence-wire.ts:recordScheduleAction）');
    return {
        id: SCHEDULE_ACTION_MODULE_ID,
        on: ['world.sleep', 'world.wake'],
        requires: ['signal.payload.at', 'signal.trace.at'],
        provides: [`cache:${SCHEDULE_ACTION_MODULE_ID}.last`],
        handle({ signal }) {
            const rawAt = signal.payload['at'];
            const at = typeof rawAt === 'number' && Number.isFinite(rawAt) ? rawAt : signal.trace.at;
            const receipt = deps.record({ signalId: signal.id, at });
            const data = {
                schema: SCHEDULE_ACTION_SCHEMA,
                signal: signal.id,
                at,
                written: receipt.written,
                action: receipt.action,
                reason: receipt.reason,
                receipt: receipt.receipt === null ? null : { id: receipt.receipt.id, text: receipt.receipt.text, landed: receipt.receipt.landed },
            };
            const patch = { owner: SCHEDULE_ACTION_MODULE_ID, data: data };
            return { patch: [patch], emits: [] };
        },
    };
}
//# sourceMappingURL=schedule-action.js.map