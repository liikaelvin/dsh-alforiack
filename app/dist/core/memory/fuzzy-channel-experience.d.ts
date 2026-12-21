/**
 * core/memory/fuzzy-channel-experience.ts —— **§11.1 两条通道各对应哪一种体验：常规检索「想起来了」／情感共鸣「突然就想起来了」**
 * （资产 `记忆系统.md` L711–L723）
 *
 * ## 出处（原样句，逐字）
 * L711「## 11.1 模糊记忆:不进常规检索,只被情感共鸣唤起」；
 * L716「| **情感共鸣通道** | 模糊记忆**可以**进来,但**低概率** |」；
 * L718「> **这条区分是有意保留的**,因为它对应两种真实体验:」；
 * L722「> | 常规检索 | "我想起来了" |」；L723「> | 情感共鸣唤起 | "**不知道为什么,突然就想起来了**" |」。
 *
 * ## 本条补的是什么
 * 改前：`grep -rn -E "低概率|突然就想起来|我想起来了|有意保留" app/src/core/memory` ⇒ **0 命中**
 *   （`oblivion.ts` 只登记 L715「常规检索只有未模糊的进」与 L321 的模糊判定，不登记**两通道各对应什么体验**、也不登记情感共鸣是**低概率**）
 *   ⇒ 实现可以把情感共鸣通道当**确定命中**（想起＝一定想起）、或把两种体验说成同一种，**代码不报错**。
 *
 * ## 边界（不越权）
 * 本件**不声明**与 `oblivion.ts` 的模糊判定/阈值的关系，也不声明「低概率」的**点值**（资产只写「低概率」，未载数值）；
 *   通道能否进（L715 行）归 `oblivion.ts`。
 *
 * ## 数值纪律（R9）
 * 本件**不含数值常量**：`711/716/718/722/723` 是**资产行号**；「低概率」是**资产原样定性词**，本件不换算、不拟概率。
 */
/** L711 原样：节标题（模糊记忆不走常规检索）。 */
export declare const FUZZY_CHANNEL_RULE = "\u6A21\u7CCA\u8BB0\u5FC6:\u4E0D\u8FDB\u5E38\u89C4\u68C0\u7D22,\u53EA\u88AB\u60C5\u611F\u5171\u9E23\u5524\u8D77";
/** L716 原样：情感共鸣通道可以进，但**低概率**（「低概率」是定性词，无点值）。 */
export declare const EMOTION_RESONANCE_CHANNEL = "\u60C5\u611F\u5171\u9E23\u901A\u9053:\u6A21\u7CCA\u8BB0\u5FC6\u53EF\u4EE5\u8FDB\u6765,\u4F46\u4F4E\u6982\u7387";
/** L718 原样：这条区分有意保留的理由。 */
export declare const WHY_KEPT = "\u8FD9\u6761\u533A\u5206\u662F\u6709\u610F\u4FDD\u7559\u7684,\u56E0\u4E3A\u5B83\u5BF9\u5E94\u4E24\u79CD\u771F\u5B9E\u4F53\u9A8C";
/** L722–L723 原样：两条通道各对应哪一种体验（`line` 只作出处标注）。 */
export declare const CHANNEL_EXPERIENCES: readonly [{
    readonly channel: "常规检索";
    readonly experience: "我想起来了";
    readonly line: 722;
}, {
    readonly channel: "情感共鸣唤起";
    readonly experience: "不知道为什么,突然就想起来了";
    readonly line: 723;
}];
/** 一次「通道 → 体验」申报。 */
export interface ChannelExperienceSpec {
    readonly channel: string;
    readonly experience: string;
    readonly probability: '低概率' | '未载';
}
/**
 * 通道与体验的核对（L711–L723，**只判**）。
 * - 通道不在两行内（自造第三条通道／近义改写）⇒ **抛错**；
 * - 体验与被申通道不同字面（两条体验并成一句）⇒ **抛错**；
 * - 情感共鸣通道申报成「低概率／未载」以外的**确定命中** ⇒ **抛错**（L716 只给「低概率」，未载点值 ⇒ 不许顶成确定）。
 */
export declare function requireChannelExperience(spec: ChannelExperienceSpec): string;
