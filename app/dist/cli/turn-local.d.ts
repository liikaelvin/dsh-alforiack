#!/usr/bin/env node
/**
 * cli/turn-local.ts —— **对话一轮：默认走真模型（懒代理 `http://127.0.0.1:8089`）**（`task-163`／C3／F1）
 *
 * ## `F1` 清桩（R-031：改前 → 改后）
 * - **改前**：不带 `--model` 或 `--model stub` ⇒ 桩工厂（`adapters/` 下的桩定义件；默认桩，C3「默认行为不变」）；
 *   `--model local` 才走本机端点。桩**是产品入口的默认路径**。
 * - **改后**：不带 `--model` ⇒ **真模型**（`cli/product-model.ts`，懒代理 8089，懒建）；
 *   `--model local` 仍是**显式**本机测试路径（进程内起停 `llama-server`，行为一字未改）；
 *   `--model api` 仍是**未接线**骨架（可见失败）；
 *   **`--model stub` ⇒ 用法错（退出 2）**：桩只许出现在负控制脚本（`app/scripts/f1-stub-negcontrol.mjs`）。
 * - **不改的**：`--deadline` 必填、留档字段形状、`--model local` 的起停与残留核对、退出码表。
 * - **已知红（不在本单写域）**：`app/selfcheck/check-turn-model.mjs` 判的就是「`--model stub` 逃生口」，
 *   本单按硬口径取消该逃生口 ⇒ 那份检查作废，需由写域含 `app/selfcheck/**` 的一单重写（见报告）。
 *
 * ## 口径（C3 回正：默认行为不变＝stub；见 `app/reports/task-c3-recon.md`）
 * ⇒ ⚠️ 上一条**已被 F1 订正**：默认不再是 stub；保留原文只为记录改前口径。
 * - **默认＝stub**：不带 `--model` 或 `--model stub` 走桩（**默认行为与 C3 之前一致**）；
 *   **`--model local` 才走本机端点**（**本地测试路径**，须显式给参数）；
 *   **`--model api`＝API 路线的最小骨架**（`task-c3-impl2`）：只做**读点＋形状**，
 *   **未接线**（**绝不真调云端**；未接线的路径报**未接线**，不许假装成功）；
 *   其他 `--model` 取值 ⇒ **用法错退出 2**（**绝不静默回退**）；
 * - 端点／模型文件来源：环境变量 `DSH_LOCAL_MODEL_SERVER`／`DSH_LOCAL_MODEL_GGUF` 覆盖，兜底为现状字面量；
 * - **复用既有接线**：`adapters/model-local-endpoint.ts`（`Llm`）＋ `adapters/http-post.ts`（产品自有 HTTP）；
 * - **单进程内起停** `llama-server`：起时**隐藏窗口**（规约第 19 条），**跑完必停**并核**残留 0**；
 * - **留档必须**：提示词 ＋ 原始应答 ＋ usage 落 `app/data/**`（文件名带时间戳）；
 * - **失败必须可见**：模型未起／端点不通／超时 ⇒ **报错退出或状态可见**，**绝不静默回退成 stub 冒充成功**。
 *
 * ## M15 留痕（**保留**，2026-10-15 所有者裁定；行号口径＝本段下文所标，2026-10-16 加 `--deadline` 后**整体 +8**）
 * - **本机模型就绪轮询**（`L172`／加参后 `L188`：每 `500ms`、上限 `240×`）为**「事件入口」内的等待**——
 *   它**只在「跑一轮」的触发边界内运行**（`--model local` 且本进程新起服务时的一段有界等待），
 *   **空闲期不运行**（不常驻、不自转、无背景钩子）；`L217`／加参后 `L238` 的收尾等待同理，只在同一边界内。
 * - 故其**不构成「在事件入口外读真实钟」**：本文件真实钟读点仅 `L146`／加参后 `L167`（各一次）。
 * - **本裁定＝保留**（不删、不改行为）；本段**只是把口径写进文件头**，**实现一行未改**。
 * - 与之相区别：**`runTurn` 的 `deadline` 预算不属本段**（不是等待、是**终点**）——原 `L194` 的 `+120`
 *   是**凭空造的固定步长**，2026-10-16 裁定后改由宿主 `--deadline` 给**绝对时刻**（见 `requiredDeadline` 注释）。
 *
 * 用法：
 *   node app/dist/cli/turn-local.js --turn "今天过得怎么样？" --deadline <绝对截止时刻(秒)> [--model stub|local|api] [--out-dir app/data]
 *        [--endpoint http://127.0.0.1:8085/v1/chat/completions] [--no-start] [--port 8085]
 * 环境变量（**只覆盖默认值；不把端点写进仓库**）：DSH_LOCAL_MODEL_SERVER · DSH_LOCAL_MODEL_GGUF
 * 环境变量（**`--model api` 的最小形状；只读变量名，不读、不落任何密钥**）：
 *   DSH_API_MODEL_PROVIDER · DSH_API_MODEL_URL（整条 URL）· DSH_API_MODEL_KEY_ENV（**凭证所在变量名**，省略 ⇒ `DSH_API_MODEL_KEY`）
 * 退出码：0 成功 · 2 用法错（含**缺／非法 `--deadline`**）· 4 失败（模型起不来／对话失败／未接线／缺凭据）
 */
export {};
