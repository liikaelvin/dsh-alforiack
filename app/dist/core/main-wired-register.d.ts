import { registerSupportEntries } from './support-dispatch.js';
import type { Main } from './main-types.js';
import type { TriggerModuleReport, TriggerModuleSpec } from './main-trigger-types.js';
import type { TriggerWiringOptions } from './main-trigger-options.js';
import type { WiredGlue, WiredMainDeps } from './main-wired.js';
/** 一整套待登记模块＋note 表＋扩展点登记结果。 */
export interface WiredSpecs {
    readonly specs: TriggerModuleSpec[];
    readonly notes: Map<string, string>;
    readonly support: ReturnType<typeof registerSupportEntries>;
}
/** 按原顺序建 `specs`：扩展点条目 → hibernate → dialogue → self-act → diary → 8 段 → extra → time-step。 */
export declare function buildWiredSpecs(deps: WiredMainDeps, options: TriggerWiringOptions, main: Main, glue: WiredGlue): WiredSpecs;
/** 逐条登记进 main（扩展点已登记的按模块 id 跳过；报告面仍逐条留一行）。 */
export declare function registerWiredSpecs(main: Main, support: WiredSpecs['support'], specs: readonly TriggerModuleSpec[], notes: Map<string, string>): TriggerModuleReport[];
