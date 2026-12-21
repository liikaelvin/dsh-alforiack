/**
 * core/protection/leak-check.ts —— **输出泄露检查**（零模型调用、纯函数）
 *
 * 只判两件事（所有者 2026-12-07：「泄露检查拦的是 system/Key 出现在回复，不是言论审查」）：
 * 1. **Key 形状**：`sk-…`／`Bearer …`／带 `api_key=` 的长串；
 * 2. **system 指纹**：回复里出现 system 里**较长的一行**（≥24 字，去掉首尾空白后逐字包含）。
 *    —— 只认「整行逐字出现」，正常复述用户的话不会命中（用户原话在 messages 里，不在 system 里；
 *    system 里那几行是规则／档案）。短的通用句（如「只输出台词」）不参与，避免误报。
 *
 * ## 处置
 * 本件只给判据；**替换成哪一句**由调用方给（`core/reply.ts` 用一句角色的话顶掉，不泄露原文）。
 * 这里不硬拒、不改写 system、不打印被泄露的内容（只报种类）。
 */
/** 判据：(种类 id)。 */
export interface LeakReading {
    readonly hit: boolean;
    /** 命中的种类：`key-shape`／`system-verbatim`。 */
    readonly kinds: readonly string[];
}
/**
 * 判一次回复：`hit=true` ⇔ 出现 Key 形状或 system 的整行指纹。
 * 空回复／空 system ⇒ 不命中（没有可泄露的东西）。
 */
export declare function leakOf(reply: string, system: string): LeakReading;
