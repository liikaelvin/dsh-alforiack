/**
 * core/memory/topic-agent-line-apply.ts —— 落库：v9 五选一各一条路径（只追加不回改历史；岔口／并线只给新线加指针）。
 */
import { type TopicLine, type TopicLineRef, type TopicSegment } from './topic-agent-line.js';
import { type NormalizedTopicAction, type TopicAction } from './topic-agent-line-parse.js';
/** 下一次新建线的序号（`ts:` 最大值 +1；不复用空号）。 */
export declare function nextTopicLineSeq(lines: readonly TopicLine[]): number;
/** 落库读数。 */
export interface TopicApplyReading {
    readonly action: TopicAction;
    readonly lineId: string | null;
    readonly lineName: string | null;
    readonly renamedFrom: string | null;
    readonly renamedTo: string | null;
    readonly entries: number;
    readonly hits: number;
    /** 〔H286〕岔口指针（`deprecated`：H291 起落库恒为 null；旧数据里仍可能有） */
    readonly branchFrom: TopicLineRef | null;
    /** 〔H286〕汇合指针（`deprecated`：H291 起落库恒为 null；旧数据里仍可能有） */
    readonly mergeFrom: readonly TopicLineRef[] | null;
    /** 〔H291〕接已有：本次承接的那一段事件在该线上的编号（其余动作为 null）。 */
    readonly afterEventId: string | null;
}
/** 一个对话段归并后的落库结果（`lines` 是新数组，入参不动）。 */
export interface TopicApplyResult {
    readonly lines: readonly TopicLine[];
    readonly reading: TopicApplyReading;
}
/**
 * **落库**：merge（追加 entry，可选改名；记 `afterEventId` 作读数）／new（建 `ts:` 线）／drop（不动线，记 why）。
 * @deprecated〔H303〕v9 链已从产品路径摘掉（改用文件末尾的 v19 整理链 `tidySegment`）；保留本件只为回退，产品不再调用。
 *
 * 〔H291〕branch／join 停止产出 ⇒ 本函数不再有这两条落库路径：旧数据里带指针的线仍可被 `traceLine` 读，
 * 新线只会走 merge／new／drop 三条；手搓一个 branch／join 进来直接抛（不静默落到别的路径上）。
 * 不做字面相似度、不回改历史 entry、不改写 nameHistory、不动旧线的指针。
 */
export declare function applyTopicAction(lines: readonly TopicLine[], segment: Pick<TopicSegment, 'eventId'>, action: NormalizedTopicAction, at: number): TopicApplyResult;
