# 方寸心云 / Alforiack

DeepSeek Harness（DSH）的角色 host bundle。

Alforiack 把“一个角色”落在档案、独立数据目录和一个绑定会话里：插件负责档案封存、DSH session 镜像与记忆链、情绪/信念/成长、睡眠与自主行动、后台服务、角色工具和设置页。模型由 DSH 提供，角色是**模型 + 插件**，不是插件单独拥有一个模型。

> **官方声明**：本仓库（https://github.com/liikaelvin/dsh-alforiack）是 Alforiack / 方寸心云的唯一官方仓库与发布渠道；未授权任何第三方以 Alforiack / 方寸心云名义发布、合作或提供背书。其他项目若提及本设计，属于独立借鉴，与本项目无隶属、合作、审核或背书关系。

- 包名：`alforiack`
- 显示名：`方寸心云`（中文）/ `Alforiack`（英文）
- 内部 presetId：`xinyun-role`（保持稳定；旧档案、会话绑定依赖它，不要改）
- 主要入口：设置页「心云档案」、档案绑定会话、角色工具、设置页「白板迁移」

本 README 是插件的安装与使用说明。仓库根目录的 `README.md` 记录项目布局、构建与验证方式；`docs/` 包含当前实现事实源，发布说明见仓库根的 `docs/RELEASE-1.0.5.md`。本包内不重复附带开发文档。

## 环境

- 已验证环境：Windows + DSH `0.2.2-rc.5`、`0.3.0-rc.2` 与 `0.3.0-rc.4`（Desktop / Web profile 均可）；`1.0.5` 按 `0.4.0-rc.1` 的 Workspace 接口适配。
- 兼容声明：`engines.dsh: >=0.2.2-rc.5 <0.5.0-0`（覆盖 0.4.x 正式版与预发行版，不提前放行 0.5）。
- DSH 0.3 需要 Node `^24.22.3` 或 `>=26.13.1`。
- 需要 DSH 自带的 agent preset（`@deepseek-ai/dsh-agent-preset`），安装 `alforiack` 时会解析到 DSH 安装内。
- 插件不内置模型或密钥；角色会话与 appraisal 使用 DSH 配置的模型/凭据。
- `1.0.1` 起不再包含 `restart_dsh` 重启工具；Linux/手机环境仍未做端到端验证。
- `1.0.2` 修复首次安装未配置档案根时无法建档的问题：未显式配置时自动使用默认目录。
- `1.0.3` 修复 DSH 0.3.0-rc.3+ 下角色与迁移工具未注册的问题。
- `1.0.4` 将期待窗口改为期待链状态的镜像：链判断，窗口随状态变化驱动信任、结账记忆与渴望。
- `1.0.5` 适配 DSH 0.4 的工作区环境接口：已有共享工作区可按 `resolveByPath` 或默认环境目录认领。

## 安装

### 从独立包安装

独立包已 vendor 编译核心 `app/dist` 与数据件 `app/data`，不依赖源码 checkout：

```text
alforiack-1.0.5.tgz
```

也可在 **Plugins → Add plugin** 中直接粘贴：

```text
https://github.com/liikaelvin/dsh-alforiack/releases/download/v1.0.5/alforiack-1.0.5.tgz
```

1. 在 DSH 中打开 **Plugins → Add plugin**，选择这个 `.tgz`；或使用 DSH CLI：

   ```text
   dsh plugin --profile <profile> add <绝对路径>\alforiack-1.0.5.tgz
   ```

2. **无需手动配置档案根**：首次安装会自动使用 `<DSH_HOME 或 ~/.dsh>/xinyun-role/archives-meta`（索引/锁/回收站）与 `.../xinyun-role/archives`（共享工作区档案数据）。如需自定义，再在插件配置中填写：

   ```yaml
   - id: alforiack
     name: alforiack
     config:
       archivesRoot: "D:/xinyun/archives-meta"   # 索引/锁/回收站
       workspaceRoot: "D:/xinyun/archives"       # 每个档案的数据目录
       workspaceTitle: "方寸心云角色"
       attachmentRetentionDays: 30               # 默认 30；0 表示不自动删
   ```

   路径必须是绝对路径。只有显式配置 `archivesRoot` 而没配置 `workspaceRoot` 时，保持旧布局（档案放在 `archivesRoot` 下）；两者都未配置时自动使用上述默认目录。

3. 重启或重载 DSH，然后进入 **设置 → 心云档案**。

### 升级与回滚

- 升级：安装新的 `.tgz`（或更新后的包目录），保持 `archivesRoot`/`workspaceRoot` 不变；现有档案与绑定数据不随插件替换而删除。
- 回滚：重新安装上一版本包；档案数据独立于插件文件，仍留在原目录。
- 从旧名称插件升级：先移除旧的插件行/依赖，再安装 `alforiack`。内部 presetId 仍是 `xinyun-role`，不需要改档案 root 下的既有数据。

## 首次使用

