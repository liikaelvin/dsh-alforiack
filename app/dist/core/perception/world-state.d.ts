import type { MoonState, TideState } from './tide.js';
import type { WorldEvent } from './world-events.js';
import type { WorldShape } from './world-shape.js';
import type { DaypartName } from '../shared/daypart.js';
/** 某一时刻的世界状态（中性事实；无任何角色字段）。 */
export interface WorldState {
    /** 当前天气名（七名之一；序与集合见 `../world/weather.ts`）。 */
    readonly weather: string;
    /** 昼夜八段之一（`世界系统.md` L522–L533）。 */
    readonly daypart: DaypartName;
    /** 潮汐读数；水面为「无」的世界 ⇒ `null`（`世界预设库.md` L75）。 */
    readonly tide: TideState | null;
    /** 月相读数（§7.1.1：只进内容，不调制）。 */
    readonly moon: MoonState;
    /** 该小时由种子抽出的事件（至多一条；无 ⇒ 空数组）。 */
    readonly events: readonly WorldEvent[];
    /** 空间变更：只由次元壁交互写（§3.2），时刻纯函数推不出 ⇒ 恒空。 */
    readonly spaceChanges: readonly string[];
}
/**
 * **某时刻的世界**：同 `(shape, seed, now, anchor)` ⇒ 逐字同输出（L332／L335）。
 * 入参即注入：`now` 是调用方给的 epoch 秒（本件不读系统时钟），`seed` 是每世界种子。
 *
 * ## 订正（2026-10-18「天气按段」）：**`now` 不再当段序号**
 * 天气取「`now` 所在那一段」的段序号（`./world-segments.ts` 的 `segmentOf`，L420「种子 ⊕ 段序号」），
 * 而段序号要从**锚点**起推 ⇒ `anchor`（她的创生日，epoch 秒，所有者裁定）**必须由调用方给**；
 * 仓内无该值 ⇒ 缺则**真抛**，不猜日期、不拿 `now` 顶段号。
 */
export declare function worldAt(shape: WorldShape, seed: string, now: number, anchor?: number): WorldState;
