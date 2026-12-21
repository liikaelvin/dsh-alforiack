/**
 * adapters/init-preset.ts —— **初始化接线**（`w2`）：`/init` 路由族＝`presetOf(bits)`＋`applyGain` 产草稿；「确认」＝`confirmDraft` 一次原子提升
 * 依据：`team/AXIS-usage.md` §0（七屏 1–5）／`team/spec-preset-gen.md` §2（26 实值＋3 待定）、§3（偏移不越零）、§4（函数形状）。
 * 硬口径：① 正式值只经 `draft-store.confirmDraft` 落 `snapshot.json`（本件不自己写断面）；② 预览＝**26 实值＋3 待定名**，待定项**不出现在 values**、不以 0／0.5 冒充；
 * ③ 条数不手写（取 `draft-store` 常量，与 spec §2 同源，不符即抛）；④ **不新增写入口**（草稿写／丢、提升寄在既有 `POST /init/archive`／`/init/restart`／`/init/confirm`）；⑤ 轴数与轴名从 `app/data/preset-axis.json` 读（不写死 10、不写死 S1…S10）。⚠️ 本件**不重算**数值：值全来自 `core/init/preset-gen.ts`。
 */
import { type Pole, type PresetValue } from '../core/init/preset-gen.js';
import { type DraftDiscard, type DraftPromotion, type DraftWrite } from './draft-store.js';
/** 轴表（`app/data/preset-axis.json:axes[].id`；〔deps-fix〕取 `core/init/preset-gen.ts` 已装载的同一份数据，
 *  本件不再自己 `readFileSync` 一次 ⇒ 轴 id 与顺序逐字相同，且只有一处解析）。 */
export declare const AXIS_IDS: readonly string[];
export declare const PENDING_NOTE = "\u8FD9 3 \u9879**\u5F85\u88C1**\uFF1A\u53EA\u7ED9\u53C2\u6570\u540D\u3001**\u4E0D\u7ED9\u503C**\uFF08\u4E0D\u51FA\u73B0\u5728 values \u91CC\uFF0C\u4E0D\u4EE5 0\uFF0F0.5 \u5192\u5145\uFF1Bspec \u00A72 \u672B\uFF09";
export interface PresetPreview {
    readonly classId: string;
    readonly version: string;
    readonly values: Readonly<Record<string, PresetValue>>;
    readonly valueCount: number;
    readonly pending: readonly string[];
    readonly pendingCount: number;
    readonly pendingNote: string;
}
/** 极性串 `"LRLR…"` ⇒ `bits`；长度／字母不对 ⇒ 抛（**不猜默认极性**）。 */
export declare function bitsOf(text: string): Pole[];
/** 增益串 `"S1:1,S2:0.5"` ⇒ 映射；**未知轴名即抛**（`applyGain` 对未知轴静默取 0，本件不让它静默）。 */
export declare function gainsOf(text: string | undefined): Record<string, number>; /** 条数与互斥自检（fail loud）：26／3 与 spec §2 同源；待定项**不得**出现在 values 里。 */
/** 七屏 4 的预览：`presetOf(bits)`；给了增益再过 `applyGain`（越零由它抛）。**未知轴名即抛**（`applyGain` 对未知轴静默取 0，本件不让它静默）。 */
export declare function presetPreview(bits: readonly Pole[], gains?: Readonly<Record<string, number>>): PresetPreview;
/** 草稿文件与断面同目录（**团队构造**：草稿是同一屏可丢的中间态；调用方可显式覆盖）。 */
export declare function draftPathOf(snapshotPath: string): string;
/** 两个路径的落点：断面默认＝既有 `SNAPSHOT_FILE`；草稿默认＝同目录 `draft.json`。 */
export declare function presetPaths(config: {
    readonly draftPath?: string;
    readonly snapshotPath?: string;
}): {
    readonly draftPath: string;
    readonly snapshotPath: string;
};
/** 七屏 1–4 落草稿（**可无限覆盖**）：寄在既有 `POST /init/archive` 里，**不新增写入口**。 */
export declare function writePresetDraft(draftPath: string, bits: readonly Pole[], gains?: Readonly<Record<string, number>>): {
    readonly preview: PresetPreview;
    readonly write: DraftWrite;
};
/**
 * `POST /init/archive` 的**可选** `preset` 段（省略 ⇒ 与改前逐字相同）：产草稿并回预览。
 *
 * ## B 单返工：草稿里**另两样也随行**（verifier §2②／§5.2 选项 a）
 * 「确认」要一次写三样（死档案＋初始记忆＋26 值，`draft-store.ts` 硬口径⑦）⇒ 只写 `preset` 的草稿在
 * `POST /init/confirm` 必被拒（`草稿缺 archive`），于是"带预设草稿 → 确认 → 断面有 `classId` → 十轴可读"这条链断了。
 * 本函数因此**原样携带**调用方给的两段（`archive`＝6 项死档案表单；`prose`＝自由散文）：
 * **只搬不造、不做语义校验**（校验留给「确认」，与 `writeDraft` 的既有纪律一致）；没给的段**保留草稿里原有那份**
 * （不因这次没带就抹掉）。省略两段 ⇒ 草稿形状与改前逐字相同。
 */
export declare function writePresetDraftFromBody(draftPath: string, raw: unknown, carry?: {
    readonly archive?: unknown;
    readonly prose?: unknown;
}): {
    readonly written: boolean;
    readonly preview: PresetPreview | null;
    readonly chars: number;
    readonly carried: readonly string[];
    readonly reason: string | null;
};
/** 七屏 5 的**确认**：草稿在 ⇒ `confirmDraft` 一次原子提升；草稿不在 ⇒ 如实 `promoted:false`（**不为老数据发明 classId**）。 */
export declare function promoteAtConfirm(draftPath: string, snapshotPath: string): {
    readonly promoted: boolean;
    readonly promotion: DraftPromotion | null;
    readonly reason: string | null;
};
/** 七屏「重来」（既有 `POST /init/restart`）：草稿可丢，缺文件不算错。 */
export declare function discardPresetDraft(draftPath: string): DraftDiscard;
/**
 * **B 单**：`GET /init/radar` 要的"当前草稿的真实值"——草稿里的 `preset.values` 逐项搬出（**只读**）。
 * - 没有草稿 ⇒ `present:false` ＋ 可读原因（**位置未定＝`null`，不是 0**）；
 * - 有草稿但没有 `preset.values`（老草稿／手写草稿）⇒ `present:true` 但 `values:{}`，原因写明；
 * - 坏草稿 ⇒ **抛**（不静默当空：那样会把"读不出"画成"未定"）。
 */
