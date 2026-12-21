/**
 * core/memory/record.ts —— 〔memory-v2·N2〕**记忆库的记录语法（纯函数，零 I/O）**
 *
 * ## 它是什么
 * 所有者 2026-11-30 规定（`docs/memory-v2.md` §九-9.1）：
 *
 * ```text
 * 用户：……
 * 角色[分析]
 * 角色[回忆]
 * 角色[分析]
 * 角色：……
 * ```
 *
 * 「记忆的最小单位是**行**；行首的『谁＋做什么』就是这条记忆自带的标签；
 *  分类不靠语义判断：**行类型即分类**（用户／角色[分析]／角色[回忆]／角色[工作]／她的话）。」
 * ——这条与 §二「工具标识即标签」是同一条原则在记录层的落地：**不建任何人工词表**。
 *
 * ## 本件只做四件事（都不碰盘、不读钟）
 * 1. 行类型与行文本的**唯一出处**（`userRecordLineOf` 等五个构造器）；
 * 2. 〔memory-v2 覆盖版·R1〕**输入行 `SourceLine` 带时刻**：`sourceLineOf`／`recordLineOf`／`parseRecordLine`
 *    （磁盘行＝`YYYY-MM-DD HH:MM:SS 行文本`；**旧格式（行首没时刻）作废**：`parseRecordLine` 一律抛）；
 * 3. **当天文件名**（`recordDayKeyOf` 按本地日切，`recordFileNameOf` 给 `<YYYY-MM-DD>.md`）；
 * 4. 形状校验：空串一律抛（不兜底、不编空行）。
 *
 * ## I/O 在哪
 * 写盘在 `adapters/record-file.ts`（`appendRecordLines`）。本件**不 import `node:fs`**——
 * 照 H37 的处置（`core/memory/diary-write.ts` 文件头：fs 写调用已搬进 adapters）。
 *
 * ## 与「历史 vs 记忆」的关系（§9.4）
 * 这份剧本**就是历史**（用户能往回翻的全部内容）；记忆＝剧本按时段切块后的**衰减视图**。
 * ⇒ 不需要再单独维护「记忆摘要库」，摘要彻底退场。
 */
/**
 * 行类型（§9.1，**只有这五种**；不新增、不用语义判断）：
 * - `user`　　`用户：…`（对话输入）
 * - `her`　　 `角色：…`（她说出口的话）
 * - `analysis` `角色[分析]：…`（思维链／推理）
 * - `recall`　`角色[回忆]：…`（检索调用与命中）
 * - `work`　　`角色[工作：<工具标识>]`（工具调用：`memory.tidy`／`worker.dispatch`／`handoff`／`propose_entry`…）
 */
export type RecordLineKind = 'user' | 'her' | 'analysis' | 'recall' | 'work';
/** 五种行类型（顺序即文档顺序；自检与显示层用同一份）。 */
export declare const RECORD_LINE_KINDS: readonly RecordLineKind[];
/** 收不到思维链时那一行（§9.3 逐字：「收不到就写 `角色[分析]（缺）` 并记 gap，不编」）。 */
export declare const RECORD_ANALYSIS_GAP_LINE = "\u89D2\u8272[\u5206\u6790]\uFF08\u7F3A\uFF09";
/**
 * 上面那一行**作为一条输入行**时的 `text`（`角色[分析]` 与 `（缺）` 之间**没有冒号**，
 * 所以它不能按 `角色[分析]：` 那个前缀切）。
 *
 * 为什么要有这一格（〔memory-v2 覆盖版·R1〕的连带要求，2026-12-01 真跑抓到）：
 * R1 要求**每一行都能解析回 `SourceLine`**（打包按段取行；解析不了的行会进 `readRecordSourceLines`
 * 的 `broken` ⇒ 永远进不了区块）。而磁盘写口（`adapters/memory-record-file.ts:appendRecordLines`）
 * 收的是行文本、写前**先解析再规范化序列化**——于是「§9.3 的字面没有冒号 ⇒ 解析口不认 ⇒ 整批抛」，
 * 连同一批的 `用户：`／`角色：` 都写不进去（`_tmp/g4/route-run/.../records/2026-12-01.md` 只剩两行工作行，
 * gate S16 逮住的就是这一处）。
 *
 * 处置：把「缺」认成**分析行的一种合法文本**——解析 `角色[分析]（缺）` ⇒ `{kind:'analysis', text:'（缺）'}`，
 * 序列化 `text === '（缺）'` 的分析行 ⇒ 逐字还原成 `角色[分析]（缺）`。两边都稳定，§9.3 的字面一个字不改。
 */
export declare const RECORD_ANALYSIS_GAP_TEXT = "\uFF08\u7F3A\uFF09";
/** `用户：…`（她听见的话）。 */
export declare function userRecordLineOf(text: string): string;
/** `角色：…`（她说出口的话）。 */
export declare function herRecordLineOf(text: string): string;
/** `角色[分析]：…`（她想过的）。 */
export declare function analysisRecordLineOf(text: string): string;
/**
 * `角色[回忆]：…`（她查过的）。
 * 命中条数写进行文本——「回忆命中 ⇒ 该条加分」（§10.2）要一眼看得出这一次想起的是几条。
 */
