/**
 * core/init/memory-seed.ts —— **事件 → 初始记忆条目**（落盘前的形状，纯函数，无 I/O）
 *
 * 口径（所有者逐字）：「自由散文描述部分按照事件分割进入初始记忆」。切分归 `prose-events.ts`，
 * 本件只做「一条事件 → 一条记忆条目」：`text` ＝ `what` ＋ `feeling`（有感受才续，用 `；`）。
 * 字段对齐 `types/memory.ts` 的 `MemoryEntry`（`Omit` 后逐字段同名，不另起名）。
 *
 * **写入时刻**：只认事件**自带的绝对时刻**（`atEpochSeconds`，可选）。没有就记 `pending` ——
 *   事件里的「去年冬天」是相对词，绝对换算（锚点／时区／季节点）**文档未载** ⇒ 不猜、不算、不补默认值。
 * **能推就推**：有了写入时刻，`lastUsedAt` 与 `useEpochSeconds` 按 `core/memory/library.ts`
 *   `writeMemory` 的既有口径同步推出（`useCount` 写入时为 0，`useEpochSeconds` 写入时＝`[写入时刻]`），
 *   本件**不新立**推导规则。
 * **推不出的**：`activation`＝「统一初始激活值」，数未标定（`初始化清单.md` L392 自标标定期）；
 *   只有调用方显式传入才填，否则**字段缺席**并计入 `pending`（不拿 0／0.5 顶上去）。
 */
import type { MemoryEntry, MemoryKind } from '../../types/memory.js';
import type { ProseEvent } from './prose-events.js';
/** 事件可携带的绝对写入时刻（**可选**：带不出就不填，不猜）。 */
export type SeedEvent = ProseEvent & {
    readonly atEpochSeconds?: number;
};
type SeedTime = Partial<Pick<MemoryEntry, 'createdAtEpochSeconds' | 'lastUsedAtEpochSeconds' | 'activation'>>;
/** 初始记忆条目：`MemoryEntry` 的逐字段形状 ＋ 三处**待定槽位**（缺席即 pending）＋ 出处 `quote`。 */
export type MemorySeedEntry = Omit<MemoryEntry, 'text' | 'createdAtEpochSeconds' | 'lastUsedAtEpochSeconds' | 'useCount' | 'useEpochSeconds' | 'activation' | 'memoryType'> & SeedTime & {
    readonly text: string;
    readonly useCount: number;
    readonly useEpochSeconds: readonly number[];
    readonly memoryType: MemoryKind;
    /** 原段落（事件出处；不参与检索，只留档）。 */
    readonly quote: string;
    /** **如实列出**没填上的字段名（不静默留空）。 */
    readonly pending: readonly string[];
};
/** 编码那一刻的两个情绪量（**由调用方给**；本件不自算、不发明来源）。 */
export interface SeedMoodInput {
    /** `mem_weight`：编码时她有多激动（资产 L70）。 */
    readonly memWeight?: number;
    /** `mem_mood`：编码时她是什么情绪（资产 L71，快照）。 */
    readonly memMood?: Readonly<Record<string, number>>;
}
export interface SeedOptions {
    /** 统一初始激活值：**测试输入**，无默认值（缺 ⇒ `activation` 缺席并记 pending）。 */
    readonly initialActivation?: number;
    /**
     * 〔H67〕编码时的两个情绪量：**给了才问 `encodeMood`**（缺 ⇒ 与改前逐字相同，一条 pending 都不多）。
     * 两量任一缺 ⇒ `encodeMood` 回 `undetermined` ⇒ **字段不出现**、理由进 `pending`（不补 0／不补默认情绪）。
     */
    readonly mood?: SeedMoodInput;
}
/** 事件 → 情景记忆（资产三值之一；不发明第四值）。 */
export declare const SEED_MEMORY_TYPE: MemoryKind;
export declare const SEED_ID_PREFIX = "mem-seed-";
export declare const PENDING_TIME = "\u5199\u5165\u65F6\u523B\u63A8\u4E0D\u51FA\uFF1A\u4E8B\u4EF6\u53EA\u7ED9\u76F8\u5BF9\u65F6\u95F4\uFF0C\u7EDD\u5BF9\u6362\u7B97\u672A\u8F7D";
export declare const PENDING_ACTIVATION = "\u7EDF\u4E00\u521D\u59CB\u6FC0\u6D3B\u503C\u672A\u6807\u5B9A\uFF08\u521D\u59CB\u5316\u6E05\u5355.md L392 \u6807\u5B9A\u671F\uFF09";
/** 事件数组 → 记忆条目数组（逐条对应，一条事件一条记忆；不合并、不丢、不重排）。 */
export declare function seedMemory(events: readonly SeedEvent[], options?: SeedOptions): readonly MemorySeedEntry[];
export {};
