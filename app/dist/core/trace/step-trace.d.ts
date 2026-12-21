/**
 * core/trace/step-trace.ts —— **逐步 trace**（`h27` S3）：一条信号上**每一段**都在盘上留一行
 *
 * ## 这一层做什么
 * 把「谁跑了、跑了多久、写了几个片区、有没有抛」变成**可读的行**，落在
 * `app/runtime/trace/steps.jsonl`（追加，一行一步）。行形状（口径见本单判据，不多不少**八个**键；
 * `at` 是〔H39·FD〕按审计 `h39-D.md` ②-6「留痕补口」补的，改前七个键）：
 *
 * ```
 * { "seq": 39, "signal": "turn.open", "at": 1793274269, "module": "appraisal", "step": "handle", "ms": 0.83, "wrote": 0, "error": null }
 * ```
 *
 * | 键 | 读法 |
 * |---|---|
 * | `seq` | 信号序号（与 `PumpReport.processed[].seq`、游标同一套号） |
 * | `signal` | 信号 id（`turn.open` 等）；**外部事件原名**（`user.said`）在 `payload.event`／`trace.trigger` 上，本条不改口径 |
 * | `at` | 〔H39·FD·D-4/留痕补口〕本步所属信号的**真实时刻**（epoch 秒，＝`signal.trace.at`）。`null`＝这一行没有时间戳（**改前的旧行**：本键是后加的，读侧兼容老行、不判红，但也不假装它有时间） |
 * | `module` | 模块 id（就是它的片区名）；结算步＝runner id（`diary-write` …）；结算整体步＝`due-settlement` |
 * | `step` | `handle`＝模块的一次 handle；`settle`＝本条信号**派发之前**的到期结算（`h27` S2 的挂载点） |
 * | `ms` | 本步墙钟耗时（毫秒，`Date.now()` 差值；整数，短步可能是 `0` —— 这是**读数**，不是阈值） |
 * | `wrote` | 本步写出的缓存片数；`null`＝这一步不写片区（结算步） |
 * | `error` | 抛错原话（原样，不改写）；`null`＝没抛 |
 *
 * ## 写入纪律
 * - **追加**：一行一次 `appendFileSync`（`O_APPEND`，整行一次 write 调用），**不重写整文件**、不并发拼行；
 * - **原子**：单次 write 落整行；盘上出现半行 ⇒ 本件读侧（`readStepTrace`）识别为坏行并计数，
 *   **不静默丢**（`badLines`）；
 * - **永不打断泵**：`record()` 自己吞 I/O 错误并计数（`failures()`）——trace 是观测，不是业务；
 * - 目录在第一次写时按需建（`mkdir -p`），不预建空目录。
 *
 * ## 本层不做什么
 * - 不判任何业务、不设保留天数／轮转（保留期无登记依据 ⇒ 如实登记为未决，见 `app/reports/h27-trace.md`）；
 * - 不替模块计时内部子步：一行＝一次 handle（或一次结算）。
 *
 * ## 〔H39·FE〕**重算时落点**：`steps.jsonl` 是只追加的日志面，重算不许落在产品这份上
 * 审计 `h39-E.md` ②-4 点的就是这一格：判据「同一 (锚点, now) 算两遍」若两遍都走缺省 recorder，
 * 第二遍**无论如何多一行**（本件没有「按 seq 覆盖／删行」的口，也不该有——删行＝改历史）。
 * 所以重算的落点只有两条，二者必居其一（装配方的责任，见 `core/main.ts` 文件头「重算口径」）：
 * 1. `stepTrace: null`（**不记**）——幂等核对只看缓存片区时的缺省选择；
 * 2. 传自己的 recorder（`createStepTrace({ file })`）落到**副本目录**——要留痕时必须与缓存副本同根。
 * ⚠️ 只 `chdir` 到副本根**不够**：{@link STEP_TRACE_FILE} 是工作区根相对路径不假，但装配点若把
 * `deps.stepTrace` 留空，`createMain` 用的就是这条产品相对路径；副本跑法必须显式给 `null` 或自己的 `file`。
 * 本件**不加**「按 seq 去重」的写入口（那会把「第二遍被跳过」伪装成「第二遍没跑」）。
 */
/** 原子写要用的 `appendFileSync`：`adapters/node-builtins.d.ts` 未声明（同 `core/main.ts` 对 `renameSync` 的补声明）。 */
declare module 'node:fs' {
    function appendFileSync(path: string, data: string, encoding: 'utf8'): void;
}
/** trace 的落盘路径（**工作区根相对**，与 `app/runtime/cache`／`app/runtime/signals` 同一套相对口径）。
 *  门禁／自跑脚本都会 `chdir` 到副本根 ⇒ 同一串相对路径落在副本里，不写真实运行态。 */
