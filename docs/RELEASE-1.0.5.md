# dsh-alforiack 1.0.5

发布日期：2026-12-28

## 更新说明

- 适配 DSH 0.4.0-rc.1 的 Workspace 环境接口：目录优先通过 `resolveByPath(path)` 认领，也可从 `environments.mainDirectory(defaultEnvironmentId)` 读取；继续兼容 DSH 0.3 的 `Workspace.path`。
- 修复共享工作区在 DSH 0.4 下无法识别已有工作区、会话数显示为 0、同路径保存失败，以及建档重复调用创建接口的问题。
- `engines.dsh` 调整为 `>=0.2.2-rc.5 <0.5.0-0`：接纳 DSH 0.4.x（含 `0.4.0-rc.1`），不提前放行 0.5。
- 本版包含 1.0.4 的期待窗口镜像修复。

## 交付物

- `alforiack-1.0.5.tgz`（7,791,134 字节）
- SHA-256：`51400FD0E9CBC1119CA5DD71514AEFF34CF142C1A3137A5F0233281CAC657C71`
- 兼容范围：DSH `>=0.2.2-rc.5 <0.5.0-0`

## 验证

- 全量测试 638 项通过；新增 DSH 0.4 Workspace 形状回归，旧版 DSH 0.3 形状用例保持通过。
- 独立包构建与 `verify-standalone` 校验通过。
- 在隔离的 DSH `0.4.0-rc.1` CLI 临时 profile 中安装 1.0.5，版本门槛通过，`--dump-config` 已组合出 `alforiack` 与 `preset-alforiack` 行。

## 许可

PolyForm Noncommercial License 1.0.0 + NOTICE 补充条款；不允许商业使用。
