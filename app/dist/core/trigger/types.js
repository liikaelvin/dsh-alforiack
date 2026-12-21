/**
 * core/trigger/types.ts —— **触发器与支持库的公共形状**（纯类型＋两张字面表；零 IO、零读钟）
 *
 * ## 这一件是什么（所有者定稿，逐字）
 * 「只有触发器能写入时间戳。触发器发出带时间戳的请求，进入 main 之后，时间就没有意义了，只是一串编号。」
 * ⇒ 这里定义的就是那个**请求**：`{ task, at, payload }`（＋去重键，供支持库判「同一到期点只发一次」）。
 *
 * ## 为什么 `at` 只有一个来源
 * `TriggerRequest.at` **只能**是 `createTrigger(...).tick()` 那一次读钟的结果（见 `../trigger.ts`）。
 * 各任务的 `request(state, now)` 只产 `payload`，**产不出 `at`** —— 结构上就不给第二条时间源。
 *
 * ## 五类任务（简报逐字：心跳／自主开口／睡眠整理／时段整理／用户信息）
 * 名字表在**这里**（类型层），到期判定／请求体／去重键在 `./support/registry.ts` 一处声明，
 * 数值与顺序在 `app/data/trigger-config.json`（团队构造·待确认）。
 */
/**
 * 五类任务 id（简报顺序；**发出顺序不取这张表**，取数据件的 `order`，见 `support/order.ts`）。
 *
 * ## 改名留档〔B-33〕
 * 第二格原为 `'self-initiate'`（自主开口），按 `team/DECISIONS-xinyun.md` #70② 改名为 `'self-act'`（自主行动）。
 * 旧名只在本注留档：代码／数据件／信号名／片区名里已无它（判据：`app/scripts/b33-self-act-check.mjs` ①）。
 */
export const TRIGGER_TASK_IDS = [
    'heartbeat',
    'self-act',
    'sleep-consolidate',
    'period-consolidate',
    'user-info',
];
/** 是不是五类任务之一（收窄；未知串一律 false，不猜、不自动登记）。 */
export function isTriggerTaskId(value) {
    return typeof value === 'string' && TRIGGER_TASK_IDS.includes(value);
}
/** 空状态（第一次运行／状态丢失）：每格 `{lastAt:null, seen:[]}`。 */
export const EMPTY_TRIGGER_STATE = {
    heartbeat: { lastAt: null, seen: [] },
    'self-act': { lastAt: null, seen: [] },
    'sleep-consolidate': { lastAt: null, seen: [] },
    'period-consolidate': { lastAt: null, seen: [] },
    'user-info': { lastAt: null, seen: [] },
};
//# sourceMappingURL=types.js.map