import type { InitSession } from './ui-api-world-types.js';
import type { CompileReceipt } from './init-status.js';
import type { ServiceRoute } from './local-service.js';
/** 快照要的配置（本件**只读**；不写任何文件）。 */
export interface InitStateConfig {
    /** ⚠️ **可选**：`buildUiRoutes` 的 `session` 本就可选（既有调用方不传）⇒ 不 404、不抛，如实回"无会话"。 */
    readonly session: InitSession | undefined;
    readonly statePath: string;
    /** 草稿（`classId`／`pending` 的出处）；缺省＝断面的同目录 `draft.json`（与 `/init/*` 其余路由同一推导）。 */
    readonly draftPath?: string;
    readonly snapshotPath?: string;
    /** 编译回执（`POST /init/compile` 写进会话；缺 ⇒ `null`）。 */
    readonly compileReceipt: () => CompileReceipt | null;
}
/**
 * **`GET /init/state`**（**只读**；受鉴权、无写入口）。
 * 确认前 ⇒ `ready:false` ＋ 原因（**不给快照字段**）；确认后 ⇒ 六样齐全 ＋ 每样的出处。
 */
export declare function buildInitStateRoute(config: InitStateConfig): ServiceRoute;
