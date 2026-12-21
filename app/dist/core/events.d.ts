/**
 * core/events.ts —— **信号清单**（A3「main 当神经」的第一半：只立形状，不含任何业务）
 *
 * ## 这是什么
 * 一回合要发生的事，全部先变成**一条信号**（`Signal`）：谁发的（`emitter`）、走哪条道（`lane`）、
 * 带什么载荷（`payload`）、编号与时刻（`trace`）。**信号里没有业务值**——它只说明「该谁动手了」。
 * 分派（谁听哪条信号）与执行（单写队列／游标／阻塞门）在 `core/main.ts`。
 *
 * ## 信号清单的取材（不自造段名）
 * 16 条段信号的名字**逐字照** `core/pipeline.ts:PIPE_SEGMENTS`（滑档…飞升；`team/PIPE-CHECK.md` §二 1→16），
 * 另加 3 条**生命周期**信号（`turn.open`／`turn.persist`／`turn.close`：入口开一轮／落盘／收一轮），
 * 再另加 2 条**空白通知**（`world.blank.begin`／`world.blank.end`：〔B-23／`DECISIONS #60`〕世界在
 * 「软件关闭 → 回来那一刻」几乎同时发的两条，各带自己的 `at` 时间戳）。
 * 段名与 `PIPE_SEGMENTS` 的一致性由 `_tmp/a3/selftest-a3.mjs` 逐条比对（防两边各写一份走样）。
 *
 * ## 本批边界（A3）
 * - **不实现业务**：本件没有一处算式、没有一处读写、没有默认业务值。
 * - **不自动串链**：骨架**不**保证 `s1 → s16` 自己往下走；下一段怎么来＝由上游模块 `emits` 出来，
 *   或由入口按 PIPE 顺序入队（两者都只是「把信号放进队列」）。谁发信号＝`SignalSpec.emitter` 如实记，
 *   本批**没有任何入队点被接线**（`note` 里逐条写「本批状态」）。
 * - **钟不在此读**：`trace.at` 由调用方给（`core/event/entry.ts` 的口径：钟只在事件入口读一次）。
 */
/** 行进道：本地串行（`local`）／云端（`cloud`，可并行——见 `core/main.ts` 的阻塞门）。 */
export type Lane = 'local' | 'cloud';
/**
 * 一条信号的「出身」：与缓存条目同形的 `trace`（`{trigger, at, seq}`，《参数与接口契约（原规格文件已删，以此处为准）》 §4 的落地面）。
 * `at`＝这条信号被**入队**的时刻（epoch 秒，由调用方给）；`seq`＝入队序号（单调，跨停机由游标续）。
 */
export interface CacheTrace {
    /** 谁触发的：入口名／模块 id／`replay`（重放）。自由串，只作留档，不参与判定。 */
    readonly trigger: string;
    /** 入队时刻（Unix epoch 秒）。 */
    readonly at: number;
    /** 入队序号（从 1 起单调递增；重启后从游标 `seq + 1` 续）。 */
    readonly seq: number;
}
/** 一条信号的全部形状（载荷是**不透明**的：本件不认任何业务键）。 */
export interface Signal {
    readonly id: SignalId;
    readonly trace: CacheTrace;
    readonly lane: Lane;
    readonly payload: Readonly<Record<string, unknown>>;
}
/** 信号条目（清单的一行）：只描述「这条信号是什么／谁发／走哪条道」，不描述「怎么算」。 */
export interface SignalSpec {
    readonly id: SignalId;
    /** 人读的名（段信号＝`PIPE_SEGMENTS` 的原字）。 */
    readonly title: string;
    /** 谁发这条信号（如实记；本批多数未接线，见 `note`）。 */
    readonly emitter: string;
    readonly lane: Lane;
    /** 本批状态与口径注记（**逐条写清「骨架里还没接线」**，免得看成业务已通）。 */
    readonly note: string;
}
/**
 * 信号清单的**唯一列表**（21 条＝16 段＋3 生命周期＋**2 条空白通知**〔B-23／`DECISIONS #60`〕）。
 * 顺序＝清单顺序，**不代表执行序**：执行序只由入队序（`Signal.trace.seq`）决定。
 */
