/**
 * core/init/world-memory.ts —— **世界（自然／人文）⇒ 一条特殊记忆**（纯函数，无 I/O）
 *
 * 口径（所有者裁定，本单唯一依据）：「**人文 → 一条特殊记忆**：`kind: 'world-background'`、
 * `decayRate: 0`（**永不模糊**）、**按相关性检索进注入**（不是永久注入、也不是永不注入）」；
 * 人文维**不碰天气权重** ⇒ 本件**不读也不改** `weatherWeights`。
 * 形状逐字取自裁定：`{kind, text, decayRate:0, activation:'高', recall:'按相关性'}`；
 * 另加 `seed`（入参原样留档＋幂等判等依据），不新增任何数。
 * `text` 只用 `WorldShape` 里**已存在**的字面（措辞对齐 `core/world/context-brief.ts` 的 `自然＝…／人文＝…`）。
 * 写入时刻＝初始化**确认**（{@link admitWorldBackground}）：重复确认**不重复写**；既有条目不同 ⇒ 真抛。
 * 本件不落盘、不接 HTTP、不新增写入口。
 */
import type { WorldShape } from '../perception/world-shape.js';
/** 裁定给的 `kind` 字面（不是 `MemoryKind` 三值之一：它是**特殊记忆**）。 */
export declare const WORLD_BACKGROUND_KIND = "world-background";
/** 一条世界背景记忆（字段名逐字取自裁定；`seed` 为入参留档）。 */
export interface WorldBackgroundMemory {
    readonly kind: typeof WORLD_BACKGROUND_KIND;
    readonly text: string;
    /** `0` ＝ 永不模糊（裁定原话）。 */
    readonly decayRate: 0;
    readonly activation: '高';
    /** 不是激活值阈值门，是**按相关性**检索（裁定原话）。 */
    readonly recall: '按相关性';
    readonly seed: string;
}
/** 世界形状 ⇒ 一条背景记忆（同一 `shape` ＋ 同一 `seed` ⇒ 逐字同一条）。 */
export declare function worldBackgroundMemory(shape: WorldShape, seed: string): WorldBackgroundMemory;
/** 库里那条背景记忆（没有 ⇒ `undefined`；多条 ⇒ 真抛）。 */
export declare function worldBackgroundOf(library: readonly unknown[]): WorldBackgroundMemory | undefined;
/** **初始化确认时写入记忆库**（幂等）：无 ⇒ 追加；已有一条且逐字相同 ⇒ 原样返回；不同 ⇒ 真抛（不覆盖、不追加）。 */
export declare function admitWorldBackground(library: readonly unknown[], entry: WorldBackgroundMemory): readonly unknown[];
