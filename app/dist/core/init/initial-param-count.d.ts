/**
 * core/init/initial-param-count.ts —— §5.5.2「那 29 项是什么（32 − 3 框架常数）」：数的来源与六组计数
 *
 * 出处（原样句）：`初始化清单.md` L297「## 5.5.2 那 29 项是什么(`32 − 3 框架常数`)」／L299「「**初始化产出** = **32 − 3 框架**」·「`INITIAL_PARAM_COUNT` = **29**」」／
 * L301「**被排除的是「动力学」那一组**:`r` / `β_emo` / `β_aff`」／L303「**分组计数**(六组 = 29):感情基础值 **6** + 称呼阈值 **3** + 情绪静息值 **10** + 依恋机制 **4** + 调制 **5** + 漂移分维 **1** = **29** ✓」。
 * 状态：对账格 `design-code-pending-master.md` L89 标 **P**（`L303︱P｜§5.5.2 六组分组计数 6+3+10+4+5+1＝29｜/`）；波4 切片
 * `design-code-init-list.md` L40 记另一半无落点——组名**文档「漂移分维」vs 代码「动力学」**（`parameters.json` #20 `group`／
 * `ui-api.ts:337` `groupOf` 兜底）⇒ 本件只落**资产侧组名与计数**，**不裁**哪套对、**不改** `data/parameters.json`（写域外）。
 * 另：代码 `core/compile/scope.ts:40` 的同名常量 `INITIAL_PARAM_COUNT` 现为 **31**（同名单不同义），本件**不并、不校**。
 * 口径：数字**逐字取自上述资产行**（L299 的 32／3／29、L303 的六组计数），不新增、不派生。**不是写入口**：无 I/O、不落盘。
 */
/** L299 逐字：初始化产出 = 32 − 3 框架；资产侧 29（不带代码 `scope.ts` 的 31 口径）。 */
export declare const ARCHIVE_PRODUCT_COUNT = 32;
export declare const FRAMEWORK_CONSTANT_COUNT = 3;
export declare const ASSET_INITIAL_PARAM_COUNT = 29;
/** L301 逐字：被排除的三个框架常数。 */
export declare const FRAMEWORK_CONSTANTS: readonly ["r", "β_emo", "β_aff"];
export interface InitialParamGroup {
    readonly name: string;
    readonly count: number;
}
/** 六组（L303 逐字，顺序即资产行序）。 */
export declare const INITIAL_PARAM_GROUPS: readonly InitialParamGroup[];
/** 校验被排除的框架常数。**各自真抛**：非数组／不是三个／逐个与 L301 三名不符。 */
export declare function assertFrameworkConstants(ids: readonly string[]): readonly string[];
/**
 * 校验六组分组计数。**各自真抛**：非数组／不是六组／组名与 L303 不符／某组条数与 L303 不符。
 * 「六组之和＝29」不另设守卫：逐组条数与资产逐一相等即蕴含该和（`ASSET_INITIAL_PARAM_COUNT` 由机检件复算）。
 */
export declare function assertInitialParamGroups(groups: readonly InitialParamGroup[]): readonly InitialParamGroup[];
