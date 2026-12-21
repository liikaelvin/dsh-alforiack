#!/usr/bin/env node
/**
 * cli/serve.ts —— **产品的 HTTP 服务入口**（run R24：把既有链对外提供成 OpenAI 兼容端点）
 *
 * ## 它是什么
 * 起一个**产品服务进程**：同一份 `buildAllRoutes` 装配（`/turn`、初始化四步、只读呈现…全在），
 * **外加**两条 OpenAI 兼容路由（`GET /v1/models`、`POST /v1/chat/completions`），
 * 于是 DSH（或任何 OpenAI 客户端）能把「本产品」当**一个模型**用。
 *
 * ## 与既有入口的分工（不抢它们的活）
 * - `cli/ui-shell.ts`：初始化四步 smoke（固定钟 `NOW`、自测断面）。**不动**。
 * - 本件：**真实墙钟**、**真实 `app/runtime/**`**、**真模型口**（`createProductModel`：端点／模型名从 DSH 配置读）。
 *   即「产品真实路径」的常驻形态。
 *
 * ## 每一格值从哪来（不发明）
 * | 格 | 来源 |
 * |---|---|
 * | 时钟 | **真实墙钟**（`Date.now()`；每次读都现取，不缓存） |
 * | 模型 | `cli/product-model.ts`（env → DSH profile 的 `local-dsh` → 抛） |
 * | 状态文件 | `app/data/prompt-demo-state-a.json`（产品既有状态件；缺 ⇒ 起服务前就抛） |
 * | 断面 | `app/runtime/snapshot.json`（`core/snapshot.ts:SNAPSHOT_FILE`；缺 ⇒ `/turn` 自己报缺） |
 * | 会话档案 | 断面里**已经落盘的** `character.archive`（初始化产出；缺 ⇒ 抛，不拿样例档案顶） |
 * | 端口／token | 宿主给：env `PRODUCT_PORT`（缺省 8099）／`PRODUCT_TOKEN`（缺省 `product-local-token`） |
 * | 每轮预算 | 宿主给：env `PRODUCT_TURN_BUDGET_SECONDS`（缺省 600；与 `cli/ui-shell.ts:HOST_TURN_BUDGET_SECONDS` 同值，**团队构造**） |
 * | 对外模型 id | `PRODUCT_MODEL_ID`（缺省 `character-engine-default`） |
 *
 * ## 用法
 * ```
 * node app/dist/cli/serve.js            # 起服务（前台；Ctrl+C 退）
 * curl -H 'Authorization: Bearer product-local-token' http://127.0.0.1:8099/v1/models
 * ```
 * ⚠️ 两条 `/v1/*` 与其它路由一样**要 Bearer**（`adapters/local-service.ts` 的既有鉴权，未新增免鉴权面）。
 *
 * ## 不做什么（如实登记）
 * - **不初始化**：不替你 `/init/archive|compile|confirm`；断面／状态件是产品既有的，本件只读不造。
 * - **不改任何说话逻辑**：`/v1/chat/completions` 走的就是 `POST /turn` 的 `turnHandler`。
 */
/**
 * `node:process` 的最小声明（`adapters/node-builtins.d.ts`）只声明了本仓已经用过的那几个形状，**没有 `on`**。
 * 按同仓写法**就地补一条**（`core/charter/atomic.ts` 补 `node:fs` 亦如此），不去改公共 d.ts：
 * 这里要的只有「挂一个信号处理器」这一件事。
 */
declare module 'node:process' {
    function on(event: 'SIGINT' | 'SIGTERM', listener: () => void): void;
}
export {};
