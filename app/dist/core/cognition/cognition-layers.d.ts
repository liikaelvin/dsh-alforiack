/**
 * core/cognition/cognition-layers.ts —— **认知层四层结构**（H107·c4；旁挂维度，不接产品链）
 *
 * ## 出处（口径不在本件）
 * - `team/spec-cognition-todo.md:46-55`（所有者原话＋四层表，逐字）：
 *   1 **客观自我认同**（源自档案，不可改变）／2 **主观身份认同**（可一念改）／
 *   3 **主意识主动缓存**（模型调工具主动要记住的）／4 **心云提供的抽象层**（记忆侧供，认知侧读）。
 * - 同件 `:8-9`：**认知层不分类**——「条目之间的差别只有两样：**来源** 与 **读写权限**」。
 *   ⇒ 本件**不给条目加分类字段**：四层靠各自的落点＋来源／读写权限区分（`CognitionStatement` 等
 *   冻结形状一字未改，`spec-cognition.md` §6 的冻结名逐字保留）。
 * - 同件 `:57-60` 明写四项**待设计**（第 3／4 层边界、谁持久化、谁衰减；第 4 层供什么形状）
 *   ⇒ 本件**不做**衰减、不做持久化、不发明抽象形状，缺依据处一律「待裁」并写进报告。
 *
 * ## 四层各一个落点（本件的全部能力）
 * | # | 层 | 落点 | 读写 |
 * |---|---|---|---|
 * | 1 | 客观自我认同 | `readObjectiveIdentity`／`writeObjectiveIdentity`（**写 ⇒ 拒并点名**） | 只读 |
 * | 2 | 主观身份认同 | `writeSubjectiveIdentity`（可写；改写时**返旧版交接件**） | 可写／留旧版 |
 * | 3 | 主意识主动缓存 | `writeMainCache`／`readMainCache`（内存态；**未授权 ⇒ 拒并点名**） | 可写（须凭据） |
 * | 4 | 心云提供的抽象层 | `xinyun-abstract.ts:readXinyunAbstracts`（**只有读接口**） | 只读 |
 *
 * ## 纪律
 * - **不写记忆**：第 2 层改写只**返回**旧版原文（`SupersededIdentity`），本件拿不到任何记忆写入口
 *   （`spec-cognition.md:44`「签名级事实」）。「旧版成为一条记忆」由**调用方**做（仪器／产品入口）。
 * - **不新增数值**：`at`／`authorizedCallers` 一律**由调用方给**；本件不取时钟、不预置名单、
 *   不设默认值（缺 ⇒ 抛并点名）。
 * - **不接产品链**：不写盘、不读盘、无全局状态；`adapters/**`／`ui-api.ts` 一字未动
 *   （第 3 层接宿主工具＝新增写入口，须 Lead 裁定＋登记：`team/eng-standards.md:25`）。
 * - **纯函数**：一律返新对象、不改入参（`Object.freeze` 冻结返回值）。
 */
import type { CognitionLayerKey, CognitionStatement, MainCacheEntry, MainCacheState, ObjectiveIdentityEntry, SupersededIdentity } from '../../types/cognition.js';
import { type CognitionState } from './index.js';
/** 四层的一句自述（层名逐字取 `spec-cognition-todo.md:50-55`；供调用方／仪器逐层打印）。 */
export interface CognitionLayerSpec {
    /** 稳定键（代码分流用）。 */
    readonly key: CognitionLayerKey;
    /** 中文层名（**逐字** `spec-cognition-todo.md:50-55`）。 */
    readonly name: string;
    /** 是否可写（第 1 层与第 4 层只读）。 */
    readonly writable: boolean;
    /** 来源（所有者原话里的「谁写／谁供」）。 */
    readonly source: string;
    /** 本层在本仓的落点（文件:函数）。 */
    readonly entry: string;
}
/**
 * 四层清单（顺序＝`spec-cognition-todo.md:50-55` 的 1→4；层名逐字，不改字）。
 *
 * ⚠️ 第 4 层的中文名取该表 L55 的 `心云提供的抽象层`（所有者原话 L48「心云提供的抽象层」），
 *    不简写成「心云抽象层」——层名逐字是判据（同名＝对账）。
 */
