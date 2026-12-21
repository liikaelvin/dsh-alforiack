import type { DiaryBackup, DiaryBackupRecord } from '../../ports/diary-backup.js';
import { type RecallEntry } from './evolution.js';
import type { DiaryPromptEnv } from '../diary/prompt-call.js';
/** 日记落点（简报口径原样）。**只作装配侧的产品路径常量**——本件不再拿它当缺省（F4 删自定位）。 */
export declare const RUNTIME_DIARY_DIR = "app/runtime/diary";
/**
 * **注入的落盘口**（F4）：日记相关的 fs 写全部经这两个口，本件自己不找落点、不自己写盘。
 * 实现方在装配点（`adapters/ui-api-wired.ts` 一类的唯一装配处）给：产品实现＝`main.io` 的落盘队列。
 * 〔H37〕**旧版备份那一口（`writeDiaryBackup`）已删**：备份改走 `ports/diary-backup.ts` 的只追加操作日志，
 * 不再有「同目录 `.bak`」这条产品路径。
 */
export interface DiaryWrites {
    /** 日记正文（`<diaryDir>/<day>.md`）；`day` 是 `YYYY-MM-DD` 日键，落点由实现方决定。 */
    readonly writeDiaryText: (day: string, text: string) => void;
    /** 记忆库**整份文档**（本件只读＋追加一条，落盘归实现方——不新增第二个记忆库写入口）。 */
    readonly writeMemoryDocument: (value: Record<string, unknown>) => void;
}
/** 缺注入的错误：**点名缺哪一格**（`field`），不兜底、不静默。 */
export declare class MissingDiaryWriteError extends Error {
    readonly field: string;
    constructor(field: string);
}
/**
 * **兼容实现体**（转调，本件**不含 fs 调用**）：把 `DiaryWrites` 两口落成真盘。**不是缺省值兜底**——
 * 是给不接 main 编排的调用方（门禁脚本／自测）显式选用的实现体；产品装配必须注入 `main.io` 的实现。
 * 〔H37〕实现体在 `core/persist/diary-write-fs.ts`（〔deps-fix〕自 adapters 搬入；判据①：`memory/**` 里 0 处 fs 写 API 调用）。
 * 日键判据 `diaryPath` 由本件**注入**进去（判据只留一份，实现体不复制那条正则）。
 */
export declare function createFsDiaryWrites(options: {
    readonly diaryDir: string;
    readonly memoryFile: string;
}): DiaryWrites;
/** 记忆条目的类型标记（简报原文 `kind='diary'`）。 */ export declare const DIARY_KIND = "diary";
/** 简报「3–5 句」——两端都在简报里，本件不另设阈值。 */
export declare const DIARY_SENTENCE_MIN = 3, DIARY_SENTENCE_MAX = 5;
/** 简报「第一人称」的唯一判据字符。 */ export declare const DIARY_SELF = "\u6211";
/** 简报 D3「`what`＝日记摘要（**≤60 字**）」——上限出自简报，本件不另设。 */
export declare const DIARY_WHAT_MAX_CHARS = 60;
/** 简报 D3「`when`＝**当日 23:59**」⇒ 23:59:00 距当日切点的秒数（23×3600＋59×60）；不是新阈值，是把「23:59」写成秒。 */
export declare const DIARY_DAY_END_SECONDS: number;
/** 简报 D3「带 `source:'diary:<日期>'`」的前缀（格式逐字取简报）。 */
export declare const DIARY_SOURCE_PREFIX = "diary:";
/** 本地模型口（只要求一个 `complete`；地址/模型名/预算归调用方，本件不造）。 */
export interface DiaryModel {
    complete(prompt: string): Promise<string>;
}
/** 一条来源记忆：`id` 用于巩固，`text` 只用于提示词。
 *  **D3**：`taken` 里要参与巩固的那些条目须是**合回忆尺子的整条**（`consolidateOnDiary` 要 `activation`／`recallCount`／
 *  `weight`，缺即抛、不补默认）——`writeDiary` 只读 `id`／`text`，其余键原样随行传入（`core/memory/evolution.ts` 的
 *  `fieldNum` 缺席即抛就是这条判据的执行者）。 */