export declare const STEP_TRACE_FILE = "app/runtime/trace/steps.jsonl";
/** 一步的 `step` 取值（只有这两种；新增子步要在这里登记，别在调用点写裸串）。 */
export declare const STEP_KINDS: readonly ["handle", "settle"];
export type StepKind = (typeof STEP_KINDS)[number];
/** 一行 trace（**八个键**，顺序即落盘顺序）。 */
export interface StepRow {
    readonly seq: number;
    readonly signal: string;
    /**
     * 〔H39·FD〕本步所属信号的**真实时刻**（epoch 秒，＝`signal.trace.at`）。
     * `null`＝**这一行没有时间戳**：本键是后加的，改前落在盘上的旧行没有它；读侧照样收下（不判红），
     * 但也不拿 `seq`／`ms` 之类去冒充时刻（「没有时刻的变化不存在」的反面就是「不许编一个时刻」）。
     */
    readonly at: number | null;
    readonly module: string;
    readonly step: StepKind;
    readonly ms: number;
    /** 本步写出的缓存片数；`null`＝这步不写片区（结算步）。 */
    readonly wrote: number | null;
    readonly error: string | null;
}
/** recorder：`record` 从不抛（I/O 失败记进 `failures`），`rows`＝本进程写成功的行数。 */
export interface StepTrace {
    readonly file: string;
    readonly record: (row: StepRow) => void;
    readonly rows: () => number;
    readonly failures: () => readonly string[];
}
/**
 * 造一个 recorder。`file` 缺省＝{@link STEP_TRACE_FILE}（产品口径）。
 * 一条 trace 一行：`JSON.stringify(row)` ＋ `\n`，单次 `appendFileSync`（O_APPEND）落地。
 */
export declare function createStepTrace(options?: {
    readonly file?: string;
}): StepTrace;
/** 读侧的一行坏账：第几行（1 起）、原文、问题。 */
export interface BadTraceLine {
    readonly line: number;
    readonly text: string;
    readonly problem: string;
}
export interface StepTraceRead {
    readonly file: string;
    readonly exists: boolean;
    readonly bytes: number;
    readonly rows: readonly StepRow[];
    /** 坏行（半行／非 JSON／缺键／类型不对）；空＝整份可解析。 */
    readonly badLines: readonly BadTraceLine[];
}
/** 一行的形状问题清单（空＝合口径）。**八键必须齐、类型必须对**；多带的键不判红（只读本单这八个）。 */
export declare function stepRowProblems(row: unknown): readonly string[];
/** 读一整份 trace：逐行解析，坏行不猜、不丢（进 `badLines`）。文件不在 ⇒ `exists:false`、空行集。 */
export declare function readStepTrace(file?: string): StepTraceRead;
/** 一次调用（同一 `seq`）的行走廊：按落盘序原样给出（不排序、不去重）。 */
export declare function rowsOfSeq(read: StepTraceRead, seq: number): readonly StepRow[];
/** 一条信号上的**模块执行序**（只取 `step='handle'`，按落盘序＝真实执行序）。 */
export declare function modulesOfSeq(read: StepTraceRead, seq: number): readonly string[];
/**
 * **结算步 → trace 行**：把到期结算回交的 report 按 `steps[]`／`drivers[]` 拆成行。
 * - 五个 runner（`diary-write`／`consolidate`／`merge`／`erosion`／`hibernate`）各一行：`step='settle'`、
 *   `wrote=null`（runner 不写缓存片区）；
 * - 两个驱动步（`jobs.timer`＝日历档／`jobs.beat`＝心跳档）各一行：`module='jobs.timer'`／`'jobs.beat'`。
 *   〔H39·FA〕kind 名由 `'tick'` 改 `'beat'`（`tick` 不再当时间用）；`'timer'` 保留（日历定时）。
 *
 * `error` 的口径（**定义写在这里，别处不另定**）：`null`＝这步做成了或按口径没到点（`produced`／`skipped`／`run`）；
 * 非 `null`＝这步**没跑成**（缺入参 `missing`），内容是它自己回交的 `reason` 原话。
 * ⚠️ runner **真抛错的**那条被 S2 折成 `status='skipped'`＋`reason`（「runner「…」失败」）——本层**不靠
 * 匹配话术**去还原它，故这类失败在本 trace 里表现为 `error:null`；它的原话留在结算自己的
 * `steps.jsonl`（`app/reports/h27-runners.md` §4 的读数来源）。这是**已知边界**，不假装能区分。
 *
 * 入参是**未知形状**（`unknown`）：只按字段名与类型取，形状不对 ⇒ 一行不产（不猜、不拿 `0` 顶）。
 */
export declare function settlementStepRows(input: {
    readonly seq: number;
    readonly signal: string;
    /** 〔H39·FD〕本步所属信号的**真实时刻**（`signal.trace.at`）；结算步与派发用的是同一条信号 ⇒ 同一格。 */
    readonly at: number | null;
    readonly report: unknown;
}): readonly StepRow[];
