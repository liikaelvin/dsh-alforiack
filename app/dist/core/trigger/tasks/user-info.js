/**
 * core/trigger/tasks/user-info.ts —— **用户信息**（到期：距上次刷新满 `intervalSeconds`）
 *
 * 一句话：定期把「该刷新她的用户资料了」交出去；查什么、写什么归下游（数据件 `carrier` 取既有的
 * `s8.memory-write`，标团队构造·待确认——换成别的既有 id 只改那一格）。
 *
 * 数值：`intervalSeconds` 取自 `app/data/trigger-config.json`（团队构造·待确认）。
 */
import { dedupeKeyOf } from '../support/dedupe.js';
import { alignedSlot, gapDue } from './gap.js';
import { positiveParam } from './params.js';
export function createUserInfoTask(params) {
    const intervalSeconds = positiveParam(params, 'intervalSeconds', 'user-info');
    return {
        id: 'user-info',
        params,
        isDue(state, now) {
            return gapDue(state.lastAt, now, intervalSeconds);
        },
        request(state, now) {
            return { event: 'user-info', lastAt: state.lastAt, intervalSeconds, dueAt: now };
        },
        dedupeKey(_state, now) {
            return dedupeKeyOf('user-info', alignedSlot(now, intervalSeconds));
        },
    };
}
//# sourceMappingURL=user-info.js.map