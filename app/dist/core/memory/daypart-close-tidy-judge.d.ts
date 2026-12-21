/**
 * core/memory/daypart-close-tidy-judge.ts —— **判断**：时段收尾要不要整理（跨时段 ＋ 该段有内容，两条）。
 *
 * 纯判定：只读时间戳与轮数，不看事件内容、不调模型、不写状态；理由里带真实时段键与轮数。
 */
/** 数据件路径（只作指针；本件不读文件）。 */
export declare const DAYPART_CLOSE_PARAMS_PATH = "app/data/daypart-close.json";
/**
 * ③ 连续多轮的下限——**已废止，不再被读**（〔双泵·口径 2026-11〕）。
 *
 * 所有者口径逐字：「整理与对话异步 ⇒『等空闲』没有意义」；整理的触发前提只剩两条：
 * ① 跨时段 ② 该段有内容。所以下面两个常量与 `app/data/daypart-close.json` 里的
 * `minTurns`／`idleMs` **都不再参与判定**（数据件与其键保留，只为不破坏既有读数脚本与数据件形状；
 * 代码这一侧已无读取点——`shouldTidyAtDaypartEnd` 不再看它们）。
 */
export declare const DAYPART_CLOSE_MIN_TURNS = 3;
/** ② 空闲下限：15 分钟（毫秒）——**已废止，不再被读**（理由同上一条）。 */
export declare const DAYPART_CLOSE_IDLE_MS: number;
/** 提示词版本（读数挂载点）。 */
export declare const TIDY_PROMPT_VERSION = "h277-v2";
/** 模型调用上限（简报硬要求 ≥300）。 */
export declare const TIDY_MAX_TOKENS = 400;
/** 采样温度。 */
export declare const TIDY_TEMPERATURE = 0;
/** 思考链开关（简报硬要求必带）。 */
export declare const TIDY_THINKING: Readonly<{
    type: "disabled";
}>;
/** 主旨字数上限（只作读数，不丢内容）。 */
export declare const TIDY_THEME_MAX_CHARS = 25;
/**
 * 判定入参。`now`／`lastTurnAt` 是 **epoch 毫秒**。
 *
 * 〔双泵·口径 2026-11〕改后只剩两条前提：**① 跨时段 ② 该段有内容**。
 * `minTurns`／`idleMs` **仍在入参里**（既有调用方照旧传，编译不改），但**不再被读**——
 * 「等空闲」在「整理与对话异步」之后没有意义（所有者口径）。
 */
export interface ShouldTidyRequest {
    readonly now: number;
    readonly lastTurnAt: number;
    /** 该时段内的对话轮数（调用方数；本件不猜）。**这就是「有没有内容」的判据**（≥1 即算有内容）。 */
    readonly daypartTurns: number;
    /** **已废止，不再被读**：连续的轮数下限（旧第三条门控）。留着只为既有调用方不必改。 */
    readonly minTurns?: number;
    /** **已废止，不再被读**：空闲下限（毫秒，旧第二条门控）。留着只为既有调用方不必改。 */
    readonly idleMs?: number;
    /** 时区偏移（UTC+8；与 H274 同一份）。 */
    readonly utcOffsetHours?: number;
}
/**
 * 判定读数：布尔 ＋ 可读理由 ＋ **两条**判据各自的过／不过。
 *
 * ⚠️ `idleMs`／`minTurns`／`idleLimitMs`／`idleOk`／`turnsOk` 几格是**旧读数的形状保留**，
 * 现在不再参与判定：`idleOk` 恒 `true`（没有这条门控）、`turnsOk` ≡ `contentOk`、`minTurns` 恒 `1`。
 * 新读新写的代码请读 `crossed`／`contentOk`／`tidy`／`why`。
 */
export interface ShouldTidyReading {
    readonly tidy: boolean;
    /** 一句话理由（带真实时段键与轮数，可直接进报告／读数）。 */
    readonly why: string;
    readonly nowKey: string;
    readonly turnKey: string;
    readonly crossed: boolean;
    /** 〔双泵〕**② 该段有内容**：`daypartTurns >= 1`（没有可配置的下限——下限就是「有」与「没有」）。 */
    readonly contentOk: boolean;
    /** 该段观察到的空闲时长（毫秒；**只是读数**，不再是门控）。 */
    readonly idleMs: number;
    readonly daypartTurns: number;
    /** 恒 `1`（旧字段的形状保留；判定不再看它）。 */
    readonly minTurns: number;
    /** 恒 `0`（旧字段的形状保留；判定不再看它）。 */
    readonly idleLimitMs: number;
    readonly idleOk: boolean;
    readonly turnsOk: boolean;
    readonly checks: readonly string[];
}
/**
 * **判定**：跨时段 ＋ 该段有内容 ⇒ `tidy:true`（〔双泵·口径 2026-11〕两条）。
 *
 * 改前是三条（跨时段 ＋ 空闲 ≥ `idleMs` ＋ 轮数 ≥ `minTurns`）。所有者口径：
 * **整理与对话异步 ⇒「等空闲」没有意义**，那两条门控删掉；「有内容」由 `daypartTurns >= 1` 判
 * （没有可配置的下限，也不再看数据件的 `minTurns`／`idleMs`）。
 *
 * 只读时间戳与轮数；不看事件内容、不调模型、不写任何状态。
 */
export declare function shouldTidyAtDaypartEnd(request: ShouldTidyRequest): ShouldTidyReading;
