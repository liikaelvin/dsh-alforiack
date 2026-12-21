/**
 * core/ui-contract.ts —— **产品前后端之间的唯一契约**（`t-mx1p6yga-7rcpbx` 第 2 步）
 *
 * ## 为什么要它
 * 现状（所有者 2026-11-29「前端后端好像是割裂的」）：
 * 后端 `adapters/ui-api.ts`（约 3000 行路由）与前端 `team/ui/*.html`（单文件内联 JS）之间
 * **没有共享类型**：页面手写 18 条路径、手拼 body、手解 JSON ⇒ 改一处靠读代码对齐。
 *
 * 这一份把**最常用的两条**（`POST /turn`、`GET /chat/log`）的请求/响应形状收成 TS 类型：
 * - 后端：路由类型从这里取（编译期就能查）；
 * - 前端：`team/ui` 的 fetch 层今后按这份形状写（页面仍是 JS，但形状有唯一出处，可逐页迁移）；
 * - 自检：`app/scripts/check-ui-contract.mjs` 拿它跟页面里真写的字段对照（改漏了会红）。
 *
 * ## 纪律
 * - **只放形状**：不放业务规则、不读盘、不取钟（与 `core/**` 其余件同一条）；
 * - **字段名一字不改**：这是既有线上字段（`result.response`、`log.lines[*].who`…），改它等于改协议；
 * - 新增字段一律**可选**（老页面不传也能跑）。
 */
export {};
//# sourceMappingURL=ui-contract.js.map