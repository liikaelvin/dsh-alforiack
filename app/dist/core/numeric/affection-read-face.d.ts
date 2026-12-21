/**
 * core/numeric/affection-read-face.ts —— **感情更新「读什么」的消费者面(输出面)**
 *
 * 出处(`派生量与动力学.md` L713–724 原样句为摘引):
 * - **L713–719**(§9 更新式第 1、5 步)三行上游:「评价偏见(感情状态)」「记忆注入(经评价通路)」
 *   「滑动窗口统计 ──▶ 感情六维」;
 * - **L725–727**「滑动窗口统计 ──▶ 感情六维／连续: s·k·g(d) − d·r／离散: 冲击(θ 被焦虑调制,C 封顶)」;
 * - **L729–732**(第 6 步派生)「依恋安全 = (1−anx)(1−avo)」「关系阶段 = 当前分区 + 到达过」;
 * - 反相读出(`刺激与接口.md` §5.2 表)「| **主观时长** | 感知层 | 渴望 / 焦虑的时间输入 |」
 *   与「| 记忆 | — | **不读** |」「| 日记 | — | **不读** |」。
 *
 * ## 本文件只做一件事(结构,不含取值)
 * 登记**这条回路读哪些面、不读哪些面**,并给一个**能真报错**的校验器 ——
 * 读面表外多出一项、或少了必备项 ⇒ `throw`;**不判数值、不判权重**。
 */
/** 读面的**大类**(照 L713–719／L729–732 的行文分组)。 */
export type AffectionReadFamily = 'upstream' | 'derived' | 'not-read';
/** 一项读面登记(**只读面**;无权重、无时间常数)。 */
export interface AffectionReadSpec {
    /** 读什么(权威 id 或资产原名)。 */
    readonly id: string;
    /** 从哪来／用途(L713–719 的「从哪来／用途」两列)。 */
    readonly family: AffectionReadFamily;
    /** 资产行号(便于机检与留档引用)。 */
    readonly sourceLine: string;
}
/**
 * **读面表**(顺序＝资产行文顺序:上游 → 派生 → 不读)。
 * ⚠️ `not-read` 两类是资产**明写的不读**——把它们登记进来,才判得出「谁多读了」。
 */
export declare const AFFECTION_READ_SPECS: readonly AffectionReadSpec[];
/** 读面的 id 表(顺序同上)。 */
export declare const AFFECTION_READ_IDS: readonly string[];
/** **明写不读**的项(读面里有它们即报错)。 */
export declare const AFFECTION_NOT_READ_IDS: readonly string[];
/** 读面被改坏时真报错(不是 `undetermined`)。 */
export declare class AffectionReadFaceError extends Error {
    constructor(message: string);
}
/** 校验一份读面名单:必备项齐备、无表外项、**不含明写不读的项**。不合 ⇒ `throw`。 */
export declare function validateAffectionReadFace(ids: readonly string[]): true;
/** 取一项读面的**分组**(判「它是不是上游」用);未登记 ⇒ `throw`。 */
export declare function affectionReadFamily(id: string): AffectionReadFamily;
