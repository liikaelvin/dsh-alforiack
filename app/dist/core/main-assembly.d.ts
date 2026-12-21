/**
 * core/main-assembly.ts —— **装配自检**：requires 有提供者／provides 有人消费／每个 runner 非空；
 * 缺一格 ⇒ 拒启并点名（纯函数：不读盘、不读钟、不抛）。
 */
import type { SignalId } from './events.js';
/** 一条装配缺口。`owner`＝模块 id（前两类）或 runner 键（第三类）。 */
export interface AssemblyGap {
    readonly kind: 'require-unprovided' | 'provide-unconsumed' | 'runner-empty';
    readonly owner: string;
    readonly item: string;
    readonly detail: string;
}
/** 自检要看的一个**已登记**模块（只有声明面；`handle` 不进来）。 */
export interface AssemblyModuleDecl {
    readonly id: string;
    readonly requires: readonly string[];
    readonly provides: readonly string[];
    /** 这个模块实际挂在哪些**承载信号**上（`wireTriggerModule` 的折叠结果；判 `emit:` 有没有人听要用）。 */
    readonly carriers: readonly SignalId[];
}
/** runner 一格的读数（期望／真给了／缺了什么，逐项点名）。 */
export interface AssemblyRunnerReadout {
    readonly expected: readonly string[];
    readonly present: readonly string[];
    readonly missing: readonly string[];
    readonly notFunction: readonly string[];
    /** 给了但不在 `JOB_RUNNER_KEYS` 里的键（多传不判红，只报出来，防手滑拼错）。 */
    readonly unlisted: readonly string[];
}
/** 装配自检读数（`createWiredMain` 建库时算一次，`assembly()` 读回）。 */
export interface AssemblyReport {
    readonly modules: readonly string[];
    /** `cache:`／`emit:` 两类＝机器能判的交接面（另外两类计数见 `unaddressed`）。 */
    readonly handoff: {
        readonly requires: readonly string[];
        readonly provides: readonly string[];
        /** 有声明但**机器判不了**的条目（`signal:`／`turnSegments.`／`port:`／自由文字）：只报数，不拒启。 */
        readonly unaddressed: readonly {
            readonly module: string;
            readonly item: string;
        }[];
    };
    /** `cache:` 产出里**本链没人 require** 的那些（读方可能在仓外）——只报，不拒启。＝下面两级并集。 */
    readonly terminal: readonly {
        readonly module: string;
        readonly item: string;
    }[];
    /** 〔H51〕`terminal` 之一级：**整片区**在本链里没有整片区读者（读方只可能在仓外）。 */
    readonly regionTerminal: readonly {
        readonly module: string;
        readonly item: string;
    }[];
    /** 〔H51〕`terminal` 之一级：整片区有读者、但**这一格字段**没有任何逐字读者（旧读法被片区级需求顶掉）。 */
    readonly fieldTerminal: readonly {
        readonly module: string;
        readonly item: string;
    }[];
    readonly runners: AssemblyRunnerReadout;
    /** 非空 ⇒ 拒启（`assertAssembly` 抛）；空 ⇒ 装配齐。 */
    readonly gaps: readonly AssemblyGap[];
}
/**
 * **装配自检**（纯函数：不读盘、不读钟、不抛）。逐条算出缺口，由 `assertAssembly` 决定拒启。
 * 输入只三样：已登记模块的声明面、runner 表、runner 键表（键表由调用方给 `JOB_RUNNER_KEYS`，本函数不自立）。
 */
export declare function checkAssembly(input: {
    readonly modules: readonly AssemblyModuleDecl[];
    readonly runners: Readonly<Record<string, unknown>>;
    readonly runnerKeys: readonly string[];
}): AssemblyReport;
/** 读数非空 ⇒ **拒启**并逐条点名（`Error` 一次带全，不逐条抛、不只报第一条）。 */
export declare function assertAssembly(report: AssemblyReport, where: string): void;
