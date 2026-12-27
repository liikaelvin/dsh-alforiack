# dsh-alforiack

方寸心云 / Alforiack —— DeepSeek Harness（DSH）角色插件。

Alforiack 把“一个角色”落在档案、独立数据目录和一个绑定会话里：档案封存、DSH session 镜像与记忆链、情绪/信念/成长、睡眠与自主行动、后台服务、角色工具和设置页。模型由 DSH 提供，角色是**模型 + 插件**，不是插件单独拥有一个模型。

本仓库是正式版从原「方寸心云」项目整理出的独立 DSH 插件项目。插件运行所需的核心编译产物与数据件已随仓库提供（`app/dist`、`app/data`），不需要再检出原项目。

> **官方声明**：本仓库（https://github.com/liikaelvin/dsh-alforiack）是 Alforiack / 方寸心云的唯一官方仓库与发布渠道；未授权任何第三方以 Alforiack / 方寸心云名义发布、合作或提供背书。其他项目若提及本设计，属于独立借鉴，与本项目无隶属、合作、审核或背书关系。

- 包名：`alforiack`
- 显示名：`方寸心云`（中文）/ `Alforiack`（英文）
- 内部 presetId：`xinyun-role`
- 版本：`1.0.5`
- 兼容范围：DSH `>=0.2.2-rc.5 <0.5.0-0`（已验证 `0.2.2-rc.5`、`0.3.0-rc.2`、`0.3.0-rc.4`；`1.0.5` 按 `0.4.0-rc.1` 的 Workspace 接口适配）

## 目录

```text
app/dist/                 插件的编译核心（随仓库提供）
app/data/                 数据件
prompts/                  提示词资产
node_modules/flexsearch/  编译核心的运行时依赖（随包携带）
desktop/xinyun-role/      插件源码、测试、构建与发布工具
  README.md               安装、配置、使用与开发说明
  docs/                   当前实现事实源
docs/RELEASE-1.0.5.md     发布说明
LICENSE
NOTICE
```

## 安装

发布包是自包含的插件 tarball：

```text
alforiack-1.0.5.tgz
```

在 DSH 中打开 **Plugins → Add plugin**，粘贴下面的 Release 下载地址，或选择已下载的 `.tgz`：

```text
https://github.com/liikaelvin/dsh-alforiack/releases/download/v1.0.5/alforiack-1.0.5.tgz
```

也可以使用 DSH CLI：

```text
dsh plugin --profile <profile> add <绝对路径>\alforiack-1.0.5.tgz
```

安装即可使用：默认档案根落在 `<DSH_HOME 或 ~/.dsh>/xinyun-role/archives-meta` 与 `.../xinyun-role/archives`，无需手动配置；需要自定义路径时再填写 `archivesRoot` / `workspaceRoot`（必须是绝对路径）。

## 开发与验证

```powershell
cd desktop\xinyun-role
node --test test\*.test.mjs
node tool\host-smoke.mjs
node tool\package-standalone.mjs 1.0.5
node tool\verify-standalone.mjs
```

`tool/package-standalone.mjs` 会把 `app/dist`、`app/data`、运行时代码与 `LICENSE`/`NOTICE` 一起装进 `release\alforiack-<version>.tgz`，并把源码布局下的相对路径改写为包内路径。

真实 DSH 验收会在隔离 lab 中进行，不触碰 live profile；测试通过不等同于真实 UI 使用验收。

## 许可

本项目采用 **PolyForm Noncommercial License 1.0.0**，并附 `NOTICE` 中的品牌与使用限制补充条款。**不允许商业使用**；商业用途须事先取得作者书面许可。

DSH 本体是 MIT 许可；插件自己的许可与 DSH 本体的许可相互独立。

随包携带的第三方运行时依赖 `flexsearch` 采用 Apache-2.0，其许可文件位于 `node_modules/flexsearch/LICENSE`。