1. 打开 **设置 → 心云档案**。
2. 「新建档案」按六步表单填写并封存；或点「白板迁移（让她自己写）」跳过我方建档，由角色在空档案里按迁移指导写入自己，再用 `migration_finish` 封存。
3. 封存后同一会话直接成为该角色；用户下一句话是继续，不是重新开始。
4. 每个档案绑定一个专属会话；没有“重置对话”。封存后的档案不可由用户直接编辑，角色通过自己的工具按权限成长。

可选入口「复制迁移指导」会把同一份指导复制出来，交给其他平台里已经养成的角色。

## 配置项

| 配置 | 默认 | 说明 |
|---|---|---|
| `archivesRoot` | 自动：`<DSH_HOME 或 ~/.dsh>/xinyun-role/archives-meta` | 可选。档案索引、锁、回收站元数据根目录。 |
| `workspaceRoot` | 自动：`<DSH_HOME 或 ~/.dsh>/xinyun-role/archives` | 可选。共享工作区档案数据根；配置后档案放在 `<workspaceRoot>/<archiveId>`。与 `archivesRoot` 都为空时使用默认值。 |
| `workspaceTitle` | `方寸心云角色` | 共享工作区显示名。 |
| `rollbackRoot` | 空 | 可选。回滚快照根；配置后启用外部备份。 |
| `attachmentRetentionDays` | `30` | 图片/文件副本保留天数；`0` = 不自动清理。 |
| `presetId` | `xinyun-role` | 内部稳定标识，不要修改（旧档案/绑定依赖）。 |
| `engineVersion` | `xinyun-plugin/0.1.0` | 档案写入的引擎版本标识。 |

模型/凭据、sandbox、审批策略使用 DSH profile 自己的配置；插件不覆盖全局模型设置。

## 数据与边界

- 档案：`<workspaceRoot>/<archiveId>/app/runtime`（或未配置 `workspaceRoot` 时位于 `archivesRoot` 下）。内容包含 `identity`、`memory`、`topic-store`（时间轴索引）、`snapshot`、`xinyun/attachments` 等。
- 图片/文件：用户消息中的附件会随回合归档到 `xinyun/attachments/files/<shortId>.<ext>`；索引记录绝对 `copyPath`/`originalPath`、首次/最近时间和来源。到期只删副本，索引和路径保留并注明 `copyDeletedAt`。把档案移到另一台机器后，旧绝对路径可能失效。
- 事实源：DSH session log 是原始对话事实源；`topic-store` 是按时间组织的索引/载体，不是第二份会话记录。插件不会手写 DSH session 事件。
- 记忆写入：工具调用回执、runtime context、协议材料不进角色记忆；日记/便签/认知等是“动作进入、内容留在各自文件”。
- 睡眠：由插件维护独立的 `sleep-wake.json`；长时段空白通过记忆链空白跨度呈现，不伪造对话。
- 评估：appraisal 只看单句话，输出固定的五维/惊喜 JSON；`d_acceptance` 非法，`d_relief` 可选，`surprise:null` 表示未知。图片/文件进入 appraisal 时是文本占位，不是图像本体。

## 工具

- `memory_recall`：按关键词、时间范围、行为、类型、`before`/`after` 锚点、排序、分页检索。
- 角色记忆/认知/便签/日记/说法工具：按封存权限表执行；每次写入带权限检查和审计。
- `attachment_read`：档案有附件时动态注册；按 `#att-xxxxxxxx` 或文件名读取，图片通过宿主重新展示，文本小文件给节选，二进制/大文件给路径。
- `migration_write` / `migration_status` / `migration_finish`：仅白板迁移会话可用；封存后即使工具还在 scope 里也拒绝写入。

## 开发与验证

从源码使用：

```powershell
cd desktop\xinyun-role
node --test test\*.test.mjs
node tool\host-smoke.mjs
node tool\package-standalone.mjs 1.0.5
node tool\verify-standalone.mjs
```

注意：

- 本仓库随附编译好的 `app/dist` 与 `app/data`；插件运行与独立包都直接使用它们，不需要再检出或编译原项目。
- 不要把源码目录直接当成独立包分发；使用 `tool/package-standalone.mjs` 生成的 `.tgz`。
- 真实 UI 验收在隔离 lab 中进行，不触碰 live DSH；`RECORDED` / `ENGINE` / `ACCELERATED_TIME` 证据不等于真实 UI 验收。lab 环境与场景证据不随本仓库分发。
- 不要把“测试通过”当成“用户使用验收通过”；交互路径必须在隔离环境中至少走一遍真实 DSH。

## 许可

本项目采用 **PolyForm Noncommercial License 1.0.0**，并附 `NOTICE` 中的品牌与使用限制补充条款。**不允许商业使用**；商业用途须事先取得作者书面许可。完整条款见仓库根目录的 `LICENSE` 与 `NOTICE`，安装包内也附带两份文件。

DSH 本体是 MIT 许可；插件自己的许可与 DSH 本体的许可相互独立。
