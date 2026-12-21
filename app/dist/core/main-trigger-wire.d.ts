import type { RegisteredModule } from './main-contract.js';
import { type TriggerSignalId } from './main-trigger-signals.js';
import type { TriggerModuleReport, TriggerModuleSpec, TriggerWiringReport } from './main-trigger-types.js';
/**
 * 把一个「按名字监听」的模块包成 main 能登记的模块：`on[]` 换成承载信号，`handle` 里按事件名过滤＋改名。
 * **不吞错**：未知名字在登记时当场抛（`carrierOfSignal`）；模块 handle 抛的错照样往上抛（由 `pump` 折成 `stopped='error'`）。
 */
export declare function wireTriggerModule(spec: TriggerModuleSpec): RegisteredModule;
/** 建一张「触发器名 → 模块 id」的表（由各模块自己声明的 `on[]` 反推，不手写第二份）。 */
export declare function buildTriggerDispatch(specs: readonly TriggerModuleSpec[]): Readonly<Record<TriggerSignalId, readonly string[]>>;
/** 建一张「触发器名 → 真分派模块 id」的表：该名字的承载信号上挂着谁（折后的 ids，含只按承载信号监听的模块）。 */
export declare function buildCarrierDispatch(registered: readonly TriggerModuleReport[]): Readonly<Record<TriggerSignalId, readonly string[]>>;
/**
 * `R2`：世界消息进对话链之后的接线读数（见 `TriggerWiringReport.worldReply`）。
 * `dialogueListeners` ＝ 承载信号上挂着的模块里，**声明了对话事件**的那些（它们会跑「出话」那一步）；
 * 声明「按承载信号监听」而不声明事件的模块（例：只 `on=['turn.open']` 的入口模块）本函数**不替它认**——
 * 它会不会出话由它自己判，本表不打包票（宁可报少，不报多）。
 */
export declare function worldReplyWiringOf(registered: readonly TriggerModuleReport[]): TriggerWiringReport['worldReply'];