export interface DiarySource {
    readonly id: string;
    readonly text: string;
}
/** 巩固口：入参是**当天被取进材料的那批整条**（缺省实现直接转 `consolidateOnDiary`）。 */
export type DiaryConsolidator = (entries: readonly DiarySource[], anchor: number) => readonly RecallEntry[];
/** 一次日记的结果：写没写、落在哪、记忆里那条、巩固了哪些、以及如实交回的 gaps。 */
export interface DiaryRun {
    readonly written: boolean;
    readonly path: string | null;
    readonly entryId: string | null;
    readonly what: string | null;
    readonly tokens: readonly string[];
    readonly consolidated: readonly string[];
    readonly gaps: readonly string[];
    readonly reason: string;
}
export interface WriteDiaryInput {
    /** **前一天**的日键（`YYYY-MM-DD`）。 */
    readonly dayKey: string;
    /** 当天被取进材料的记忆（提示词来源 ＋ 巩固对象）。 */
    readonly taken: readonly DiarySource[];
    /** 当天新增的回忆（只进提示词）。 */
    readonly fresh: readonly DiarySource[];
    /** 该日 23:59 的 unix 秒（口径由调用方给：时区反推是 gap）。 */
    readonly dayEndSeconds: number;
    readonly memoryFile: string;
    /** **必注入**（F4 删自定位）：日记落点目录；缺 ⇒ `MissingDiaryWriteError`（不回退 `RUNTIME_DIARY_DIR`）。 */
    readonly diaryDir: string;
    /** **必注入**（F4）：六处 fs 写全部经此口；缺 ⇒ `MissingDiaryWriteError`（本件自己不写盘）。
     *  类型上留可选是**过渡**：调用方 `core/modules/due-settlement.ts` 不在本单写域（改它的调用点会让 S2 红），
     *  它今天没交这一格 ⇒ 走到日切写日记时会**抛并点名**（`WriteDiaryInput.writes`），由该件所有者补注入。 */
    readonly writes?: DiaryWrites;
    /**
     * 〔H37〕**备份端口＋事件时刻**（`ports/diary-backup.ts` 的实现由装配点注入）。
     * 给了 ⇒ 每次写正文前先 append 一条 `event:'write'` 的全文快照（**先留痕迹再动活体**；
     * 备份写失败 ⇒ 真抛，正文不动）。不给 ⇒ 本件不产备份记录（**不静默兜底到 `.bak`**：那条路已删）。
     * 为什么自带 `at`：本件没有时基（`WriteDiaryInput` 里只有 `dayEndSeconds`＝该日 23:59，**不是**事件时刻），
     * 让本件读钟就是自定数值 ⇒ 时刻一律由调用方给。
     */
    readonly backup?: DiaryBackupSink;
    readonly model: DiaryModel;
    /** 巩固函数（缺省＝`evolution.consolidateOnDiary`；桩自测在此注入计数器）。
     *  `taken` 须是**合回忆尺子的整条**（`consolidateOnDiary` 要 `activation`／`recallCount`；缺即抛，不补默认）。 */
    readonly consolidate?: DiaryConsolidator;
    /** 词元抽取（缺省＝`token-index.extractTokens`，§2.3 同源）。 */
    readonly tokensOf?: (text: string) => readonly string[];
    /**
     * **U2（§3.6）**：日记这一次调用走**统一调用层**（`core/diary/prompt-call.ts:composeDiaryWithPrompt`，
     * `kind='diary'`，记录落缓存 `prompts` 片区，3–5 句／第一人称由统一层校验）。
     * 不给 ⇒ 保留改前原路（`model.complete(diaryPrompt(...))`＋本件 `diaryVerdict`）。三个外来值（模型名／
     * 毫秒源／记录写口）由入口适配层造（`adapters/prompt-env.ts`），本件不造默认值。
     */
    readonly prompts?: DiaryPromptEnv;
}
/** 日记文件路径；日键形不符 ⇒ 抛（不猜日期、不拿今天顶）。 */
export declare function diaryPath(dir: string, dayKey: string): string;
/** 提示词（口径都在简报里；材料为空的那一段整块不出现，不塞占位）。 */
export declare function diaryPrompt(dayKey: string, taken: readonly DiarySource[], fresh: readonly DiarySource[]): string;
/** 模型输出的合规判定：**空／句数不在 3–5／第一人称错／有标题或列表 ⇒ 不合规**（不合规就不写、记 gap）。 */
export declare function diaryVerdict(raw: string): {
    readonly ok: boolean;
    readonly text: string;
    readonly sentenceCount: number;
    readonly gaps: readonly string[];
};
/** 摘要＝正文**第一句**（团队构造：简报只写「摘要」，长度未载 ⇒ 不截字符、只取首句）。 */
export declare function diaryWhat(text: string): string;
/**
 * 摘要**按码点**取到简报的 60 字上限（D3）：基底仍是第一句（`diaryWhat`，本件既有口径），
 * 超过 `DIARY_WHAT_MAX_CHARS` 就截断并回报 `clipped`（**截断这件事要如实交回，不静默**）。
 * 注：`diaryWhat` 本身一字未改（`core/memory/handlers/diary.ts` 的 `diary.what` 仍取第一句，行为不变）。
 */
