import { createHeartbeatTask } from '../tasks/heartbeat.js';
import { createPeriodConsolidateTask } from '../tasks/period-consolidate.js';
import { createSelfActTask } from '../tasks/self-act.js';
import { createSleepConsolidateTask } from '../tasks/sleep-consolidate.js';
import { createUserInfoTask } from '../tasks/user-info.js';
import { TRIGGER_TASK_IDS } from '../types.js';
/** 任务 id → 造判定件的工厂（**五类一处声明**；工厂只吃自己那格的 `params`）。 */
export const TRIGGER_TASK_FACTORIES = {
    heartbeat: createHeartbeatTask,
    'self-act': createSelfActTask,
    'sleep-consolidate': createSleepConsolidateTask,
    'period-consolidate': createPeriodConsolidateTask,
    'user-info': createUserInfoTask,
};
/** 按数据件造登记器（五类缺一即抛）。 */
export function createRegistry(config) {
    const specs = config.tasks.map((task) => {
        const factory = TRIGGER_TASK_FACTORIES[task.id];
        if (factory === undefined)
            throw new Error(`登记器里没有任务「${task.id}」的判定件工厂（五类任务都要在，不新造任务）`);
        return factory(task.params);
    });
    for (const id of TRIGGER_TASK_IDS) {
        if (!specs.some((spec) => spec.id === id))
            throw new Error(`登记器缺任务「${id}」（五类任务每类都要登记，可以是空实现，但登记必须有）`);
    }
    const specById = new Map(specs.map((spec) => [spec.id, spec]));
    const configById = new Map(config.tasks.map((task) => [task.id, task]));
    const of = (id) => {
        const found = specById.get(id);
        if (found === undefined)
            throw new Error(`登记器里查无任务「${id}」（不猜、不补）`);
        return found;
    };
    return {
        ids: specs.map((spec) => spec.id),
        specs,
        of,
        configOf: (id) => {
            const found = configById.get(id);
            if (found === undefined)
                throw new Error(`数据件里查无任务「${id}」的数据格（不补默认值）`);
            return found;
        },
    };
}
//# sourceMappingURL=registry.js.map