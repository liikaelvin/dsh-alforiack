/**
 * adapters/belief-prompt.ts —— 信念汇总的**提示词渲染**（从 `belief-wire.ts` 拆出；纯函数、零 I/O）
 *
 * 拆分原因：`belief-wire.ts` 已登记在代码健康债（544 行），加「面／选举／成长」必须**同时腾出行数**，
 * 否则触「变长 ⇒ FAIL」。本件只搬不改：system 文案与输出契约逐字来自 `belief-wire.ts`。
 */
import type { LlmMessage } from '../types/llm.js';
import type { BeliefMaterial } from '../core/memory/belief.js';
export declare function renderBeliefPromptOf(material: BeliefMaterial, current: {
    readonly id: string;
    readonly text: string;
} | null): {
    readonly system: string;
    readonly messages: readonly LlmMessage[];
};
/**
 * **解析模型判定**（严格；不合形状 ⇒ 抛并点名，不猜）：
 * - `action` 必须是 `create／replace／keep` 之一；
 * - `create／replace` 必须带非空 `text`；`keep` 忽略 `text`；
 * - `why` 可省略（缺 ⇒ 记「模型未给理由」，读数照实）；
 * - 允许整段回复被 ```json 围栏包着（只剥围栏，不做语义归一）。
 */
