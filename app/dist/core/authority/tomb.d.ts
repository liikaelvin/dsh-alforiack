/**
 * core/authority/tomb.ts —— **墓碑只读面（扫墓）＋「告别」接口占位**（`impl-tomb`）
 *
 * ## 逐字依据
 * - `墓碑.md` L18「| **谁读它** | **只有扫墓的人(用户)** —— **没有任何模块读它** |」
 * - `墓碑.md` L19「| **能不能改** | **不能** —— 「**改变不就是奸尸?**」 |」
 * - `墓碑.md` L27「**唯一读它的是人**(扫墓)。**系统自己一眼都不看。**」
 * - `刺激与接口.md` L437「**哪来的管理员层?管理员一旦启用就只能干一件事:扫墓。**」
 * - `刺激与接口.md` L474「现在剩下的只有**管理员动作** —— 而它与角色内的话**不在同一侧**。」
 *
 * ## 只读面＝**只有两件**：日记备份 ｜ 那具身体
 * 对话／互动／复活**不在面上** ⇒ `sweepRead` 对任何其它名字 **fail-closed 拒绝**（不给默认值、不默默放行）。
 * ⚠️ **不判**「碑里还有什么别的」：`harness/src/types/wiring.ts` 另立三件遗物＋断面四件，两处口径**未并轨**
 * ⇒ 本件只落本单给定的两槽（**不新增、不删减**）。
 * 🔴 **无写路径**：出参一律冻结（L19「不能改」）；**不含**任何 `WRITE_ACTIONS` 条目 ⇒ 写入口仍恰 5 条。
 *
 * ## 「留一句告别」＝**只出接口占位**
 * `farewellPlaceholder()` 恒返回接线状态；**不改世界、不落盘**；归档位置＝**既有的「管理员动作」入口**
 * （L474；L437），**不新开路径**。⚠️ 字数／时限／可否撤回／是否可读＝**未载** ⇒ 缺依据，不自定、不实现。
 * <!-- 锚注（2026-10-16 追加，旧句保留）：**「不实现」改为「只判形状、不落盘」**——`leaveFarewell()` 按
 *      `team/spec-trap-margin.md` L24／L25 的**团队区间**（≤1 条、≤200 字）判入参，**不写盘、不进 `WRITE_ACTIONS`**；
 *      占位 `farewellPlaceholder()` **原样保留**（`check-tomb.mjs` T5 钉住其键集）⇒ 是**补**、不是替换。
 *      字数下限 60／时限／可否撤回**仍属 P1–P5 待拍板**（同件 L51–L57），本件不自定。 -->
 */
import type { Tombstone } from '../../types/security.js';
import { type AscensionAttempt, type Decision } from './ascension-flow.js';
/** 扫墓的唯一动作名（`ascension-flow.ts` 权限面只认这条）。 */
export declare const SWEEP_ACTION = "\u626B\u5893";
/** 「告别」占位状态（**逐字**）。 */
export declare const FAREWELL_WIRING_STATE = "\u5F85\u63A5\u7EBF\uFF08\u5E76\u5165\u7BA1\u7406\u5458\u52A8\u4F5C\u5165\u53E3\uFF09";
/** 只读槽（**只有两件**；其余名字一律拒）。 */
export declare const SWEEP_READ_SLOTS: readonly ["diaryBackup", "body"];
export type SweepReadSlot = (typeof SWEEP_READ_SLOTS)[number];
/** 只读面（**冻结**；`墓碑.md` L19「不能改」）。 */
export interface SweepView {
    readonly tombstone: Tombstone;
    /** 日记备份（扫墓第一项；`刺激与接口.md` L500「查阅日记备份 … 改成"扫墓里的一项"」）。 */
    readonly diaryBackup: unknown;
    /** 那具身体（死亡前角色断面；`刺激与接口.md` L515）。 */
    readonly body: unknown;
}
/** 「留一句告别」占位（**只出接口，不改世界**）。 */
export interface FarewellPlaceholder {
    readonly kind: 'farewell-placeholder';
    readonly wiringState: typeof FAREWELL_WIRING_STATE;
    readonly targetEntry: '管理员动作';
    readonly implemented: false;
    readonly reason: string;
}
/**
 * 取名（**读路径闸门**）：先过既有 `checkAscendedAction(…, '扫墓')`，再看名字是否在面上。
 * 名字不在 `SWEEP_READ_SLOTS` ⇒ 拒（拒码 `sweep-slot-not-on-face`；负控制 N1 靶点）。
 */
export declare function sweepRead(attempt: AscensionAttempt, name: string): {
    readonly decision: Decision;
    readonly view?: SweepView;
};
/** 拒绝面（**机检用**）：对话／互动／复活等一律不在墓碑面上。 */
export declare function isOffFaceAction(name: string): boolean;
/**
 * ## 告别（**一条、一句；只判形状，不落盘**）—— 补，**不替换**上面的占位
 * 依据 `team/spec-trap-margin.md` L24「**一次、一句；不新增写入口** —— **并入既有的「管理员动作」入口**」
 * ＋ L25「字数 **≤200 字**（区间 **60–200**）；**发布次数 ≤1**；**发布后不可编辑、不可删除**」。
 * ⚠️ **该区间是团队构造·文档未载**（同件 L25 末列；P1／P2 **待所有者拍板**，L53／L54）⇒
 *    本件只做**上限钳位**：不收下限 60（那是建议区间的下沿，不是已载判据），**不自定第二个数**。
 * ⚠️ **不是写入口**：不落盘、不进 `WRITE_ACTIONS`（仍恰 5）；产物挂在本次 attempt 上，**冻结**。
 */
export declare const FAREWELL_MAX_CHARS = 200;
export declare const FAREWELL_MAX_COUNT = 1;
export declare const FAREWELL_ENTRY = "\u7BA1\u7406\u5458\u52A8\u4F5C";
/** 告别条目（**不可改、不可删、不进她的对话**；键集固定）。 */
export interface FarewellRecord {
    readonly kind: 'farewell-record';
    readonly text: string;
    /** 字数＝**码点**数（`[...text].length`；不按字节、不按 UTF-16 码元）。 */
    readonly chars: number;
    readonly entry: typeof FAREWELL_ENTRY;
    /** `刺激与接口.md` L273「**管理员动作不进入角色对话**」⇒ 恒 `false`。 */
    readonly enteredDialog: false;
    readonly editable: false;
    readonly deletable: false;
}
export interface FarewellOutcome {
    readonly decision: Decision;
    readonly attempt: AscensionAttempt;
    readonly record?: FarewellRecord;
}
/** 留一句告别：需**已飞升**、**≤1 条**、**非空**、**≤200 字**；只多一个键，不改她的任何状态。 */
export declare function leaveFarewell(attempt: AscensionAttempt, text: string): FarewellOutcome;
/** 「留一句告别」——**接口占位**：调用即得接线状态，**不写、不改世界**。 */
export declare function farewellPlaceholder(): FarewellPlaceholder;
