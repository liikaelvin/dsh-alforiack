import type { ThoughtCandidate } from '../core/proactive.js';
import type { Snapshot } from '../core/snapshot.js';
import type { Llm } from '../ports/llm.js';
import type { Timestamp } from '../types/time.js';
/** 生成一次所需的材料：档案（第三人称原文）＋断面＋截止时刻＋记忆库文件＋**开口的真实时刻**。 */
export interface OpeningMaterials {
    readonly persona: string;
    readonly snapshot: Snapshot;
    readonly deadline: Timestamp;
    readonly memoryFile: string;
    readonly at: number;
}
/** 生成出来的一条：`at`＝开口的真实时刻（＝判断那一刻，不用候选的排队偏移，免得把未来时刻写成已发生）。 */
export interface OpeningLine {
    readonly at: number;
    readonly text: string;
    readonly memoryId: string;
}
/** 记忆原文表（`id → text`）；缺文件／坏 JSON／条目数组键都不在 ⇒ 抛（不静默当空库）。 */
export declare function readMemoryTexts(file: string): ReadonlyMap<string, string>;
/** **逐条**生成一句话：每条候选**一次**模型调用（条数＝判断给的一批候选数，本件不增删）。 */
export declare function generateOpenings(candidates: readonly ThoughtCandidate[], materials: OpeningMaterials, llm: Llm): Promise<readonly OpeningLine[]>;
