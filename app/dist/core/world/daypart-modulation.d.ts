/**
 * core/world/daypart-modulation.ts —— **昼夜八段的调制表（只落记号，不落幅度）**
 * （`世界系统.md` §2.4 乙：L187／L189／L191／L193–L199）
 *
 * ⚠️ 资产**未载任何幅度**（`./daypart.ts` 文件头已登记「调制度量属另一档、承接形状未定」）
 * ⇒ 本件只落记号（`↓↓`／`↓`／`↑`／`——`），幅度与调制函数**一律不落**；
 * 记号位一旦出现数字 ⇒ 真抛（防把未载幅度写成既成事实）。零 import（自足）、零数值。
 */
/** L189 逐字。 */
export declare const DAYPART_MODULATION_LANDING = "**\u843D\u70B9\u662F\u300C\u660E\u6697\u8282\u5F8B\u300D\u2014\u2014\u5B83\u8C03\u7684\u662F\u6E05\u9192\u7A0B\u5EA6\u548C\u8BDD\u7684\u957F\u77ED\u3002**";
/** L191 表头逐字（三列记号列）。 */
export declare const DAYPART_MODULATION_COLUMNS: readonly ["唤醒基线", "句长", "自我暴露"];
/** 记号词表（**只由 L193–L199 出现过的记号归纳**；`——`＝该列无调制）。 */
export declare const MODULATION_MARKS: readonly ["↓↓", "↓", "↑", "——"];
/** 一个记号。 */
export type ModulationMark = (typeof MODULATION_MARKS)[number];
/** 资产一行（`上午 / 中午` 是资产原样的合并行，本件不拆）。 */
export interface DaypartModulationRow {
    readonly slot: string;
    readonly span: string;
    readonly wakeBaseline: ModulationMark;
    readonly sentenceLength: ModulationMark;
    readonly selfDisclosure: ModulationMark;
}
/** L193–L199 七行，逐字同序（不换序、不合并、不新增行）。 */
export declare const DAYPART_MODULATION_ROWS: readonly DaypartModulationRow[];
/** 表体行数（＝L193–L199 行数；不变量，守卫用）。 */
export declare const DAYPART_MODULATION_ROW_COUNT = 7;
/**
 * **表守卫**（L191＋L193–L199）：行数、时段列逐字同序、三个记号位都在词表内；
 * 记号位出现**数字** ⇒ 抛（资产只给记号、未给幅度）。
 */
export declare function assertDaypartModulation(rows: readonly DaypartModulationRow[]): void;
