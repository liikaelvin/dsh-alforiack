/**
 * core/idle/expectation-tool.ts —— **「查期待」只读口**（B-27 新增工具 · 纯函数 · 零 I/O）
 *
 * ## 口径（B-27 简报逐字）
 * ```
 * 入参：无（或可选 includeMissed）
 * 返回：**她还悬着的期待**（what／何时到期／明示还是隐形／分量），按到期升序
 *   —— 不给内部维名、不给数值、不给计票过程
 * 缺件（期待账本不存在）⇒ 返回「还没有在等什么」，不许编
 * ```
 * ## 三条纪律怎么落
 * 1. **只读**：本件零 I/O、零钟；账本记录由调用方读好递进来（`ExpectationRow[]`）；
 * 2. **不给内部维名／数值／计票**：只出现 `what`（她要的那件事）／到期时刻／`明示` 或 `隐形`／分量圆点；
 *    **`family`（惯例归一键）、`hits`（第几次）、`weight` 原始数、`id`、`state` 一律不出现在回执里**；
 * 3. **缺件不编**：账本不存在 ⇒ 回执就是 `还没有在等什么`（与「账本在、但一条都没悬着」同一句，另用 `code` 区分给读数看）。
 *
 * ## 排序
 * 按 `dueAt` 升序（**早到期的排前面**）；同一到期时刻按 `what` 字典序（稳定的第二键，不随机）。
 * `pending` 之外的状态（`fulfilled`／`missed`）**不出现**在默认回执里；`includeMissed:true` 时
 * `missed` 也列（`fulfilled` 仍不列——兑现过的不是「悬着」）。
 *
 * ## 团队构造（不是所有者裁定）
 * - **到期怎么写**：仓内时区口径未载（`core/diary/library.ts:TIMEZONE_SPLIT_STUB` 同一缺口）⇒ 缺省按 **UTC**
 *   写成 `YYYY-MM-DD HH:mm`，可注入 `formatDue` 换成本地口径；
 * - **分量怎么写**：`weight`（0..1）折成 5 个圆点（`round(weight×5)`，至少 1 个实心）——**呈现用映射**，
 *   不是产品参数；之所以不写原始数，是为了「不给数值」。
 */
/** 工具的中文名（提示词与解析器共用这一份字面）。 */
export declare const EXPECTATION_TOOL_LABEL = "\u67E5\u671F\u5F85";
/** 工具的机读名（可写中英任一）。 */
export declare const EXPECTATION_TOOL_ID = "expectation";
/** 一条请求行的形态：**无入参**（行内不写关键词）。 */
export declare const EXPECTATION_REQUEST_FORM = "\u3014\u68C0\u7D22\u3015\u671F\u5F85";
/** 账本里一条都没悬着（或账本不在）时**唯一**的那一句回执。 */
export declare const EXPECTATION_EMPTY_TEXT = "\u8FD8\u6CA1\u6709\u5728\u7B49\u4EC0\u4E48";
/** 账本一行（本件要看的最小面；`ExpectationRecord` 结构上满足它）。 */
export interface ExpectationRow {
    readonly id: string;
    readonly what: string;
    /** 到期时刻（**epoch 毫秒**，与 `core/memory/expectation-window.ts:ExpectationRecord.dueAt` 同单位）。 */
    readonly dueAt: number;
    readonly state: string;
    /** `explicit`＝说出口的／`implicit`＝不必再说的惯例。 */
    readonly kind: string;
    /** 分量 0..1（**只在内部折成圆点**，不回执原始数）。 */
    readonly weight: number;
}
/** 回执里的一行（读数用；`text` 才是给她看的那一份）。 */
export interface PendingExpectationRow {
    readonly what: string;
    readonly dueAt: number;
    readonly kindLabel: '明示' | '隐形';
    /** 整行原文（进回执）。 */
    readonly line: string;
}
/** 一次查期待的回执。 */
export interface ExpectationLookup {
    readonly tool: typeof EXPECTATION_TOOL_ID;
    /** `ok=true` ⇔ 至少一条悬着（负控制看 `code`：账本缺 vs 没悬着）。 */
    readonly ok: boolean;
    readonly code: 'ok' | 'none-pending' | 'ledger-missing';
    readonly count: number;
    /** 给她看的那一段（非空；空态＝`EXPECTATION_EMPTY_TEXT`）。 */
    readonly text: string;
    readonly rows: readonly PendingExpectationRow[];
}
/** 缺省的到期格式（UTC；团队构造，见文件头）。 */
export declare function formatDueUtc(dueMs: number): string;
/** 分量圆点（5 格；呈现用映射，`weight` 非 0..1 ⇒ 抛，不夹取）。 */
export declare function weightDots(weight: number): string;
/**
 * **她还悬着的期待**（默认只 `pending`，按到期升序）。
 * @throws 行字段不合法（`what` 非串／`dueAt` 非有限数／`weight` 越 0..1）⇒ 抛（不跳行、不按 0 顶）。
 */
export declare function pendingExpectationsOf(input: {
    readonly records: readonly ExpectationRow[];
    /** 此刻（epoch 毫秒）——只用于判「已过期」这半句，不参与排序。 */
    readonly nowMs: number;
    readonly includeMissed?: boolean;
    readonly formatDue?: (dueMs: number) => string;
}): readonly PendingExpectationRow[];
/** 「查期待」的唯一入口：给账本行 → 回执（`text` 即她看到的那一段）。 */
export declare function lookupExpectations(input: {
    readonly records: readonly ExpectationRow[];
    readonly nowMs: number;
    readonly includeMissed?: boolean;
    readonly formatDue?: (dueMs: number) => string;
}): ExpectationLookup;
/**
 * **账本缺件**时的回执（`EXPECTATION_EMPTY_TEXT`，`code:'ledger-missing'`）：
 * 与「账本在、没悬着」同一句给她看，读数侧分得清（`code`）。
 */
export declare function missingLedgerLookup(): ExpectationLookup;
/**
 * 提示词**材料块**里的工具声明一行（不是 `spec.ts` 的逐字件；那段一个字不许动，这一行属于「已有材料」）。
 * 读点：`core/idle/cycle.ts:idleMaterialsOf` 把它接在逐字提示词之后。
 */
export declare function expectationToolDeclaration(): string;
/** 请求行的标记（与 `core/retrieval-round.ts:RETRIEVAL_REQUEST_MARK` 同一字面；本件不 import 它，免得两条协议互相拉扯）。 */
export declare const IDLE_LOOKUP_MARK = "\u3014\u68C0\u7D22\u3015";
/**
 * 从模型输出里认「查期待」请求：行首 `〔检索〕` ＋ 工具名是 `查期待`／`期待`／`expectation`（不带关键词）。
 * 返回命中的行（原文）；其余行不认（交给 JSON 解析器）。**空条目**行（`〔检索〕期待｜xx`）不算——
 * 这个工具没有入参，带了关键词说明她理解错了，交给调用方回告（`rejected`）。
 */
export declare function parseExpectationLookups(text: string): {
    readonly requests: readonly string[];
    readonly rejected: readonly string[];
};
