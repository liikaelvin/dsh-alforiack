import type { EnvSignal, PersonaSection } from '../numeric/modulation.js';
import type { WorldState } from './world-state.js';
import type { PerceptionObservation, WorldObservation } from '../../types/world.js';
/** 感知五类（§2.3 的四类在世界侧落成五类：潮汐／月相合一类）。 */
export declare const PERCEPT_CLASSES: readonly ["weather", "daypart", "tide", "event", "space"];
export type PerceptClass = (typeof PERCEPT_CLASSES)[number];
/** 断面：五条敏感度式子＋N／门槛的输入（六项均为调用方给的 `[0,1]` 归一值；缺一即真抛，不补默认值）。 */
export interface PerceptSection extends PersonaSection {
    readonly anxiety: number;
    readonly fear: number;
    readonly timePerception: number;
}
/** 潮汐／月相敏感度**固定低**：取最低 0 ⇒ 只进环境描述、永不进调制（§7.1.1）。**团队构造·可调**。 */
export declare const TIDE_SENSITIVITY = 0;
/** 感知层入参：世界读数（本轮／上轮）＋断面＋读游标。全是注入，本件不读系统时钟。 */
export interface PerceptInput {
    readonly world: WorldState;
    readonly previous: WorldState | null;
    /**
     * 〔H39·FD·D-5〕**上次读到事件的真实时刻**（epoch 秒；首轮 `null`）。
     *
     * 改前这一格是 `cursor: number`＝`floor(上次时刻 / 3600)` 的**小时序号**（§2.6 `cache_world_cursor`），
     * 判新用 `event.hour > cursor`：同一格里先后抽出的两条事件，后一条**不会被发现**（审计 `h39-D.md` D-5）。
     * 改后只比**真实时刻**：`event.atEpochSeconds > lastSeenEventAt`。`hour` 留在 `world-events.ts` 作**生成分辨率**，
     * 不再参与判新（判据①「不靠数格子」：格只决定「哪一格抽」，不决定「哪条是新的」）。
     */
    readonly lastSeenEventAt: number | null;
    /** 五项敏感度（角色断面）。**断面产品路径没有这一份来源** ⇒ 可不给：给了才算注意判定（见 `sectionUndetermined`）。 */
    readonly section?: PerceptSection;
    /** 断面那一行世界断面（`world.section`；给了 ⇒ 环境描述逐字用它，不自造文本）。 */
    readonly sectionText?: string;
}
/** 注意物清单的一行（三类读数齐备；selected＝过门槛且在前 N）。 */
export interface AttentionItem {
    readonly kind: PerceptClass;
    readonly salience: number;
    readonly sensitivity: number;
    readonly score: number;
    readonly selected: boolean;
}
/** **五项产出**（§2.3）：调制信号／环境描述／可注意到的变化／空间变更／注意物清单。 */
export interface PerceptResult {
    /** ① 调制信号；天气与时段**都未注意** ⇒ `null`（世界不影响她）；未注意的那类取 §2.4 的「无调制」行。 */
    readonly modulation: EnvSignal | null;
    readonly environment: string;
    readonly noticedChanges: readonly string[];
    readonly spaceNoticed: readonly string[];
    readonly attention: readonly AttentionItem[];
    /** 本轮窗户（N／门槛）；五项敏感度未给 ⇒ `null`（不拿 0／0.5 顶）。 */
    readonly window: {
        readonly count: number;
        readonly threshold: number;
    } | null;
    /** 五项敏感度未给时的原因（逐字写进 `s5.tuning.why`；给了敏感度 ⇒ 不出现）。 */
    readonly sectionUndetermined?: string;
}
/** **感知一次**：分数＝显著度×敏感度；≥门槛取前 N（N／门槛由断面算）；未注意 ⇒ 无调制信号。 */
export declare function perceive(input: PerceptInput): PerceptResult;
/** 中性调制信号（旧口径：只表达环境量）。 */
export interface NeutralModulation {
    readonly weather: string;
    readonly elapsedSeconds: number;
    readonly eventCount: number;
}
/** 世界事件观察 → 中性观察（旧口径，原 `perceiveTick`）。 */
export declare function perceiveObservation(observation: WorldObservation): PerceptionObservation;
/** 一段事件窗口 → 中性观察序列（旧口径）。 */
export declare const perceiveWindow: (observations: readonly WorldObservation[]) => readonly PerceptionObservation[];
export { worldBriefOf } from '../shared/context-brief.js';
export type { WorldBrief, WorldBriefInput } from '../shared/context-brief.js';
