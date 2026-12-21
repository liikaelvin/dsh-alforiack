import type { LibraryForgetting } from '../memory/forgetting-state.js';
import type { BackgroundRecallPool } from '../memory/library.js';
import type { ForgettingCurve } from '../numeric/mem-approved.js';
import type { Llm } from '../../ports/llm.js';
import type { MemoryConfig, MemoryEntry } from '../../types/memory.js';
import type { Timestamp } from '../../types/time.js';
export interface L5Input {
    /** 上一轮写完之后的库（L4 的 `writeMemory([], …)` ⇒ 恰一条）。 */
    readonly library: readonly MemoryEntry[];
    /** 上一轮写入的条目 id（①要命中它）。 */
    readonly previousId: string;
    /** 第二轮检索时刻（须晚于写入时刻）。 */
    readonly retrieveAtEpochSeconds: number;
    /** 使用后读数时刻（须晚于检索时刻）。 */
    readonly afterAtEpochSeconds: number;
    readonly retrieval: Pick<MemoryConfig, 'retrievalThreshold' | 'activationDecayExponent' | 'usageBoost'>;
    /** **模糊阈值**（`记忆系统.md:321`／`参数清单.md` #55；**不在 `app/data` 登记** ⇒ 由调用方给）。
     * 不给 ⇒ 遗忘度照算、模糊不判（`forgetting.rows[].fuzzy === null`），**不按 0 或 70 顶**。 */
    readonly forgettingThreshold?: number;
    /** 曲线三参（缺 ⇒ 本件自读 `app/data/approved-values-memory.json` 的 `mem.forgetting_curve`，PO-18）。 */
    readonly forgettingCurve?: ForgettingCurve;
    /** 第二轮的注入正文（表达层断面，沿用同一会话的上一份）。 */
    readonly system: string;
    readonly sentence: string;
    readonly deadline: Timestamp;
    /**
     * **背景记忆的检索池**（`kind:'world-background'` 的触发词表＋裁定「高」对应的数值）。
     * `input` **由本件按 `sentence` 绑定**（相关性判定的依据必须就是这一轮的用户句）⇒ 调用方不给 `input`。
     * 缺 ⇒ 背景条目只进 `backgroundSkipped`（不猜触发、不进注入；不发明数值）。
     */
    readonly background?: Omit<BackgroundRecallPool, 'input'>;
}
export interface L5RecallResult {
    readonly recalled: readonly {
        readonly id: string;
        readonly activation: number;
    }[];
    readonly hit: boolean;
    /** 同一时刻 `afterAtEpochSeconds`、**未记**这次使用。 */
    readonly activationBefore: number;
    /** 同一时刻、**已记**这次使用。 */
    readonly activationAfter: number;
    readonly memorySection: string;
    readonly systemText: string;
    readonly reply: string;
    /** **检索时刻的遗忘读数**（管道 10：真实 Δt → 遗忘度 →（阈值给了才判）模糊态）。 */
    readonly forgetting: LibraryForgetting;
}
/** 跑第二轮：遗忘读数（管道 10）→ 检索 → 记使用 → 前后激活值 → 记忆断面注入 → 模型端口回话。 */
export declare function runL5Recall(llm: Llm, input: L5Input): Promise<L5RecallResult>;
