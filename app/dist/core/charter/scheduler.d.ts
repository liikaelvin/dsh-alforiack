/**
 * core/charter/scheduler.ts —— 〔B0〕**调度器：按章程顺序发请求、收信号、记台账、重启续跑**
 *
 * ## 出处
 * `docs/plan-memory-v2-mainline.md` §二（四个角色）／§三（断电保底）／§五（试点）／§十 B0：
 * 「Scheduler：start(runId, charterId, params)／run；顺序执行；失败按章程 onError 动作走，写台账；
 *   不自己发明策略」。
 *
 * ## 它是什么
 * 一本章程＝一张**写死的步骤表**；调度器只做四件事：
 * ```
 * ① 按顺序把一步的「请求」交给能力实现（能力表里查；查不到就拒，不猜）
 * ② 收到信号 ⇒ 成功就往 `steps.jsonl` 追加一行，再走下一步
 * ③ 失败 ⇒ **只执行章程给的 onError 动作**（block／retry／silent-retry／skip-batch），不判断业务
 * ④ 重启 ⇒ 从最后一条 `ok` 行的下一步接着跑（`resumeIndexOf`）
 * ```
 *
 * ## 它不是什么
 * - 不判断「这一步该不该做」、不选路、不改步骤顺序、不拼参数（参数逐字来自章程）；
 * - 不补全路径（`inputs`／`outputs` 原样交给模块）；
 * - 不当业务失败的裁判：模块回 `failed` 是业务失败；模块**抛异常**／回形状不对是**契约破坏**，
 *   台账记一行 `failed`、状态置 `failed`，然后把异常照抛给调用方（不猜重试）。
 *
 * ## 幂等
 * 调度器层：已 `completed` 的 run 再 `run` ⇒ 直接回 `completed`，不发请求（读数 `executed: []`）。
 * 模块层：断电重跑会重新发同一步请求，模块按 `(runId, stepId)` 判「产出已在且版本对」就不重写
 * （`output.ts:isCharterOutputOf`）。两层加起来＝不丢整段、不重复写。
 */
import type { CharterDefinition } from './contract.js';
import type { CharterIo } from './atomic.js';
import type { RunState, RunStatus } from './ledger.js';
import type { CharterCapabilityRegistry } from './registry.js';
/** 调度器的注入口（全部有缺省；测试只换 `io`／`now`／`sleep`）。 */
export interface CharterSchedulerOptions {
    readonly registry: CharterCapabilityRegistry;
    /** run 台账根目录（产品：`app/runtime/charter-runs`；测试：`_tmp/**`）。 */
    readonly runsDir: string;
    readonly io?: CharterIo;
    readonly now?: () => number;
    readonly sleep?: (ms: number) => Promise<void>;
    /** 只记事实（哪一轮哪一步成功/失败），**不**记判断。 */
    readonly log?: (message: string) => void;
}
/** 一轮跑完（或停下）的读数。 */
export interface RunOutcome {
    readonly runId: string;
    readonly charterId: string;
    readonly status: RunStatus;
    /** 这次调用前台账里已有行 ⇒ 是续跑（不是从零开始）。 */
    readonly resumed: boolean;
    /** 这次调用里成功的步骤 id（顺序）。 */
    readonly executed: readonly string[];
    /** 这次调用里发出去的请求总数（含重试）。 */
    readonly attempts: number;
    /** 停在哪一步（`completed` ⇒ `null`）。 */
    readonly stoppedAtStepId: string | null;
    readonly errorCode: string | null;
    /** 本次调用后的状态文件落点（读数用）。 */
    readonly stateFile: string;
}
/** 调度器。 */
export interface CharterScheduler {
    /** 加载章程（校验版本＋点名未知能力）；id 重复 ⇒ 抛。 */
    registerCharter(charter: unknown, source?: string): CharterDefinition;
    charterOf(charterId: string): CharterDefinition | undefined;
    /** 开一轮（`runId` 已有台账 ⇒ 视为续跑，不重置）。 */
    start(runId: string, charterId: string, params?: Readonly<Record<string, unknown>>): Promise<RunOutcome>;
    /** 从台账续跑（没有台账 ⇒ 抛，不猜）。 */
    run(runId: string): Promise<RunOutcome>;
    /** 只读：当前状态（没有台账 ⇒ `null`）。 */
    stateOf(runId: string): RunState | null;
}
/** 建调度器（不建目录、不读盘；第一次写台账时才落盘）。 */
export declare function createCharterScheduler(options: CharterSchedulerOptions): CharterScheduler;
