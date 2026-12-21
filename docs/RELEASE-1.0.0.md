# dsh-alforiack 1.0.0

发布日期：2026-12-21

`dsh-alforiack` 是「方寸心云 / Alforiack」作为 DeepSeek Harness（DSH）插件的正式项目。它从原「方寸心云」独立软件中拆出插件部分，使用干净历史独立发布；旧项目仓库不承接本插件的发布。

## 交付物

- `alforiack-1.0.0.tgz`（7,795,962 字节）
- SHA-256：`D4209D37ED1D318C70BB0A659B1135B676C36F82486A9693A0EFB1FA156404A6`
- 安装、配置、使用说明见 `desktop/xinyun-role/README.md`。

## 本版本内容

- 正式名 `alforiack`（方寸心云 / Alforiack），内部 presetId 保持 `xinyun-role`。
- 档案、封存权限、共享工作区、六步建档、白板迁移（角色自述建档）、绑定会话与生命周期。
- 提示词资产与上下文装配、DSH session 镜像、记忆链（`topic-store` / 空白跨度 / 动作记忆）、记忆检索与遗忘。
- 评价六数、情绪、感情、期待链、15 个信念母题 / 45 桩、信念反思 v2、creed、P6/P7 与睡眠状态机。
- 后台服务、自主行动与能力级授权、睡眠、状态页、归档与回滚快照。
- 多模态附件：图片/文件副本归档、绝对路径、保留窗口、失效后保留元数据、动态 `attachment_read`。
- 独立重启 API `restart_dsh`，含 Desktop 根 Electron 重启与同会话恢复。
- 独立包自包含：随包携带编译核心 `app/dist`、数据件 `app/data`、`prompts/`、运行时依赖 `flexsearch`，以及 `LICENSE`/`NOTICE`。

## 本仓库整理时修复

- Windows 上 `compiled-data-paths` 的模块缓存规避逻辑改为只改文件名主语、保留 `.js` 扩展名；原先改成 `.JS` 会导致 Node ESM 报 `ERR_UNKNOWN_FILE_EXTENSION`。
- 独立包补带 `prompts/` 与 `flexsearch 0.8.212`（`bundledDependencies`），修复脱离源码树后提示词或记忆索引外部依赖缺失。
- 独立包补带 `LICENSE` 与 `NOTICE`，`package.json` 标明 `PolyForm-Noncommercial-1.0.0`。
- 仓库改为独立源码布局：根目录下 `app/`、`prompts/`、`desktop/xinyun-role/`，不再依赖旧 monorepo 的 `product/` 路径和重复的 `app/data` 副本。

## 已验证

- 全量单元测试 **638/638** 通过（Node 24）。
- `tool/host-smoke.mjs` 通过。
- `tool/verify-standalone.mjs` 通过（从 `.build/standalone` 实际加载插件并运行记忆/提示词检查）。
- 包内容已核对：`LICENSE`、`NOTICE`、`prompts/`、`node_modules/flexsearch/`、`app/dist`、`app/data` 均在 `.tgz` 内。

## 已知边界

- 长期睡眠、idle、自然成长需要真实时间累积，短程测试不能证明。
- 首轮空白、idle、动作标签未再做新的真实 UI 复验，目前由单测与 host-smoke 覆盖。
- 两个不同版本号之间的升级/回滚没有单独演练；已覆盖 clean install、remove/reinstall、旧名到新名的升级演练（继承自 1.0.0 验收）。
- 旧编辑事务代码与睡眠巩固函数保留为显式 opt-in/历史库，不在生产路径。

## 许可

PolyForm Noncommercial License 1.0.0 + NOTICE 补充条款；**不允许商业使用**，商业用途须事先取得作者书面许可。DSH 本体为 MIT。

随包携带的 `flexsearch` 采用 Apache-2.0；其许可文件随包位于 `node_modules/flexsearch/LICENSE`。