export declare const SIGNAL_IDS: readonly ["turn.open", "s1.slide", "s2.archive", "s3.derive", "s4.perceive", "s5.appraise", "s6.emotion", "s7.affection", "s8.memory-write", "s9.memory-read", "s10.forget", "s11.expression", "s12.world", "s13.diary", "s14.time", "s15.safety", "s16.ascension", "turn.persist", "turn.close", "turn.post", "creed.post", "world.blank.begin", "world.blank.end", "world.sleep", "world.wake"];
export type SignalId = (typeof SIGNAL_IDS)[number];
/** 逐条登记（段名逐字照 `PIPE_SEGMENTS`；`emitter`／`note` 写实，不写「已接线」）。 */
export declare const SIGNAL_REGISTER: readonly SignalSpec[];
/** 条目表（按 id 取）；建表时校验：无重复、无缺项（缺 ⇒ 抛，不静默跳过）。 */
export declare const SIGNAL_SPEC_OF: Readonly<Record<SignalId, SignalSpec>>;
/** 是不是清单里的信号（收窄用；未知串一律 false，不猜）。 */
export declare function isSignalId(value: unknown): value is SignalId;
/** 按 id 取条目；不在清单 ⇒ 抛（带原串，便于定位是谁发了不存在的信号）。 */
export declare function signalSpecOf(id: string): SignalSpec;
/**
 * 入队请求：`seq` 不给 ⇒ 由 `core/main.ts` 按游标补（`seq` 只给重放用）；`at` 不给 ⇒ 取本轮 `roundAt`。
 * 〔B-30〕`roundAt` **必填**：main 内不读钟（#67「时间就是从触发器给的」）⇒ 这一轮的时刻由调用方给。
 */
export interface EnqueueRequest {
    readonly id: string;
    readonly trigger: string;
    readonly payload?: Readonly<Record<string, unknown>>;
    /** 显式序号（仅重放用）：必须为正整数；不给 ⇒ 取「上一个序号＋1」。 */
    readonly seq?: number;
    /**
     * 〔B-30〕**本轮的时刻**（epoch 秒）：触发器这一拍读到的那一次钟（＝这一轮跑在「什么时候」）。
     * **必填**；缺／非有限数 ⇒ `main.enqueue` 当场抛并点名（不拿系统钟或 `at` 兜底）。
     * 用途：`at` 不给时的信号时刻缺省（`request.at ?? roundAt`）。
     */
    readonly roundAt: number;
    /** 本条信号自己发生的时刻（epoch 秒，可早于 `roundAt`）：不给 ⇒ 取 `roundAt`（main 不再读钟）。 */
    readonly at?: number;
}
/**
 * 造一条信号：校验 id 在清单里、`seq` 为正整数、`at` 为有限数；`lane` **只由清单给**（调用方不可改道）。
 * 载荷缺省＝空对象（**不是**业务默认值：本件不认载荷里的任何键）。
 */
export declare function signalOf(request: {
    readonly id: string;
    readonly trigger: string;
    readonly seq: number;
    readonly at: number;
    readonly payload?: Readonly<Record<string, unknown>>;
}): Signal;
/**
 * **信号队列**（先进先出）：只管排队与取队头，不判重、不排序、不设上限。
 * 「emits 重新排队」＝处理器产出的信号**追加到队尾**（`push`），因此排在本次已入队的所有信号之后。
 */
export interface SignalQueue {
    readonly push: (signal: Signal) => void;
    readonly shift: () => Signal | undefined;
    readonly size: () => number;
    readonly toArray: () => readonly Signal[];
}
export declare function createSignalQueue(): SignalQueue;
