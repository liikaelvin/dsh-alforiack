import { type TriggerWiringOptions } from './main-trigger-options.js';
import type { MainDeps } from './main-deps.js';
import type { TriggerModuleSpec, WiredMain } from './main-trigger-types.js';
import type { HeartbeatBeatPorts } from './modules/heartbeat-beat.js';
import type { TurnChainOptions } from './modules/turn-chain.js';
/** `S2`（`h27`）：**到期结算的挂载形状**（本层只认 `run(now)`，不 import 实现，免得 main 与 runner 互相绑死）。 */
export interface DueSettlementHook {
    readonly run: (now: number) => unknown;
}
/** `createWiredMain` 的入参面（`MainDeps` ＋ 触发器／8 段链／结算／时间步入参）。 */
export type WiredMainDeps = MainDeps & {
    readonly triggers?: TriggerWiringOptions;
    /** `X2`：`true` ⇒ 建库前先 `assertTriggerWiringKeys`（少传一个键当场抛，不再静默半接线）。 */
    readonly strictTriggers?: boolean;
    /** `S1`：8 段链的挂载选项（不是 `triggers` 的必填键，键集一字未动）。 */
    readonly turnChain?: TurnChainOptions;
    /** `S2`（`h27`）：到期结算——不给 ⇒ 不挂（挂载点见 `MainDeps.beforeSignal`）。 */
    readonly settlement?: DueSettlementHook;
    /** 〔H42·V4〕`s14.time` 的实现体端口；不给 ⇒ 仍登记 `unimplemented` 回执。 */
    readonly timeStep?: HeartbeatBeatPorts;
};
/** 装配层注入的「模块层函数」（`main.ts` 是唯一允许值 import 模块层的文件，故这几样由它转交）。 */
export interface WiredGlue {
    readonly createTurnChainSpecs: (options: TurnChainOptions) => readonly TriggerModuleSpec[];
    readonly createHeartbeatBeatSpec: (ports: HeartbeatBeatPorts) => TriggerModuleSpec;
    readonly turnChainGuardId: string;
    readonly runnerKeys: readonly string[];
}
/**
 * 造一个接了七单触发器的 main：先建 main（结算钩子按口径接上），再判键集、建 specs、登记、装配自检。
 * 缺一格 ⇒ `assertAssembly`／`assertConsumers` 当场抛并点名（不是警告）。
 */
export declare function createWiredMainImpl(deps: WiredMainDeps, glue: WiredGlue): WiredMain;
