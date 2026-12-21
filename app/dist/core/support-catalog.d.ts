/** 四类动作（`team/spec-main-boundary.md:15-20` 的口径，顺序即该表顺序）。 */
export type SupportClass = 'dispatch' | 'persist' | 'lifecycle' | 'validate';
/** 编号沿用 h47（S01…S17／P01…P17／L01…L07／V01…V13），不重编号。 */
export type SupportId = `S${number}` | `P${number}` | `L${number}` | `V${number}`;
/** 位点：`file`＋原样句；`line` 是读数、非判据。 */
export interface SupportAnchor {
    readonly file: string;
    readonly text: string;
    readonly line: number;
}
/** 一条动作。字段与 h47 §1 的列一一对应（「信号/触发 → 调用哪些模块 → 顺序与等待 → 产出落到哪 → 谁消费 → 生命周期 → 校验 → 代码位点」）。 */
export interface SupportEntry {
    readonly id: SupportId;
    readonly class: SupportClass;
    readonly trigger: string;
    readonly calls: readonly string[];
    /** 与 `team/spec-support-graph.md:7` 同一取值：同步／`await`／排队／并行；不自造第五值。 */
    readonly order: 'sync' | 'await' | 'queue' | 'parallel';
    /** `cache:<owner>` / `io:<kind>:<path>` / null（`<kind>` ∈ {@link SupportIoKind}）。 */
    readonly landsAt: string | null;
    readonly consumedBy: readonly string[];
    readonly lifetime: string;
    readonly check: string;
    readonly anchor: SupportAnchor;
    /** 指向 `h47-support-draft.md` §2 的 A／B／C 编号（可选；不新增条目的理由）。 */
    readonly gaps?: readonly string[];
    /** **扩展点白名单**（可选）：只有处理者由 `core/support-dispatch.ts` 按 binding 登记的条目才加；54 条历史动作一律不加。 */
    readonly extensible?: true;
}
export declare const SUPPORT_ACTIONS: readonly SupportEntry[];
export declare const SUPPORT_CLASSES: readonly SupportClass[];
/** 条目计数（四类＋总数；由表本身现算，不手写第二份）。 */
export declare const SUPPORT_ENTRY_COUNT: {
    readonly dispatch: number;
    readonly persist: number;
    readonly lifecycle: number;
    readonly validate: number;
    readonly total: number;
};
/** 取某一类的条目（纯函数，不抛；未知类给空表）。 */
export declare function supportEntriesOf(c: SupportClass): readonly SupportEntry[];
/** 按编号取一条；**查无 ⇒ 抛并点名**（不返回 undefined，不猜）。 */
export declare function supportEntryById(id: string): SupportEntry;
/** 触发器信号清单（7 条；对应 `SUPPORT_ACTIONS` 的 S05／V10 那一族动作的取值域）。 */
export declare const SUPPORT_TRIGGER_SIGNAL_IDS: readonly ["app.open", "app.close", "user.said", "agent.said", "plugin.said", "world.said", "intent"];
/** `triggers` 的必填键清单（7 键；**顺序即报告顺序**）。 */
export declare const SUPPORT_TRIGGER_WIRING_KEYS: readonly ["lifecycle", "hibernate", "dialogue", "selfAct", "diary", "extra", "jobRunners"];
