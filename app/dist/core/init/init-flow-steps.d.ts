/**
 * core/init/init-flow-steps.ts —— §四「用户创建是**分步骤的**」＝一条**流程**：七步的名与输入类型
 *
 * 出处（原样句）：`初始化清单.md` L161「**所以初始化不是一个界面,是一条流程,而每一步的输入类型不同:**」／
 * L165「| **一 · 她是谁** | **自由描述** | 名字、身份、来历、口癖 |」…L171「| **七 · 看结果并确认** | **选项** | 雷达图 —— **同意 / 重来** |」。
 * 状态：对账格 `design-code-pending-master.md` L88 标 **P**（`L163~L171︱P｜§四 七步｜/`）；波4 切片
 * `design-code-init-list.md` L33 记另一半无落点（代码四步：第 1／2／6 步并入"写档案"、第 3 步并入 `world` 两维、
 * **第 4／5 步无对应界面**）⇒ 本件只落「步名＋输入类型」，**七步→四步怎么并不由本件裁**。
 * L173／L174「第七步是唯一的关卡／一旦点"确认"就冻结,不可逆」已有落点（`adapters/ui-api.ts:266` 等），**只登记、不重复实现**。
 * 口径：只落形状，**不发明第 8 步、不给界面字段**。**不是写入口**：无 I/O、不落盘。
 */
/** L161 逐字：初始化＝一条流程（不是单页界面）。 */
export declare const INIT_FLOW_IS_A_PROCESS = "\u521D\u59CB\u5316\u4E0D\u662F\u4E00\u4E2A\u754C\u9762,\u662F\u4E00\u6761\u6D41\u7A0B,\u800C\u6BCF\u4E00\u6B65\u7684\u8F93\u5165\u7C7B\u578B\u4E0D\u540C";
/** L165–L171 第 2 列出现的唯三输入类型。 */
export declare const INIT_FLOW_INPUT_KINDS: readonly ["自由描述", "选项", "选项 + 种子"];
export type InitFlowInputKind = (typeof INIT_FLOW_INPUT_KINDS)[number];
export interface InitFlowStep {
    readonly name: string;
    readonly kind: InitFlowInputKind;
}
/** 七步（L165–L171 逐行逐字，顺序即资产表序）。 */
export declare const INIT_FLOW_STEPS: readonly InitFlowStep[];
/** L173／L174 逐字（唯一关卡、确认即冻结）。 */
export declare const SEVENTH_STEP_IS_ONLY_GATE = "\u7B2C\u4E03\u6B65\u662F\u552F\u4E00\u7684\u5173\u5361";
export declare const SEVENTH_STEP_FREEZES_ON_CONFIRM = "\u4E00\u65E6\u70B9\"\u786E\u8BA4\"\u5C31\u51BB\u7ED3,\u4E0D\u53EF\u9006";
/**
 * 校验一条流程的步集。**各自真抛**：非数组／步数不是七／某步名与资产不符／
 * 某步输入类型不在三值内（L161）／某步输入类型与资产表不符（L165–L171）。
 */
export declare function assertInitFlowSteps(steps: readonly InitFlowStep[]): readonly InitFlowStep[];
