/**
 * core/appraisal-wake.ts —— **睡着时的评价层**：只给「唤醒价值」这一个值（梦加一个逻辑分）（H93·cw）
 *
 * ## 出处（逐条对行）
 * - `team/spec-clarity.md` **L132–L139**（§5·六·一）：「**醒着** ⇒ 六维」「**睡着** ⇒ **只给一个值**：
 *   `唤醒价值 ∈ [0,1]`」「**只有睡着时才给这个值**（醒着时仍是六维，不给唤醒价值）」；
 * - 同件 **L141–L147**：唤醒价值就是跃迁能量 `v`（`E += v`；`E ≥ 当前档门槛 ⇒ 跳一档`）——
 *   **累积与跳档不在本件**，在 `numeric/wake-accumulator.ts`（算式唯一份在 `numeric/awareness.ts`）；
 * - `team/spec-dream.md` **L39–L43**：「一次评价调用，返回**两个值** `{逻辑分, 唤醒价值}`」
 *   ⇒ 本件同一 kind 的**第二种形态**（`form:'dream'`），字段名与 `subconscious/dream.ts:DreamVerdict` 一致；
 * - 同件 **L47–L50**「不给梦开特殊通道」⇒ 是本**同一个** kind、同一份材料骨架，不是第二条评价链。
 *
 * ## 本件只做三件
 * 1. `appraiseWhileAsleep`：一次调用（**走统一层** `renderPrompt('wake')`＋`callModel`），睡着形态只取一个数；
 * 2. `parseSleepAppraisalReply`：把（已过统一层校验的）正文解析成**严格**的两形态之一，形态不符 ⇒ **抛**；
 * 3. 读数（`SleepAppraisal`）：`wakeValue` ＋（梦里）`logicScore` ＋ 原样 `raw`。
 *
 * ## 本件**不做**（如实申报）
 * - **不改** `core/appraisal.ts` 的六维契约（`appraisal.ts:29–33`）：醒着仍走那里，本件只负责睡着；
 * - **不判**她睡没睡（那是 `numeric/awareness.ts` 的六档与调用方的事实）；本件只接受 `form` 这个事实并**原样用**；
 * - **不累积 E、不跳档、不落盘**：本件是纯「一次调用＋一次解析」，状态归调用方（见 `wake-accumulator.ts` 头注）。
 *
 * ## 失败面（全部**抛**，逐条具名；不给默认值、不静默重试）
 * | 类 | 判据 |
 * |---|---|
 * | 入参 | `form` 不是 `asleep`／`dream`；`sentence` 为空（评价没有输入） |
 * | 缺注入 | `env` 缺 `model`／`clock`／`writer`（统一层三个外来值本件没有来源 ⇒ 抛，不自造） |
 * | 输出 | 非 JSON／多行／键集不符（**回了六维也算键集不符**）／值非有限或 ∉[0,1] ⇒ 统一层抛 `PromptOutputError` |
 * | 形态 | 睡着形态回了 `logicScore`／梦形态缺 `logicScore` ⇒ 本件抛（两种形态不互相顶替） |
 */
import type { Llm } from '../ports/llm.js';
import type { Timestamp } from '../types/time.js';
import type { MillisecondSource } from '../types/model-wiring.js';
import type { MemoryMaterial } from './memory/inject.js';
import type { ModelTier, PromptMaterialsSource, PromptRecordWriter, WakeForm } from './prompt/index.js';
/** 评价层睡着形态的失败（消息点名缺什么／错在哪；不兜底）。 */
export declare class WakeAppraisalError extends Error {
    constructor(message: string);
}
/**
 * 统一调用层接线（**与 `appraisal.ts:AppraisalPromptEnv` 等价的形状**，各迁移点各写一份、互不耦合）。
 * 三个外来值（模型名／毫秒源／记录写口）本件**没有来源** ⇒ 必须由装配侧给；缺 ⇒ 抛（不自造模型名、不自造落点）。
 */
export interface WakePromptEnv {
    readonly model: string;
    readonly tier?: ModelTier;
    readonly replyCapChars?: number;
    readonly clock: MillisecondSource;
    readonly writer: PromptRecordWriter;
    /** 材料来源口；不给 ⇒ 用本件的 `appraisalPromptMaterials` 兜（八段骨架与评价同一份）。 */
    readonly cache?: PromptMaterialsSource;
}
/** 一次睡着评价的材料（**与评价六维同一套材料段**：不新造段、不新造口径）。 */
export interface SleepAppraisalMaterials {
    readonly sentence: string;
    readonly archive?: string;
    readonly emotion?: string;
    readonly affection?: string;
    readonly memories?: readonly string[] | string;
    readonly noticed?: readonly string[] | string;
    readonly world?: string;
    /** 读侧总装的那一份材料（与说话／评价**同一个对象** ⇒ 不再跑一次检索）。 */
    readonly memoryMaterial?: MemoryMaterial;
}
/** 一次睡着评价的输入：材料 ＋ 形态 ＋ 调用端口 ＋ 统一层环境。 */
export interface SleepAppraisalInput extends SleepAppraisalMaterials {
    /** 她此刻的睡眠形态：`asleep`＝睡着（单值）／`dream`＝深睡段做梦（两值）。 */
    readonly form: WakeForm;
    readonly llm: Llm;
    /** 截止时刻（本件不发明秒数）；缺省＝不设截止（与 `appraisal.ts` 同口径）。 */
    readonly deadline?: Timestamp;
    readonly env: WakePromptEnv;
}
/** 一次睡着评价的读数：`wakeValue` 恒有；`logicScore` 只有梦里才有（睡着 ⇒ `null`，**不补 0**）。 */
export interface SleepAppraisal {
    readonly form: WakeForm;
    readonly wakeValue: number;
    readonly logicScore: number | null;
    /** 模型原文（留档／自验用；统一层已校验过一遍，这里是第二道形态判定）。 */
    readonly raw: string;
}
/**
 * 正文 → 严格读数。`form:'asleep'` **只收** `{wakeValue}`；`form:'dream'` **只收** `{logicScore, wakeValue}`。
 * 键集不符（含「回了六维」）／多行／非 JSON／值越界 ⇒ 抛 `WakeAppraisalError` 并点名实得键。
 */
export declare function parseSleepAppraisalReply(form: WakeForm, raw: string): SleepAppraisal;
/**
 * **睡着时的一次评价**（`spec-clarity.md` L137–L139）：走统一层，只取唤醒价值（梦再取一个逻辑分）。
 * 材料骨架＝`appraisalPromptMaterials`（与六维评价**同一份**）；kind＝`wake`（第七种，见 `prompt/kinds.ts`）。
 */
export declare function appraiseWhileAsleep(input: SleepAppraisalInput): Promise<SleepAppraisal>;
