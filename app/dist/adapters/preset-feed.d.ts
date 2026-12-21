import { type FeedParams } from './snapshot-params.js';
/** 断面里承载预设的两个顶层键（`adapters/draft-store.ts:promoted` 写入的那两个）。 */
export declare const CLASS_ID_FIELD = "classId";
export declare const PRESET_FIELD = "preset";
/** 缺 `classId` 的统一口径：**报错＋提示重新初始化**，不默认某一类。 */
export declare const classIdMissing: (file: string, why: string) => string;
/**
 * `w4`：缺 `classId` 的**错误细分码**——错误对象带 `code`，服务边界（`local-service.ts` 的 `refusalCodeOf`）
 * 就会把它原样写进既有信封 `{code, reason}`（否则只能回退 `handler-failed`，下游分不出「要重新初始化」）。
 */
export declare const PRESET_CLASSID_MISSING_CODE = "preset-classId-missing";
/** `w4`：把「缺 `classId`」做成**带码**的错误（文案不变，仍是「缺什么＋怎么补」）。 */
export declare const classIdError: (file: string, why: string) => Error;
/** `w4` 分岔（`team/AXIS-usage.md` §1-4）：断面有没有 `classId` ⇒ `ready`／`needs-init`，**不抛**。 */
export type PresetGate = {
    readonly ready: true;
    readonly preset: SnapshotPreset;
} | {
    readonly ready: false;
    readonly code: string;
    readonly reason: string;
    readonly action: string;
};
/** 入口分岔：有 `classId` ⇒ 直接进对话；没有 ⇒ 交给调用方走初始化（**不默认某类**，本函数不抛）。 */
export declare function presetGate(file: string): PresetGate;
/** 断面里那一段预设（spec §4 的四件）。 */
export interface SnapshotPreset {
    readonly classId: string;
    readonly version: string;
    readonly values: Readonly<Record<string, number | string>>;
    readonly pending: readonly string[];
}
/** 情绪段递参结果：`FeedParams` 同形 ＋ 断面读到的预设身份（供入口打印／回执）。 */
export interface PresetFeed extends FeedParams {
    readonly classId: string;
    readonly version: string;
    readonly pending: readonly string[];
}
/** 断面文件（原始 JSON）→ `{classId, preset}`：缺 `classId` ⇒ 抛；版本／条数不符 ⇒ 抛（不半信半疑地用）。 */
export declare function readSnapshotPreset(file: string): SnapshotPreset;
export declare function presetParams(preset: SnapshotPreset, current: Readonly<Record<string, number>>, paths?: {
    readonly approved?: string;
}, personaAxes?: Readonly<Record<string, number>>): PresetFeed;
