# dsh-alforiack 1.0.4

发布日期：2026-12-27

## 更新说明

- 修复了期待窗口的结算来源：期待链是唯一判断源，窗口只把链的 `open` / `closed` / `abandoned` 镜像为 `pending` / `fulfilled` / `missed`。
- 窗口状态前后变动时，沿用原有的信任位移、结账记忆与渴望计算；同一状态不会重复产出。首次镜像只建立基线，不追溯旧窗口。
- 正常聊天不再按词表写入期待窗口；新窗口来自后台整理产生的期待链。

## 交付物

- `alforiack-1.0.4.tgz`（7,790,448 字节）
- SHA-256：`B25CEFD13FF0D64E3090EA018F5EF8CCD3A844A3CB55C186D9035CD3EE087E9C`
- 兼容范围：DSH `>=0.2.2-rc.5 <0.4.0`

## 许可

PolyForm Noncommercial License 1.0.0 + NOTICE 补充条款；不允许商业使用。
