#!/usr/bin/env node
/**
 * cli/debug-page.ts —— **开发者调试页（第一批：概览＋单模块）**（`impl-debug`）
 *
 * 照 `app/reports/task-debug-design.md` §4 第 1 批实现：**只读，0 新接口**。
 * - 起本机服务 ⇒ **只用既有 12 条 GET**（`buildAllRoutes` 五组一字未改）；**不发任何 POST**；
 * - 渲染 `ui-api-debug.ts` 的页（**每项一句说明＋文件行号出处**）；缺项如实写「未定／读不到」；
 * - 产出 `<out-dir>/debug-page.html` ＋ `<out-dir>/debug-page.json`（读数与**实际请求清单**，供核验抓指纹）。
 *
 * 用法：`node app/dist/cli/debug-page.js --out-dir <dir> [--port N]`
 * 退出码：0 成功 · 2 用法错 · 4 取数失败。
 *
 * ## `F1` 清桩（R-031：改前 → 改后）
 * - **改前**：`:27` 引桩定义件（`adapters/` 下的那份）、`:113` `llm: 桩工厂()` ⇒ **加载期即拉桩**
 *   （本页只发 GET、从不调模型 ⇒ 桩只是被无端加载）。
 * - **改后**：`llm: createProductModel(...)`——真模型口（懒代理 `http://127.0.0.1:8089`，见 `cli/product-model.ts`；
 *   懒建 ⇒ 本页**零网络**）。**不改的**：只读面、7 条 GET、页与读数一字未动。
 */
export {};