export declare function recallRecordLineOf(query: string, hitCount: number): string;
/**
 * `角色[工作：<工具标识>]`（她做过的）。
 * 工具标识**原文照抄**（§二：`memory.tidy`／`worker.dispatch`／`handoff`／`propose_entry`…），
 * 不翻译、不归类、不造词；要不要显示成人话是显示层的事（`chat.html:TOOL_TEXT`）。
 */
export declare function workRecordLineOf(tool: string): string;
/**
 * ─────────────────────────────────────────────────────────────────────────────
 * 〔memory-v2 覆盖版·R1〕**输入行 SourceLine 带时刻**
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * 设计（`docs/memory-v2.md` §1）：「输入行 SourceLine：一轮里发生的事（用户／她／工具／思考）
 * `at, kind, text, tool?`」；§3-R1：「时段收尾，取该段输入行 → 新区块」。要按段取行，行就必须带时刻。
 *
 * 磁盘上的行形状（本件的实现选择；文档只规定「行要有时刻」，没规定字面形状）：
 * ```
 * 2026-11-29 21:03:07 用户：我回来了
 * 2026-11-29 21:03:09 角色[分析]：他好像在生气
 * ```
 * - 时刻用**本地墙上时间**（与 `recordDayKeyOf` 的本地日切同一口径；剧本是给人往回翻的历史）；
 * - 行文本部分与原来**逐字相同**（`用户：`／`角色[分析]：`／`角色[回忆]：`／`角色[工作：…]`／`角色：`），
 *   所以显示层照旧按前缀分类；
 * - **旧格式（行首没有时刻）作废**：`parseRecordLine` 一律抛（`docs/plan-memory-v2-override.md` §二
 *   「旧数据不读、不迁移」——不是兼容读取，是**不认**）。
 *
 * 注意：这里的时间字面没有时区后缀。解析按本地时区还原（`Asia/Shanghai` 无夏令时 ⇒ 往返精确；
 * 有夏令时的时区在「拨回」那一小时会有歧义——那是本地墙钟本身的歧义，不是本格式引入的）。
 */
/** 一条输入行（§1：`at, kind, text, tool?`）。 */
export interface SourceLine {
    /** 发生时刻（epoch 秒）。 */
    readonly at: number;
    /** 行类型（§9.1 的五种；行类型即分类）。 */
    readonly kind: RecordLineKind;
    /** 行文本（不含行首标签与时刻；非空）。 */
    readonly text: string;
    /** 工具标识（只有 `work` 行有；原文照抄，不翻译）。 */
    readonly tool?: string;
}
/** 行首时刻的形状：`YYYY-MM-DD HH:MM:SS` ＋ 一个空格 ＋ 行文本。 */
export declare const RECORD_LINE_TIME_PATTERN: RegExp;
/** 时刻 → 行首字面（`YYYY-MM-DD HH:MM:SS`，本地墙上时间）。 */
export declare function recordTimeTextOf(at: number): string;
/** 时刻字面 + 行文本 ＝ 磁盘上的一整行（时刻与行文本之间一个半角空格）。 */
export declare function recordLineOf(line: SourceLine): string;
/** 行文本片段（不含时刻）：`用户：…`／`角色[分析]：…`／…（输入行 ↔ 磁盘行的公共部分）。 */
export declare function recordLineTextOf(line: SourceLine): string;
/** 一条输入行的形状校验（返回冻结副本；空文本 ⇒ 抛）。 */
export declare function sourceLineOf(raw: SourceLine): SourceLine;
/**
 * 行文本 → 输入行（时刻由调用方给）：解析 `用户：`／`角色[分析]：` 这些前缀。
 * 前缀不认识 ⇒ 抛（不猜行类型：行类型即分类）。
 */
export declare function sourceLineOfRecordText(at: number, rawLine: string): SourceLine;
/**
 * 磁盘上的一整行 → 输入行（`<YYYY-MM-DD HH:MM:SS> <行文本>`）。
 * **旧格式（行首没有时刻）⇒ 抛**：`docs/memory-v2.md` §6「无时刻的旧 `records`…按新格式重来」。
 */
export declare function parseRecordLine(rawLine: string): SourceLine;
/**
 * 时刻 → **当天的日键**（本地日切，`YYYY-MM-DD`）。
 * 与 `adapters/ui-api.ts:buildPromptLogBlock` 里「对话开始于」的本地格式化同一口径（`Date` 的本地取值），
 * 不新造时区规则：记录按人所在的那一天切。
 */
export declare function recordDayKeyOf(epochSeconds: number): string;
/** 日键 → 当天的剧本文件名（`<YYYY-MM-DD>.md`；不合形状 ⇒ 抛）。 */
export declare function recordFileNameOf(dayKey: string): string;
/** 一次追加的读数（`appendRecordLines` 回交，进这一轮的读数）。 */
export interface RecordAppendReading {
    /** 落到哪个文件（相对 cwd）。 */
    readonly file: string;
    /** 这一轮真的写了几行。 */
    readonly lines: number;
    /** 这一轮写进去的字符数（含行尾换行）。 */
    readonly chars: number;
}
