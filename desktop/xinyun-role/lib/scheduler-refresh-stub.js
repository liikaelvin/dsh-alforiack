/**
 * lib/scheduler-refresh-stub.js —— `core/scheduler.js` 依赖隔离薄桩
 *
 * 背景：已编译 `core/scheduler.js` 只从 `core/refresh.js` 取 `dayKeyAt`/`dayStartOf`，
 * 但 `core/refresh.js` 顶部静态 import `core/proactive-rate.js`，后者传递加载
 * `core/init/snapshot-emotion.js` → `core/init/preset-gen.js`（模块加载期按 cwd 读
 * `app/data/preset-axis.json`）。插件不允许依赖 cwd/process.chdir，因此在加载 scheduler 时
 * 用 node:module 同步 resolve hook 把 refresh 对 proactive-rate 的静态引用指向本桩。
 *
 * 本桩只为满足 refresh.js 的未用导入；若未来调用到 settle 依赖函数，显式抛错点名，不发明默认值。
 */

function unavailable(name) {
  throw new Error(`scheduler-refresh-stub：${name} 属 core/refresh.js:settle 依赖，本轮后台调度只使用 timer/beat，未接 settle`);
}

export function halfLifeHoursOf() { return unavailable('halfLifeHoursOf'); }
export function proactiveRate() { return unavailable('proactiveRate'); }
export function recallThresholdOf() { return unavailable('recallThresholdOf'); }