export declare function diarySummary(text: string): {
    readonly what: string;
    readonly clipped: boolean;
};
/** 备份的注入格：**端口＋事件时刻**（时刻由调用方给，本件不读钟——`WriteDiaryInput` 里没有时基）。 */
export interface DiaryBackupSink {
    readonly port: DiaryBackup;
    /** 事件时刻（epoch 秒，与仓内 `when`／`lastSeenAt` 同一口径）。 */
    readonly at: number;
}
/** 全文快照类事件：`write`（写／覆盖）／`annotate`（批注）／`strike`（划掉）／`privacy`（私密标记）——
 *  四者的活体语义都是「正文仍是那一刻这一份」，故 `content` ＝**那一刻的全文**。 */
export declare function diaryBackupRecordOf(input: {
    readonly at: number;
    readonly event: 'write' | 'annotate' | 'strike' | 'privacy';
    readonly dayKey: string;
    readonly content: string;
}): DiaryBackupRecord;
/**
 * **涂抹／划掉**（owner：「涂抹就是替换字符」）⇒ 记录必须三样俱全：
 * ①**替换前原文**（`replaced.text`）②**位置**（`replaced.start`／`replaced.end`，`[start, end)` 码元区间）
 * ③**替换后的样子**（`replacement`）。`content` ＝**替换后的全文**（恢复时由 ① 逆推回替换前那一版）。
 * 位置不合法（非整数／越界／`end < start`）⇒ 真抛，不夹断（夹断会把「涂错了地方」掩盖成一次合法涂抹）。
 */
export declare function diaryRedactionRecord(input: {
    readonly at: number;
    readonly event: 'redact' | 'strike';
    readonly dayKey: string;
    /** 替换**前**的全文（涂抹发生在它上面）。 */
    readonly before: string;
    readonly start: number;
    readonly end: number;
    /** 替换**后**那一段的样子（空串＝真删掉这一段——「对她来说删掉就是真的删除」）。 */
    readonly replacement: string;
}): DiaryBackupRecord;
/** **删除**（活体真删、不可逆）：`content` ＝**删除前全文**——备份是这一份内容唯一的存留处。 */
export declare function diaryDeleteRecord(input: {
    readonly at: number;
    readonly dayKey: string;
    /** 删除**前**的全文。 */
    readonly deletedContent: string;
}): DiaryBackupRecord;
/**
 * **写前一天日记**：有事才写（`taken`＋`fresh` 都空 ⇒ 不调模型）→ 判合规 → 落 `<日期>.md` → 进记忆一条 → 调巩固。
 * 不合规／无材料 ⇒ `written:false` ＋ `gaps`（**不写半成品、不留空标题**）。模型/写盘异常 ⇒ 真抛（不吞）。
 */
