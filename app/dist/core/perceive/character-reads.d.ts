/**
 * core/perceive/character-reads.ts —— 感知层「读角色状态**只有两项**」的只读面
 *
 * 出处(逐字,行号指向原句所在行;空行／别句一律判错):
 * - `世界系统.md` **L137**「## 2.3.1 它读角色状态的**只有两项**」
 * - `世界系统.md` **L143**「| **感情四维**(焦虑 / 渴望 / 承诺 / 回避) | 折算**主观时长** |」
 * - `世界系统.md` **L144**「| **注意力焦点** `cache_attention` | 决定**她注意到什么** |」
 * - `世界系统.md` **L106**「**它只读两样东西:时钟 + 世界状态。**」
 *
 * 本件只落**结构**:两项的名字、上下界、以及「只读不写」的口径。
 * **不发明第三项**、**不取任何数值**、**不新造 id**——感情四维 id 一律从既有权威表现取。
 */
/** 感知层读角色状态**只有两类**。 */
export type CharacterReadKind = 'affection-four' | 'attention-focus';
/** 一条只读面登记。 */
export interface CharacterRead {
    readonly kind: CharacterReadKind;
    readonly ids: readonly string[];
    /** 依据位点（文件＋行号），供核验回查。 */
    readonly asset: string;
}
/** 感知不成立的读数（不是静默兜底）。 */
export declare class PerceptionReadError extends Error {
    constructor(message: string);
}
/** 感情四维（焦虑／渴望／承诺／回避）——四个 id **全部来自权威表**。 */
export declare const AFFECTION_FOUR_IDS: readonly string[];
/** 读角色状态的**全部**只读面：**恰两项**（资产 L143／L144）。 */
export declare const PERCEPT_CHARACTER_READS: readonly CharacterRead[];
/** 感知层**不写**角色状态（「只读」面本身为零写）。 */
export declare const PERCEPT_CHARACTER_WRITES: readonly string[];
/**
 * 双向断言：**上界**（不得多读——恰两项）＋**下界**（两项都在）＋只读（零写面）。
 * 返回只读面条数；任一不满足即抛 `PerceptionReadError`。
 */
export declare function assertCharacterReads(reads?: readonly CharacterRead[]): number;
