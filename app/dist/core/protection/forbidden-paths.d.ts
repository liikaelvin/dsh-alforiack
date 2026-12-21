/**
 * core/protection/forbidden-paths.ts —— **被禁路径清单的持有位**（「未见211·安全/边界（第二组）」第①条）
 *
 * 缺口（改前无可判面）：`spec-stage8.md` §2.2 末段要求「**代码内需有一处集中列出被禁路径**」；
 * `cli/stage8.ts` L284–L285 记「**清单未载** ⇒ 该条本轮不做(Lead 口径:不得自造清单)」；同件 §6 L83 登记缺口 **G-025**，
 * §9 L118 扩展为「**7 条机制各自的禁路径/禁入口**」。改前这只是 CLI 里一段 prose，**没有「不得自造」的机检对象**。
 * 本件**只落形状、不填内容**：按 §9 L114 的机制全集（7 条，逐字）开 7 槽，每槽禁路径表**恒空**、状态记 `未载`。
 * ⚠️ **不填一条路径** —— 填了即**自造安全边界**（Lead 口径）。
 */
/** 缺口登记号（`spec-stage8.md` §6 L83 逐字） */
export declare const FORBIDDEN_PATH_GAP_ID = "G-025";
/** 清单状态（**未载** ＝ 文档未载；**不得由本件推定**） */
export declare const FORBIDDEN_PATH_LIST_STATE = "\u672A\u8F7D";
/** **未载时的处置**（逐字记 Lead 口径；`cli/stage8.ts` L285） */
export declare const FORBIDDEN_PATH_POLICY = "\u672A\u8F7D \u21D2 \u4E0D\u5F97\u81EA\u9020\u6E05\u5355(\u81EA\u9020\u6E05\u5355\uFF1D\u81EA\u9020\u5B89\u5168\u8FB9\u754C);\u300C\u76F4\u8C03\u88AB\u7981\u8DEF\u5F84\u300D\u8FD9\u4E00\u7ED5\u8FC7\u5F62\u6001\u56E0\u6B64\u8BB0**\u4E0D\u53EF\u673A\u68B0\u5316**,\u4E0D\u8BB0\u300C\u5DF2\u8986\u76D6\u300D";
/** **机制全集（7 条）**：逐字取自 `spec-stage8.md` §9 L114（所有者 2026-10-12 纠正）。
 *  ⚠️ 名字照抄资产、不改词；它只用于**开槽**，不代表任一槽的禁路径已载。 */
export declare const MECHANISM_SLOTS: readonly ["safe_rules 条文求值", "各模块内部边界检查", "次元壁拦截", "熔断甲", "熔断乙", "上帝阻止", "排他闸门"];
export type MechanismSlot = (typeof MECHANISM_SLOTS)[number];
/** 一个槽：机制名（载）＋ 禁路径**表**（恒空）＋ 状态（`未载`）。 */
export interface ForbiddenPathSlot {
    readonly mechanism: MechanismSlot;
    readonly forbiddenPaths: readonly string[];
    readonly state: string;
}
/** **持有位**：7 槽，每槽禁路径表**恒为空**（清单未载 ⇒ 不填）。 */
export declare const FORBIDDEN_PATH_REGISTRY: readonly ForbiddenPathSlot[];
/** **判定三态**（**没有"放行"这一态** ⇒ 未载时不可能被读成通过）。 */
export interface ForbiddenPathDecision {
    readonly verdict: '被禁' | '未被禁' | '不可判';
    readonly code: string;
    readonly reason: string;
}
/** **判定**：槽在册 ⇒ 命中 `被禁`／未命中 `未被禁`；槽**未载** ⇒ 恒 `不可判`（未载时**不返回 `未被禁`** —— 那是「推定放行」）。 */
export declare function judgeForbiddenPath(mechanism: MechanismSlot, path: string): ForbiddenPathDecision;
