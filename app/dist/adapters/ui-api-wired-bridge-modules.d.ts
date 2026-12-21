/**
 * adapters/ui-api-wired-bridge-modules.ts —— 建桥时登记哪些入口模块：
 * 入口自己的模块（`config.module`／`config.modules`）＋ B-29 的 ③ 自主行动／⑤ 空白结算／⑦ 作息留痕，
 * 以及模块写口（`SignalModulePorts`）到 `main.io` 的后接。
 *
 * 从 `ui-api-wired.ts` 的 `createSignalBridge` 内联段按职责拆出；登记顺序与原文一致
 * （入口模块 → 附加模块 → B-29 三只；lifecycle 等触发器批仍由 `createWiredMain` 先登记）。
 */
import type { JobRunner, JobRunnerKey, TriggerModuleSpec, TriggerWiringOptions, WiredMain } from '../core/main.js';
import type { SignalBridgeConfig, SignalModulePorts, SignalModuleSpec } from './ui-api-wired-bridge-types.js';
/** 入口模块 → 触发器批的模块形状（`on[]` 里的名字按 `core/main.ts:carrierOfSignal` 折到承载信号）。 */
export declare function asTriggerModule(spec: SignalModuleSpec, portsOf: () => SignalModulePorts | null): TriggerModuleSpec;
/** 模块写口到 `main.io` 的后接：main 未建好 ⇒ `portsOf()` 返回 `null`（模块须如实抛，不静默跳过）。 */
export interface ModulePortsRef {
    readonly portsOf: () => SignalModulePorts | null;
    connect(io: WiredMain['io']): void;
}
/**
 * 〔turn.post〕**模块写口**（后接：main 建好立刻接上）：
 * 模块（整理那一拍）要落断面，而落盘只许走 `main.io` 这一处 ⇒ 把那个口转交出去，不新开写入口。
 */
export declare function modulePortsOf(): ModulePortsRef;
/**
 * ── 〔B-29〕**主链装配（八处接线里的 ③⑤⑦ ＋ ②）** ────────────────────────────────────────
 * 纪律：三只处理器**登记进同一个分派表**（`triggers.extra`；不另起第二份装配、不改 main 的登记口径）。
 */
export declare function b29ExtraOf(config: SignalBridgeConfig, selfActValue: TriggerWiringOptions['selfAct']): TriggerModuleSpec[];
/** 建桥的 `triggers` 七键（`lifecycle` 第一；入口模块与 B-29 三只都进同一个 `extra`）。 */
export declare function triggersOf(input: {
    readonly config: SignalBridgeConfig;
    readonly spec: SignalModuleSpec | undefined;
    readonly modulePortsOf: () => SignalModulePorts | null;
    readonly b29Extra: readonly TriggerModuleSpec[];
    readonly selfActValue: TriggerWiringOptions['selfAct'];
    readonly jobRunners: Partial<Record<JobRunnerKey, JobRunner>>;
}): TriggerWiringOptions;
