/**
 * core/support-dispatch.ts —— **支持库 → main 的唯一扩展点**（本单 S1／S2）
 *
 * ## 这一件是什么
 * `core/support-catalog.ts` 是 54 条动作的目录；本件把它接成**扩展点**：
 * 加一个功能＝加一条目录条目（`id` ＋ `extensible: true`）＋ 加一条 `SupportHandlerBinding`
 * （条目 id → 一个 `RegisteredModule`）。登记只走 `main.register`（main 的既有那一口），
 * 于是分派表、`handlers`、`buildDispatch` 全由 main 自己算——本件不另造第二张分派表。
 *
 * ## 白名单（为什么不是 54 条都登记）
 * 54 条历史动作里，绝大多数**已经**由 `main.ts` 内联执行；把它们也登记一遍＝同一件活跑两次。
 * 所以目录条目只加一个**可选**字段 `extensible?: true`，只给「扩展点执行」的条目用。
 * 目前只有一条真走扩展点：**T2 生命周期模块**（目录 `S07`「main.register(module)」）——
 * `TASK-SUPPORT-GAPS` 把它从 `main.ts` 的内联登记搬到 `SUPPORT_BINDINGS`，其余 53 条仍内联。
 *
 * ## 启动即拒（S2，不静默跳过）
 * 逐条核下面的形状，任何一条不满足就 `throw`，消息里**带条目 id**：
 * - 目录里重复 id；
 * - `extensible: true` 的条目没有 binding（缺处理者）；
 * - binding 的 id 不在目录里（未知条目）；
 * - 同一 id 两条 binding；
 * - 非扩展点条目被绑了处理者（会与 main 内联执行双跑）；
 * - `module.handle` 不是函数／`on` 为空／`on` 里有清单外信号；
 * - `main.register` 自己抛（如重复模块 id）⇒ 捕获后包一层 `[support] 条目 …`，仍能定位到条目。
 *
 * ## 纪律
 * - 只 `import type` main（`check-layers` L-R5：值 import `main.ts` 成环即红）；
 * - 不写盘、不读钟、不碰 `app/data/**`；本件只登记，不执行。
 */
import type { Main, RegisteredModule, TriggerWiringOptions } from './main.js';
import { type SupportEntry, type SupportId } from './support-catalog.js';
/** 一条「目录条目 ↔ 处理者」绑定。`extensible: true` 的条目必须恰好有一条。 */
export interface SupportHandlerBinding {
    readonly id: SupportId;
    readonly module: RegisteredModule;
    /** `wiring()` 报告里的那行说明（缺省空串）。原写法在 `main.ts` 的 `notes.set(...)`。 */
    readonly note?: string;
    /** 这份装配要不要这条（缺省＝要）。`false` ⇒ 不登记、也不进报告面（例：`triggers.lifecycle === false`）。 */
    readonly enabled?: (options: TriggerWiringOptions) => boolean;
}
/**
 * 生产绑定的唯一清单。
 *
 * 〔TASK-SUPPORT-GAPS·H1〕**T2 生命周期模块**是本清单的第一条（也是目前唯一一条）：
 * 它原来在 `main.ts` 里内联 `register`，现在改由扩展点登记；`enabled` 保留 `triggers.lifecycle === false`
 * 的旧语义（关掉就既不登记、也不进 `wiring()`）。
 */
export declare const SUPPORT_BINDINGS: readonly SupportHandlerBinding[];
/**
 * 按目录登记扩展点处理者（唯一入口；默认目录＝`SUPPORT_ACTIONS`）。
 * 返回**实际登记**的条目 id（顺序＝目录顺序）；空绑定 ⇒ 什么都不登记、返回空表。
 */
export declare function registerSupportEntries(main: Pick<Main, 'register'>, bindings: readonly SupportHandlerBinding[], entries?: readonly SupportEntry[], options?: TriggerWiringOptions): {
    readonly registered: readonly string[];
    readonly active: readonly SupportHandlerBinding[];
};
