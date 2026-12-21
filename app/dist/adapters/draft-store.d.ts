declare module 'node:fs' {
    function renameSync(from: string, to: string): void;
}
export declare const DRAFT_SCHEMA = "draft/1";
export declare const DRAFT_PRESET_VERSION = "preset-gen/v8";
/** 条数**不写死**（D1 A-1 订正）：由生成器从数据件算得（`core/init/preset-gen.ts` 的同一对常量，RULES §0.1 单一事实源）。
 *  旧字面量 `26`／`3` 在 `app/data/preset-axis.json` 的 `pending` 由 3 项删为 2 项后陈旧 ⇒ 本件与 `init-preset`／
 *  `preset-feed`／`snapshot-entry` 三处闸门会一律拒掉**新生成的真值**（只有陈旧断面才碰巧过）。 */
export declare const PRESET_VALUE_COUNT: number;
export declare const PRESET_PENDING_COUNT: number;
export interface DraftPreset {
    readonly version: string;
    readonly values: Readonly<Record<string, number | string>>;
    readonly pending: readonly string[];
}
/** 草稿：确认时只校验 `classId`／`preset`；其余键（世界两维等）本件只搬不动。 */
export type Draft = Readonly<Record<string, unknown>> & {
    readonly schema?: string;
    readonly classId?: string;
    readonly preset?: DraftPreset;
};
export interface DraftWrite {
    readonly path: string;
    readonly chars: number;
}
export interface DraftDiscard {
    readonly path: string;
    readonly discarded: boolean;
}
export interface DraftPromotion {
    readonly path: string;
    readonly draftPath: string;
    readonly classId: string;
    readonly version: string;
    readonly values: number;
    readonly pending: readonly string[];
    readonly chars: number;
    /** `B2`：**草稿预览读数**（`initialEmotion` 的维数／待定名），**不进断面**；断面 `character.emotion` 由初始化链写一次。 */
    readonly emotionDims: number;
    readonly emotionPending: readonly string[];
    /** `T4`：另两样的落点与读数（死档案＝不变量；记忆＝按事件来的条目）。 */
    readonly archive: DraftArchiveWrite;
    readonly memories: DraftMemoryWrite;
    /** 〔H72〕预设产物**只读读数**：草稿带了 `worldPresetProducts` 且过守卫 ⇒ 三件／区域两件的条数；
     *  **没带 ⇒ `null`**（产品默认路径逐字不变，不补默认值、不兜底）。只加字段，不改既有键。 */
    readonly presetProducts: DraftPresetProducts | null;
    /** 〔R113〕入库前两条判据的回执读数（`dimensions[]` 声明了几条、判据跑了几道；没声明 ⇒ 明写「无对象可查」）。 */
    readonly dimensions: DimensionAdmissionReadout;
}
/** 预设产物的回执读数（**不落盘**：断面／状态无三件槽，h71 §5-③ 未裁）。 */
export interface DraftPresetProducts {
    readonly products: number;
    readonly regionParts: number;
}
/**
 * 〔R113〕**入库前两条判据的回执读数**（不落盘；随 `DraftPromotion` 进 `POST /init/confirm` 的 `preset`）。
 * `declared:0` ＝本次建档**没声明候选维度**（草稿无 `dimensions[]`）⇒ 判据一／二**无对象可查**——
 * 回执写这一句，**不写成「已通过」**（产品七屏现在没有「加维度」这一屏，这是事实，不是放行）。
 */
export interface DimensionAdmissionReadout {
    readonly declared: number;
    readonly ids: readonly string[];
    /** 每条候选维度跑了几道判据（`declared:N` ⇒ `criteria:2N`；`declared:0` ⇒ 0）。 */
    readonly criteria: number;
    readonly note: string;
}
/** 没声明候选维度时的**唯一说法**（回执与报告共用这一句）。 */
export declare const DIMENSIONS_NOT_DECLARED = "\u672C\u6B21\u5EFA\u6863\u672A\u58F0\u660E\u5019\u9009\u7EF4\u5EA6\uFF08\u8349\u7A3F\u65E0 `dimensions[]`\uFF09\u21D2 \u5224\u636E\u4E00\uFF0F\u4E8C\u65E0\u5BF9\u8C61\u53EF\u67E5\uFF08\u4E0D\u662F\u300C\u5DF2\u901A\u8FC7\u300D\uFF09";
export interface DraftArchiveWrite {
    readonly path: string;
    readonly fields: number;
    readonly personaChars: number;
}
export interface DraftMemoryWrite {
    readonly path: string;
    readonly events: number;
    readonly leftovers: readonly string[];
    readonly added: number;
    readonly merged: number;
}
/** `T4`：死档案与初始记忆的落点＝**与断面同目录的兄弟文件**（**团队构造**；调用方可显式覆盖，不猜目录）。
 *  〔deps-fix〕名字常量与 `siblingPath` 是纯字符串／纯函数，搬到 `core/persist/paths.ts`（唯一事实源），
 *  本件转发既有导出名（`cli/main.ts`／`adapters/{address-frame-wire,init-state}.ts` 的 import 路径不变）。 */
import { DEAD_ARCHIVE_NAME, MEMORY_LIBRARY_NAME, siblingPath } from '../core/persist/paths.js';
export { DEAD_ARCHIVE_NAME, MEMORY_LIBRARY_NAME, siblingPath };
export interface ConfirmPaths {
    readonly archivePath?: string;
    readonly memoryPath?: string;
}
/** 读草稿（只读）：缺文件 ⇒ `null`（七屏的「0 什么都没有」不是错误）。 */
export declare function readDraft(path: string): Draft | null;
/**
 * 写草稿：**可无限覆盖**（「点确认之前无限次数反悔」）；本层不做语义校验，校验留给「确认」。
 *
 * 落盘走唯一写入口：写者 `user`（建档期用户直写窗口内），schema 固定为 `draft/v1`。
 * `at` 由调用方给（建档这一刻）；没给取本适配层此刻。
 */
export declare function writeDraft(path: string, draft: Draft, at?: number): DraftWrite;
/** 丢草稿（「重来后旧的不留」）：缺文件也算已丢（`discarded:false`），不抛。 */
export declare function discardDraft(path: string): DraftDiscard;
/**
 * **确认＝一次原子提升**：草稿 → 断面（`.tmp` 写 → `rename` 换名 → 回读逐字校验），内容＝`classId`＋`preset.version`＋
 * `preset.pending[3]`（`B2` 起**不再落** 26 值与派生块；值由视图按 `classId` 现算）。
 * 失败即抛（无 `classId`／`pending` 非数组／既有断面 schema 不对），**不写半截**。
 */
export declare function confirmDraft(draftPath: string, snapshotPath: string, paths?: ConfirmPaths, atSeconds?: number): DraftPromotion;