export declare function writeDiary(input: WriteDiaryInput): Promise<DiaryRun>;
/** 一天的日界（与 `core/diary/library.ts:dayKey` 的切片互逆；`dayCut` 由调用方给，本件不猜时区）。 */
export interface DiaryDayBounds {
    readonly start: number;
    readonly end: number;
}
/** 日键＋日切口径 ⇒ 该日的 `[start, end)`（epoch 秒）。日键形不符 ⇒ 抛。 */
export declare function diaryDayBounds(day: string, dayCut: {
    readonly offsetHours: number;
    readonly splitHour: number;
}): DiaryDayBounds;
/** 记忆行 → 当日两批材料（判据见上方「材料口径」；行缺 `id` 或缺正文 ⇒ 不进材料）。 */
export declare function diaryMaterialsOf(rows: readonly Readonly<Record<string, unknown>>[], bounds: DiaryDayBounds): {
    readonly taken: readonly DiarySource[];
    readonly fresh: readonly DiarySource[];
};
/** 造这个写入体要什么（**全部由调用方给**：模型口／日切口径／记忆库路径；本件不造默认路由也不造默认时区）。 */
export interface DiaryWritePortOptions {
    readonly model: DiaryModel;
    readonly dayCut: {
        readonly offsetHours: number;
        readonly splitHour: number;
    };
    /** 记忆库文件（必给：产品真盘／副本由调用方声明，本件不猜路径）。 */
    readonly memoryFile: string;
    /** **必给**（F4 删自定位）：日记落点目录。 */
    readonly diaryDir: string;
    /**
     * **落盘口**（F4）：产品装配注入 `main.io` 的实现（日记正文由 main 落盘）。
     * 不注入 ⇒ 显式选本件导出的兼容实现体 `createFsDiaryWrites` 并打一行告警（**不静默**）——
     * 这条路只给不接 main 的调用方（门禁脚本／自测）。
     */
    readonly writes?: DiaryWrites;
    /** 〔H37〕备份端口（给了 ⇒ 每次写正文前 append 一条 `event:'write'`；事件时刻＝`input.now`）。 */
    readonly backup?: DiaryBackup;
    readonly prompts?: DiaryPromptEnv;
    readonly consolidate?: DiaryConsolidator;
    readonly tokensOf?: (text: string) => readonly string[];
    /** 材料来源（缺省＝读 `memoryFile` 并按 `diaryMaterialsOf` 分两批）。 */
    readonly materials?: (day: {
        readonly date: string;
        readonly start: number;
        readonly end: number;
    }) => {
        readonly taken: readonly DiarySource[];
        readonly fresh: readonly DiarySource[];
    };
}
/** 兼容路告警原文（**不静默**：进程里没有 `console`（`app/tsconfig` 无 dom lib），改成可读的告警表）。 */
export declare const DIARY_WRITES_FALLBACK_NOTE = "\u672A\u6CE8\u5165 DiaryWrites \u21D2 \u7528\u672C\u4EF6\u5BFC\u51FA\u7684 fs \u5B9E\u73B0\u4F53\u843D\u76D8\uFF08\u65E5\u8BB0\u4E0D\u7ECF main\uFF1B\u4EC5\u9650\u4E0D\u63A5 main \u7684\u8C03\u7528\u65B9\uFF09";
/** 读到过的告警（判据/仪器读这个；`createDiaryWritePort` 走兼容路时进一条，去重）。 */
export declare function diaryWriteAdvisories(): readonly string[];
/**
 * 包成触发链要的写入体：`{date, now} → {path}`。
 * **没写成（无材料／不合规）⇒ 抛**（触发链据此记 `skipped`＋原因，**不假装写了**）；
 * 写成 ⇒ 返回该文件路径。`now` 只随形状传入（`when` 用简报的「当日 23:59」，不用写入时刻）。
 */
export declare function createDiaryWritePort(options: DiaryWritePortOptions): (input: {
    readonly date: string;
    readonly now: number;
}) => Promise<{
    readonly path: string;
}>;