export declare const COGNITION_LAYERS: readonly CognitionLayerSpec[];
/**
 * **读**客观自我认同（第 1 层）。入参＝档案侧给出的条目（**由调用方注入**，本件不造、不补）。
 *
 * - 空库 ⇒ 空数组（**不写占位条目**）；
 * - 形状不对（非数组／id 或 text 非非空串／id 重复）⇒ 抛并点名（同 `material.ts` 缺注入即抛的口径）。
 */
export declare function readObjectiveIdentity(entries: unknown): readonly ObjectiveIdentityEntry[];
/**
 * **写**客观自我认同（第 1 层）——**一律拒**，并点名条目 id。
 *
 * 依据：`spec-cognition-todo.md:52`「客观自我认同｜源自档案，**不可改变**｜无人可写」＋
 * `spec-cognition.md` §4（`objective` 档一律拒，`COG-REFUSE-OBJECTIVE-WRITE`；`术语表.md:432` 初始值只读）。
 *
 * ★ 本函数**存在**就是判据①的落点：写第 1 层**没有成功路径**（不是「忘了判」，是没有放行分支）。
 *   调用方要改档案给的东西，得改档案本体（不在认知层权限内）。
 */
export declare function writeObjectiveIdentity(attempt: {
    readonly id?: unknown;
}): never;
/** 第 2 层一次写入的结果：新状态 ＋（若有旧版）**逐字**的旧版交接件。 */
export interface SubjectiveIdentityWriteResult {
    /** 写入后的认知层状态（纯函数：入参不动）。 */
    readonly state: CognitionState;
    /** 被覆盖的旧版（首次写入／新增 id ⇒ `null`；不是空对象、不是空串）。 */
    readonly superseded: SupersededIdentity | null;
}
/**
 * **写**主观身份认同（第 2 层）：可写；若该 id 已有旧版 ⇒ **把旧版原文原样交回**（`superseded`）。
 *
 * - 权限判据**不另立一套**：一律走既有闸门 `writeCognitionUnique`（`index.ts:93`）——
 *   `objective` 档 ⇒ `COG-REFUSE-OBJECTIVE-WRITE`／交集条目 ⇒ `COG-REFUSE-INTERSECTION-WRITE`／
 *   `belief` 缺或不递增 `basisVersion` ⇒ `COG-REFUSE-BELIEF-SLOW-CHANGE`（本条不复制判据）。
 * - **不写记忆**：旧版只在返回值里；「旧版成为一条记忆」由调用方拿 `superseded.text` 去写
 *   （`spec-cognition.md:44`「对记忆侧只暴露 `MemoryReadView{get,ids}`」⇒ 认知侧没有写记忆的入口）。
 * - `at` 由调用方给（本件不取时钟、不设默认值）。
 */
export declare function writeSubjectiveIdentity(state: CognitionState, entry: CognitionStatement, at: unknown): SubjectiveIdentityWriteResult;
/** 空缓存（唯一合法起点；不预置任何条目）。 */
export declare function emptyMainCache(): MainCacheState;
/** **读**第 3 层（返冻结副本；空缓存 ⇒ 空数组，**不写占位条目**）。 */
export declare function readMainCache(state: unknown): readonly MainCacheEntry[];
/**
 * **写**第 3 层：主意识调工具主动「记住」一条（同一 id 再写＝覆盖并保留写入顺序）。
 *
 * 授权（任一不成立 ⇒ 抛 `CognitionRefusal`，码 `COG-REFUSE-CACHE-UNAUTHORIZED`，**点名条目 id**）：
 * - `grant` 必须是对象且 `caller` 为非空串；
 * - `grant.authorizedCallers` 必须是字符串数组，且含 `caller`；
 * - **空名单／缺名单 ⇒ 全拒**（fail-closed：没登记不等于全部允许；本层不预置任何名单）。
 *
 * ★ 本件**不接**宿主工具、不改 `adapters/ui-api.ts` 的 `WRITE_ACTIONS`：
 *   「模型调工具写」要新增写入口，须 Lead 裁定＋登记（`team/eng-standards.md:25`／`team/SPEC.md:22` SP-05）。
 * ★ **不持久化、不衰减**：第 3／4 层的边界与衰减归属在 `spec-cognition-todo.md:57-59` 仍是「待设计」。
 */
export declare function writeMainCache(state: unknown, entry: unknown, grant: unknown): MainCacheState;
