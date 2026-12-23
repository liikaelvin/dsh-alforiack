# dsh-alforiack 1.0.1

发布日期：2026-12-23

这是 1.0.0 的兼容性与清理更新，不改变档案数据格式，现有档案可继续使用。

## 交付物

- `alforiack-1.0.1.tgz`（7,786,711 字节，3,626 个文件）
- SHA-256：`479F8A0B6FD39278B6D94F28B1677A44DDE9A1BD66F3E7B4BA1353C0100D5F6E`
- 安装、配置、使用说明见 `desktop/xinyun-role/README.md`。

## 本版本改动

- 移除 `restart_dsh` 工具：不再注册进程树外重启 helper，插件包里不再包含 `restart-dsh` / `restart-helper` 代码与测试。
- 声明兼容范围：`engines.dsh: >=0.2.2-rc.5 <0.4.0`；安装/启动时由 DSH 校验，不再让不兼容版本静默装入。
- 打包脚本把 `engines` 写入独立包清单。
- 已验证 DSH `0.3.0-rc.2`：插件安装与启停、设置页「心云档案」、六步建档、档案绑定会话创建均通过。

## 已验证

- 全量单元测试 **633/633** 通过（Node 24.22.3）。
- `tool/host-smoke.mjs` 通过。
- 隔离 DSH `0.3.0-rc.2`（Web profile，Node 24.22.3，Windows）：安装 1.0.1 成功；设置页加载共享工作区；六步建档生成档案并自动创建绑定会话。
- 隔离 DSH `0.2.2-rc.5`（Web profile，Windows）：安装 1.0.1 成功；设置页「心云档案」加载共享工作区。
- 包内已核对：无任何 `restart` 相关文件；清单 `engines.dsh` 与版本 1.0.1 正确。

## 已知边界

- 隔离环境没有模型 API Key，因此 0.3.0-rc.2 的完整对话回合未在本次复验；建档后会话正常进入，首轮请求按预期报缺失凭据。
- 手机 Linux / Android 环境未做端到端验证。包内没有原生模块，但 DSH 0.3 需要 Node `^24.22.3` 或 `>=26.13.1`；0.2.2 与 0.3.0-rc.2 的验证都在 Windows 完成。
- 1.0.0 的发布包保持原样，仍包含旧的 `restart_dsh`；需要干净的 Linux 兼容包请使用 1.0.1 及以上。

## 许可

PolyForm Noncommercial License 1.0.0 + NOTICE 补充条款；**不允许商业使用**，商业用途须事先取得作者书面许可。DSH 本体为 MIT。

随包携带的 `flexsearch` 采用 Apache-2.0；其许可文件随包位于 `node_modules/flexsearch/LICENSE`。
