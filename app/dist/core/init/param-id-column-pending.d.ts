/**
 * core/init/param-id-column-pending.ts —— §5.5.4 第 2 列「机器用的标识符」：**现在不许拼第二口径**
 *
 * 出处（`初始化清单.md` 原样句）：L372「**集合本身现在是唯一的**:六组 · 29 行 · 每行都有**中文名 + 组 + `参数清单` 编号**,**来源可追**。」／
 * L373「**而"机器用的标识符"这一列,库里分散在三处且互不一致**(`变量关系表` §三 · `参数清单` · `人格原型库` §5.4)。」／
 * L374「**我把它拼出来 = 造第二个口径** —— 那正是本单要防的。」／
 * L375「**⇒ 所以需要一次收口**:**由 Lead 裁一个规则**(例如"标识符 = `参数清单` 的项名,原样")**,或指定由谁给出这一列**。」／
 * L378「**★ 而实现人可以现在就用的**:① **定界符与解析规则**(5.5.1)· ② **29 这个数**· ③ **六组分组**· ④ **每组的 `参数清单` 编号**。」／
 * L379「**`parameter` 的取值域可先按"第 1 列序号 / 第 3 列中文名"建,第 2 列待填。**」
 * 状态：IL 行只列 L299／L303／L338·L346，L372–L379 **无独立行** ⇒ 如实标为**补格**；`param-id-registry-state.ts`
 * 承接 L299–L307 的计数与状态，本件只接**第 2 列的待填与收口归属**。`29`／`六组` 只作字面登记，**不做数值断言**。
 * **不是写入口**：无 I/O、不落盘、无 import。
 */
/** L372 逐字：集合本身的唯一形态（只作文字登记）。 */
export declare const COLLECTION_SHAPE = "\u516D\u7EC4 \u00B7 29 \u884C";
/** L373 逐字：标识符那一列在库里分散的三处（互不一致）。 */
export declare const ID_COLUMN_SOURCES = "`\u53D8\u91CF\u5173\u7CFB\u8868` \u00A7\u4E09 \u00B7 `\u53C2\u6570\u6E05\u5355` \u00B7 `\u4EBA\u683C\u539F\u578B\u5E93` \u00A75.4";
/** L374 逐字：自己拼出这一列＝造第二个口径；那是本单要防的。 */
export declare const SECOND_REGISTRY = "\u9020\u7B2C\u4E8C\u4E2A\u53E3\u5F84";
export declare const SECOND_REGISTRY_IS_DEFECT = "\u90A3\u6B63\u662F\u672C\u5355\u8981\u9632\u7684";
/** L375 逐字：收口只能由 Lead 裁（或由 Lead 指定给出者）。 */
export declare const ID_COLUMN_OWNER = "Lead";
export declare const ID_COLUMN_CLOSURE = "\u9700\u8981\u4E00\u6B21\u6536\u53E3";
/** L378 逐字：现在就能用的四项（**第 2 列不在其中**）。 */
export declare const USABLE_NOW: readonly ["定界符与解析规则", "29 这个数", "六组分组", "每组的 `参数清单` 编号"];
/** L379 逐字：取值域先按这两列建；第 2 列待填。 */
export declare const PARAM_DOMAIN_SOURCE = "\u7B2C 1 \u5217\u5E8F\u53F7 / \u7B2C 3 \u5217\u4E2D\u6587\u540D";
export declare const ID_COLUMN_PENDING = "\u7B2C 2 \u5217\u5F85\u586B";
/** L379 的字面：取值域允许的两列（序号／中文名）。 */
export declare const PARAM_DOMAIN_COLUMNS: readonly [1, 3];
/** 断言：不许把三处拼成第二个口径（L374）。拼了 ⇒ **真抛**。 */
export declare function assertNoSecondIdRegistry(mergedBySelf: boolean): typeof SECOND_REGISTRY_IS_DEFECT;
/** 断言：收口规则只认 Lead 给的那一条（L375）。别的人给的规则 ⇒ **真抛**。 */
export declare function assertIdColumnOwner(owner: string): typeof ID_COLUMN_OWNER;
/**
 * 断言：`parameter` 取值域只用第 1 列序号／第 3 列中文名（L379）。
 * 用第 2 列 ⇒ **真抛**（它还没有定义）；其他列 ⇒ **真抛**。
 */
export declare function assertParamDomainColumn(column: number): number;
