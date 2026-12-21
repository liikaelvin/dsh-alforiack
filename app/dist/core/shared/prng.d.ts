/**
 * core/world/prng.ts —— **确定性伪随机**(世界是纯函数:同一 `seed` ＋ 同一事件序列 ⇒ 同一产出)
 *
 * 原为 tick、现为事件驱动（2026-10-15 所有者裁定）:序列的**下标**由「事件到达次序」给,
 * 不再由「每小时一格的自走节拍」给(见 `./world.ts`)。
 *
 * 出处:`team/spec-stage4.md` §2.3(离线可精确重放;**零容差、逐字节**)、§3 第 2 条(种子 → 世界的映射)。
 *
 * ★ **不含任何真实随机**:不读时钟、不读环境、不用 `Math.random`。
 *   种子 → FNV-1a 32 位 → xorshift32 状态;**全部为整数位运算**,跨进程/跨平台一致。
 */
/** 由字符串种子派生 32 位初值(FNV-1a 32)。 */
export declare function seedToState(seed: string): number;
/** 确定性随机流。 */
export interface Prng {
    /** 下一个 32 位无符号整数。 */
    next(): number;
    /** 下一个 [0,1) 的浮点(由 32 位整数换算,**确定性**)。 */
    nextFloat(): number;
}
/** 造一个确定性随机流。 */
export declare function createPrng(seed: string): Prng;
/**
 * **按「段序号 ＋ 域」派生子流**(补 `design-diff-world.md` #9 的偏差：
 * 「`createPrng` 是**单一连续流**(第 k 个输出取决于前 k 次调用)」)。
 *
 * 依据(逐字):
 * - `世界系统.md` L410「# 天气由 时间 决定,不由 调用顺序 决定」
 * - `世界系统.md` L415「**关键性质:同一个 k,永远得到同一个结果。**」
 * - `世界系统.md` L420「随机源 ｜ **每世界种子 ⊕ 段序号**(不是运行时 `random()`) ｜」
 * - `世界预设库.md` L134「**`w₀` 初始天气** ｜ `PRNG(种子, 0, "wx")` 在 `climate` 权重下抽 ｜」
 * - `世界预设库.md` L136「**具体房间名 / 家具名 / 水面叫什么** ｜ `PRNG(种子, ·, "room"/"fix"/…)` 从清单里抽 ｜」
 *
 * 与 {@link createPrng} **不是同一件东西**:那条是连续流(同 `seed`、按调用次序依次出数);
 * 本函数把 `(seed, step, domain)` **先合成一个键**再走 {@link seedToState},故**同一 `(seed, step, domain)`
 * 恒得同一初值**——与「在这之前调用过几次」无关(『一张可以随时查阅的表』,`世界系统.md` L416)。
 * 原语复用 {@link seedToState}(FNV-1a);`step` 只作**键的组成**、不参与任何算式的系数。
 */
export declare function createPrngForStep(seed: string, step: number, domain: string): Prng;
