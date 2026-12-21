/**
 * cli/main.ts —— **极简 CLI 宿主**(适配层)
 *
 * 出处:`team/spec-stage1.md` §1(宿主形态:**纯 CLI**;凭证来源:**环境变量**;
 * 核心语言:TypeScript)、§3(最小新增②:极简 CLI 宿主,适配层)。
 *
 * ★ **单进程、零 spawn、零真实定时器**(R-005 / R4):本文件只用 `node:process`
 *   的两个内置对象与 `node:fs`,不起任何子进程,也不读真实时间。
 *
 * ★ **`F`：接统一模型路**（`adapters/model-route.ts`）：`--model local|cloud`（**缺省＝local**），
 *   启动**探活**（本地 `/health`、云端 `/v1/models`）；不可达／缺端点／缺凭证 ⇒ 报错写清缺什么，**绝不退回 stub**。
 *   ★ **`F1` 订正**：原「`--model stub` 仍可用（测试用）」**已取消** —— 桩不得进产品路径；给 `--model stub` ⇒
 *   `resolveModelKind` 直接报错（退出 3）。桩只许出现在负控制脚本 `app/scripts/f1-stub-negcontrol.mjs`。
 *   端点／模型名／凭证变量名由宿主给（`--endpoint`／`--model-name`／环境变量），本文件不发明端点。
 *
 * 用法见 USAGE。退出码:0 成功 · 2 用法错 · 3 模型路不可用(取值未知／探活失败) · 4 输入/组装错 · 1 其它。
 *
 * ## `p2`／`C1`（R-031：改前 → 改后；**产品入口接 main；`C1` 起与 HTTP 入口共用同一套装配**）
 * - **改前**：一句话进来后，**入口里直连** `runSnapshotTurn`＋`composeReplyFromReadings`（信号队列一件没用）。
 * - **`p2` 改后**：入口把这句话翻成 `user.said` **入队** ⇒ `core/main.ts` 的 `pump()` 抽干 ⇒ 登记在 main 上的模块
 *   `turn` 处理并交 patch（落 `app/runtime/cache/turn.json`）⇒ 入口从片区读回本轮产物，**断面仍由入口写盘**。
 *   三行信号日志（入队／逐条处理／泵完）打在标准输出，`trigger` 里带外部事件原名 `user.said`。
 * - **`C1` 改后**：装配从裸 `createMain`＋手写模块，换成 `adapters/ui-api-wired.ts:createSignalBridge`
 *   （内部＝**`createWiredMain`**）——与 HTTP 入口（`/turn`、`/app/open` 等）**同一套装配**；世界消息的出话体
 *   也由本入口注入（`turnBody`，那句话由世界说）。**旧路（没产出就直连 pipeline）已删**：装配没产出＝退出码 4。
 * - **不改的**：打印行与退出码；`--record` 的字段（数据改从片区取回，字段名与语义一字未动）。
 */
export {};
