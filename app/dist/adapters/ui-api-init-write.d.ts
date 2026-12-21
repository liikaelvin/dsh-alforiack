/**
 * `ui-api-init-write.ts` —— **初始化写动作**：写档案／编译／确认／重来，以及世界两维的读入。
 *
 * 落盘仍走既有写口（`writeDocument`／`mergeSnapshot`／`writeInitParams`）；不新增写入口。
 */
import { type WorldSelection } from '../core/compile/world.js';
import { UiWriteApiConfig } from './ui-api-config.js';
/**
 * 把 `body.world` 读成一次世界选择（`task-172`；**省略它 ⇒ 行为与改前逐字相同**）。
 *
 * 〔R77〕**两维必选门已废止**（`team/DECISIONS-xinyun.md` §41）：建档页只剩「与现实同步 是／否」，
 * 于是本函数接受两种体：
 * - **新体**：带 `sync`（布尔）⇒ 两维**不再由用户挑**：落盘用 `RETIRED_WORLD_SHAPE` 那对**废止占位**
 *   （数据键位不删；`shapeOf` 仍要它们来驱动潮汐／事件，见 `core/compile/world.ts` 的注）。
 * - **旧体**：带 `nature`／`civ` ⇒ 原样按两维校验（老调用方／判据不改一行）。
 * 两者都不完整 ⇒ 抛（可见拒绝，码仍是那三个 `world-required-*`）。
 */
export declare function readWorldFromBody(raw: unknown): [WorldSelection | null, {
    provided: boolean;
    ok: boolean | null;
    code: string | null;
    missing: readonly string[];
    message: string | null;
}, string | null];
/** **`POST /init/confirm`**（既定动作；`task-177`：世界两维**在此落盘**，见 `ui-api-world.ts`）。 */
export declare function confirmHandler(config: UiWriteApiConfig, request: {
    readonly body?: unknown;
}): unknown;
