/** 一行读数：规则＋出处（逐字资产行号）＋证据。 */
export interface ClassFact {
    readonly rule: string;
    readonly source: string;
    readonly evidence: string;
}
/** 界面**四类**之一（类别名＝资产照抄，**不是**新动作名）。 */
export interface SurfaceClass {
    readonly index: number;
    readonly name: string;
    readonly readOnly: true;
    readonly routeGroups: readonly string[];
    readonly available: readonly string[];
    readonly facts: readonly ClassFact[];
}
/** 界面四类（`/team/spec-ui.md` L54–57 表行名字，顺序照抄）。 */
export declare const SURFACE_CLASS_NAMES: readonly ["对话", "创造角色", "她自己的东西", "可选装的"];
/** 挂载契约五项（字段名＝`/功能模块.md` L114–120 照抄）。 */
export declare const MOUNT_CONTRACT_ITEMS: readonly string[];
/** 某类的路由组（**只读**；越界／非整数 ⇒ 抛）。 */
export declare function routeGroupsOf(index: number): string[];
/** 取第 i 类只读面（**返回深度冻结的副本**；越界或非整数 ⇒ 抛）。 */
export declare function poseSurfaceClass(index: number): SurfaceClass;
/** 请求种类词表（**只读**转发；机检用）。 */
export declare function requestKinds(): readonly string[];
