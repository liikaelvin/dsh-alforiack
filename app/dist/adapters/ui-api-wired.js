/**
 * adapters/ui-api-wired.ts —— **真入口的唯一装配**（`C1`：真入口统一到 `createWiredMain`）
 *
 * ## 改前（`v-chain3` 的 C1 条件：世界消息在真实运行里进不来）
 * 运行入口有两条**各起一套装配**的路：
 * 1. `adapters/ui-api.ts` 的 `createSignalBridge`：`createMain` ＋ **手写**登记一个 `turn` 模块
 *    （`core/main.ts` 的七单触发器**一个都没接**：`lifecycle`／`hibernate`／`dialogue`／`self-act` 全不在分派表里）；
 * 2. 没产出时**回退旧路**（入口直连 `runSnapshotTurn`＋`composeReplyFromReadings`）——旧路与本装配**并存**。
 * ⇒ `createWiredMain` 只在产品装配那一层通，真实运行的 HTTP／CLI 入口**不走它**，`world.said` 折到的承载信号
 * 上**没有**对话模块 ⇒ 「世界消息在真实运行里进不来」。
 *
 * ## 改后（本件就是那条唯一的路）
 * - **`createSignalBridge`**：`createMain` → **`createWiredMain`**。入队的每条外部事件都走同一套装配
 *   （`lifecycle`／`hibernate`／`dialogue`／入口自己的模块）；`dialogue` 的出话体由入口注入（本层不产话）。
 * - **`buildSignalRoutes`**：三条生命周期 `GET`（`/app/open`／`/app/close`／`/tick`）用**同一个** `createSignalBridge`；
 *   `/app/open` 可以带宿主给的 `lastSeenAt`／`deadlineEpochSeconds` ⇒ `hibernate` 产出的世界消息**当场**排进对话链
 *   ⇒ `dialogue` 模块出话 ⇒ 片区 `dialogue` 里读得到那句话（**回执随响应回交**，不假装有回应）。
 * - **旧路已删**：本文件与 `ui-api.ts` 里**没有**「没产出就回退入口直连 pipeline」的分支了；
 *   `createMain` 也不再被入口直接调用（`createWiredMain` 内部用）。
 *
 * ## 本件**不做**的
 * - 不产话、不调模型（出话体 `DialogueCompose` 由入口注入）；
 * - 不写判定（`hibernate`／`lifecycle` 的阈值全在各自单与数据件）；
 * - 不自造截止时刻／不自造 `lastSeenAt`（宿主经查询参数给；不给 ⇒ 那一条按缺项如实报错）。
 * - 写入口集不变：本文件的三条路由**全是 `GET`**（`WRITE_ACTIONS` 一字未动）。
 */
/* ══════════════════════════════════════════════════════════════════════════════════
 * 拆分后的**汇总出口**：实现按职责搬进下面这些件，外部仍从 `ui-api-wired.js` 取同名。
 * - `ui-api-wired-constants.ts`：产品落点常量＋到期结算注入契约
 * - `ui-api-wired-events.ts`：外部事件折法＋默认日志＋JSON 往返＋盘上缓存端口
 * - `ui-api-wired-bridge-types.ts`：入口模块规格／桥配置／报文／桥对象（纯类型）
 * - `ui-api-wired-self-act.ts`：自主行动接线（`buildSelfActWiring`）
 * - `ui-api-wired-turn-post.ts`：`turn.post` 边界件＋`creed.post` 待处理标记
 * - `ui-api-wired-model-gate.ts`：进程级模型并发闸
 * - `ui-api-wired-background.ts`：后台泵／抄写轮／`startBackgroundPostTurn`
 * - `ui-api-wired-turn-chain.ts`：六段片区装配（`turnChainWiringOf`）
 * - `ui-api-wired-bridge-settlement.ts`：到期结算装配（注入表／来源读数／驱动入参）
 * - `ui-api-wired-bridge-modules.ts`：入口模块与 B-29 三只处理器登记
 * - `ui-api-wired-bridge-run.ts`：建桥后的一次「入队→泵→读数」（`run`）
 * - `ui-api-wired-signal-bridge.ts`：`createSignalBridge` 编排（唯一装配）
 * - `ui-api-wired-routes.ts`：三条生命周期路由（`buildSignalRoutes`）
 * ══════════════════════════════════════════════════════════════════════════════════ */
export * from './ui-api-wired-constants.js';
export * from './ui-api-wired-events.js';
export * from './ui-api-wired-bridge-types.js';
export * from './ui-api-wired-self-act.js';
export * from './ui-api-wired-turn-post.js';
export * from './ui-api-wired-model-gate.js';
export * from './ui-api-wired-background.js';
export * from './ui-api-wired-turn-chain.js';
export * from './ui-api-wired-bridge-settlement.js';
export * from './ui-api-wired-bridge-modules.js';
export * from './ui-api-wired-bridge-run.js';
export * from './ui-api-wired-signal-bridge.js';
export * from './ui-api-wired-routes.js';
//# sourceMappingURL=ui-api-wired.js.map