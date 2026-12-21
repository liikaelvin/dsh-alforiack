/**
 * core/memory/injection.ts —— **记忆注入**（资产 `记忆系统.md` §七 L392–410）
 *
 * ## 出处（原样句）
 * - L394–396「**形式:极简提示**」「**不是全量加载。** 每轮只有**被检索到的**记忆被注入,且以极简提示形式出现」；
 * - L405「1. **单次注入不超过 3 条**」；
 * - L407–408「2. 记忆注入是背景参考,不主导对话」「3. 当记忆与当前情境冲突时,以当前情境为准」；
 * - L436–437「记忆是**情绪来源里的「记忆注入」那一项**,它进入**评价**…**这是记忆影响现在的最短路径**」。
 * - 判定出处:`design-diff-memory.md` **#15**（缺失／修代码／中）；
 *   `design-code-pending-master.md` MEM 片「L393~L401·L405︱N｜记忆注入:极简提示 ＋ 单次 ≤3 条｜/」（落点 `/`）。
 *
 * ## 本条补的是什么（C 类 · 不必新取值）
 * 改前:`core/numeric/eight-steps.ts` L50–51 只把 `memoryInjection` 列为一个输入名,
 *   **全库无生产者**（`grep -rn "memoryInjection" app/src` 仅 1 命中＝那行本身）
 *   ⇒ 资产称之为「记忆影响现在的**最短路径**」的这条边在代码里是**断的**;
 *   `core/injection.ts` 全文 0 处「记忆」,≤3 条上限与极简提示形态均无落点。
 * 现在:`renderMemoryInjection()` 是**该注入块的唯一生产者**,上限与三纪律随产出**强制可查**。
 *
 * ## 数值纪律（R9）
 * - **上限 3**＝**已载**（L405 原样句「单次注入不超过 3 条」）⇒ 本文件照抄为 `INJECTION_LIMIT_MAX`，
 *   **不自定**;实际使用的 `limit` **由调用方传**（本文件不对「配置能放几条」另立数）;
 * - **形态前缀/换行**由调用方传:资产 L398–402 给的是**一个角色的实例**（L180 同款标注「示例…不是理论的一部分」,
 *   L448「以下属于某个具体角色的实例」）⇒ 编码侧**不把实例文案写死**;缺 ⇒ `undetermined`（`mem_injection_form`）。
 */
import type { Resolved } from '../../types/numeric.js';
/** **单次注入上限**（资产 L405 原样句:「单次注入不超过 3 条」）。 */
export declare const INJECTION_LIMIT_MAX = 3;
/** **三条纪律**（资产 L406–408 与 L410 的原样句）。 */
export declare const INJECTION_DISCIPLINES: readonly string[];
/** 一次注入的输入。 */
export interface InjectionInput {
    /** 已**检索到**的条目（资产 L396「只有被检索到的记忆被注入」;顺序＝调用方给的顺序）。 */
    readonly recalled: readonly {
        readonly id: string;
        readonly text: string;
    }[];
    /** 本次实际允许的条数（由调用方按配置给;**必须 ≤ `INJECTION_LIMIT_MAX`**）。 */
    readonly limit: number;
    /** 极简提示的**形态前缀**（如 L399 那种一行提示头;实例不写死 ⇒ 由调用方给）。 */
    readonly headerPrefix?: string;
    /** 多条之间的**条间标记**（同上,由调用方给）。 */
    readonly bulletPrefix?: string;
    /** 注入块整体为空时的**占位**（**不代拟**默认文案 ⇒ 缺则空输出并如实报 `empty`）。 */
    readonly emptyPlaceholder?: string;
}
/** 注入结果（留档用）。 */
export interface InjectionOutcome {
    readonly block: string;
    /** 参与注入的条目 id（＝实际注入条数;**观测值**）。 */
    readonly injectedIds: readonly string[];
    /** 被上限截掉的条目 id（如实列名,**不静默丢**）。 */
    readonly droppedByLimit: readonly string[];
    readonly limit: number;
    readonly limitMax: number;
    /** 三条纪律随产出报出（L406–408）。 */
    readonly disciplines: readonly string[];
    /** 本次无任何被检索条目 ⇒ `true`（**不编造一条注入**）。 */
    readonly empty: boolean;
    /** 注入块的性质声明（必须随产出报出）。 */
    readonly formKind: string;
}
export declare const INJECTION_FORM_KIND: string;
/**
 * **渲染注入块**:取 `recalled` 的**前 `limit` 条**,拼成极简提示。
 *
 * 拒收（**必须能真报错**）:
 * - `limit` 非整数、`< 0`、或 `> INJECTION_LIMIT_MAX` ⇒ **抛错**（第四值/越界不许静默截断成 3 或放宽成 4）;
 * - `recalled` 里 id 空串或重复 ⇒ **抛错**;
 * - 给了条目但缺 `headerPrefix`／`bulletPrefix` ⇒ `undetermined`（形态实例不代拟）。
 */
export declare function renderMemoryInjection(input: InjectionInput): Resolved<InjectionOutcome>;
