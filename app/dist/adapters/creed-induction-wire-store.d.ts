/**
 * adapters/creed-induction-wire-store.ts —— 取料与库内小件：读数追加、桩结点／段落／问句、底色区间、成长字段。
 */
import { type CreedPool, type CreedRecord } from '../core/memory/creed-store.js';
import type { ElectFact } from '../core/memory/creed-elect.js';
import type { OmenEntry } from '../core/memory/omen.js';
import { type TidyStore } from '../core/memory/topic-agent.js';
/** 追加一行读数（目录缺 ⇒ 建；写失败抛）。 */
export declare function appendReading(reading: Record<string, unknown>, file: string): void;
/** 该桩下全部条目 → 选举的事实（`entryId` 用 `entryIdOf` 派生键，与核心集同一公式）。 */
export declare function factsOfPeg(store: TidyStore, peg: string): readonly ElectFact[];
/** 该桩下全部段落 → 征兆判定的段落（原句文本从 `store.rawRecords` 按 `segmentId` ＋ 句号取回）。 */
export declare function omenEntriesOfPeg(store: TidyStore, peg: string): readonly OmenEntry[];
/** 桩表里该桩的问句（缺 ⇒ 抛：推荐提示词要它、形式约束 ④ 也要它）。 */
export declare function pegQuestionOf(peg: string): string;
/** 底色重算用的逐维区间（`PARAM_RANGE_BANDS` 的感情行；缺行 ⇒ 不夹那一维）。 */
export declare function affectionRanges(): Readonly<Record<string, readonly [number, number]>>;
/** 在信念池里换掉一条（成长评价后要写 `affectionPush`／`growthWhy`；其余字段原样）。 */
export declare function withGrowthFields(pool: CreedPool, fields: {
    readonly id: string;
    readonly affectionPush: Readonly<Record<string, number>>;
    readonly growthWhy: string;
}): CreedPool;
/** 一条 creed 的支持条目 → 成长评价要的事实摘要（只取该桩下能对上的）。 */
export declare function growthFactsOf(store: TidyStore, creed: CreedRecord, peg: string): readonly {
    readonly entryId: string;
    readonly summary: string;
}[];
/** 只读：该桩当前的信念（没有 ⇒ `null`；供入口读数／自检复用）。 */
export declare function creedAtR60(store: TidyStore, peg: string): CreedRecord | null;
