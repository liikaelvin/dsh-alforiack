/**
 * adapters/ui-api-wired-turn-post.ts —— 「回合之后」两个后台信号的磁盘形状与读写：
 * `turn.post` 的边界件（整理写到哪／缺口／待并进断面的补丁）＋ `creed.post` 的待处理标记。
 *
 * 从 `ui-api-wired.ts` 按职责拆出：常量／形状／读标记／进度读数（写由模块经 `main.io` 收口）。
 */
/** `turn.post` 的片区名（与信号同 id：模块只写自己的片区）。 */
export declare const TURN_POST_PARTITION = "turn.post";
/**
 * 〔双泵·单写者〕**后台边界件**：`state/tidy-boundary.json`（产品运行目录是 `product/` ⇒ 真落
 * `product/state/tidy-boundary.json`；与 `product/state/logs`／`window-url.txt` 同一层）。
 *
 * 为什么要有这个文件：整理挪到后台之后，后台**不能再写断面**（断面只有前台一个写者）。
 * 后台把自己的结果（上次整理到哪／这次的缺口／要并进断面的那点东西）写进这里；
 * 前台下一轮开头读一次，并进那一轮唯一一次 snapshot 写。
 *
 * 形状（`TidyBoundaryRecord`）：
 * ```json
 * { "schema": "tidy-boundary/1", "at": 1764…000, "atEpochSeconds": 1764…, "daypartKey": "2026-…-#深夜",
 *   "gap": "时段收尾失败：…" | null,
 *   "patch": { "character": { "lastTidyAt": …, "lastTidyGap": … } } }
 * ```
 */
export declare const TIDY_BOUNDARY_FILE = "state/tidy-boundary.json";
/** 边界件的 schema（坏形状**抛**，不静默当「没有边界」）。 */
export declare const TIDY_BOUNDARY_SCHEMA = "tidy-boundary/1";
/** 后台写、前台读的那一份边界件的形状（`patch` 是「要并进断面的补丁」）。 */
export interface TidyBoundaryRecord {
    readonly schema: typeof TIDY_BOUNDARY_SCHEMA;
    /** 上次整理成功的时刻（epoch 毫秒）；一次都没整理过 ⇒ `0`。 */
    readonly at: number;
    /** 同上（epoch 秒）。 */
    readonly atEpochSeconds: number;
    /** 上次整理成功的时段键（幂等键）；一次都没整理过 ⇒ `''`。 */
    readonly daypartKey: string;
    /** 最近一次整理的失败／跳过原因（`null`＝没有缺口）。 */
    readonly gap: string | null;
    /** 待并进断面的补丁（前台下一轮并进那一轮唯一一次 snapshot 写）。 */
    readonly patch: Record<string, unknown>;
}
/** 〔creed.post〕待处理标记的落点（与 `state/tidy-boundary.json` 同一层、同一个 `state` 类写口）。 */
export declare const CREED_PENDING_FILE = "state/creed-pending.json";
/** 标记的 schema（坏形状**抛**，不静默当「没有待处理」）。 */
export declare const CREED_PENDING_SCHEMA = "creed-pending/1";
/** `creed.post` 的片区名（与信号同 id：模块只写自己的片区）。 */
export declare const CREED_POST_PARTITION = "creed.post";
/** 〔creed.post〕一个待处理的桩（**输入随标记带走**：整理那一拍才有的读数，下一拍不再重算）。 */
export interface CreedPendingItem {
    readonly peg: string;
    /** 登记时刻（epoch 毫秒＝整理那一拍的时刻；只作读数与留档）。 */
    readonly at: number;
    /** 宿主给那一轮的预算（秒）——creed 拍换算成**自己这一拍**的绝对截止时刻。 */
    readonly budgetSeconds: number;
    /** 这一桩的推动量（`TurnPostPlan.pushes` 原样；`null`＝登记时没有）。 */
    readonly pushes: Record<string, unknown> | null;
    /** 断面 `initParams` 那三格（`affectionBase`／`axes`／`axisValues`；`null`＝登记时没有）。 */
    readonly initParams: Record<string, unknown> | null;
    /** 回合开始时断面里的基座块（R68 的写前对账要用；`null`＝登记时没有）。 */
    readonly baseBefore: Record<string, unknown> | null;
}
/** 〔creed.post〕标记的磁盘形状（见上面注释）。 */
export interface CreedPendingRecord {
    readonly schema: typeof CREED_PENDING_SCHEMA;
    readonly at: number;
    readonly pegs: readonly string[];
    readonly done: readonly string[];
    readonly pending: readonly CreedPendingItem[];
    readonly gap: string | null;
}
/** 标记文件的读写读数（`/turn` 的 `creedProgress` 一格用它算）。 */
export interface CreedPendingProgress {
    /** 登记过的桩数（累计）。 */
    readonly pegs: number;
    /** 已跑完的桩数。 */
    readonly done: number;
    /** 还没跑的桩数（`0` ⇒ 后台 creed 拍什么都不做：一次模型请求都不发）。 */
    readonly pending: number;
}
/**
 * **读待处理标记**（模块与 `/turn` 的读数共用）。
 *
 * - 文件不在 ⇒ `null`（一次都没登记过，**不是错误**）；
 * - 有文件但形状坏（schema 不符／字段类型不对）⇒ **抛**（坏标记不静默当「没有待处理」）。
 */
export declare function readCreedPending(file?: string): CreedPendingRecord | null;
/** 标记 → `/turn` 读数那一格（`{pegs, done, pending}`；文件不在 ⇒ 三个 0）。 */
export declare function creedPendingProgress(record: CreedPendingRecord | null): CreedPendingProgress;
/** 读标记的**待处理条数**（读不动 ⇒ `null`＋原因；给后台拍的循环判「还有没有活」用）。 */
export declare function creedPendingCountOf(log: (line: string) => void): number | null;
