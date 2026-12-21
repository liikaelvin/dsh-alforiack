/**
 * core/memory/topic-agent-line-parse.ts —— 解析：v9 一行 JSON 的解析与动作／字段同义词归一（含停止产出的读数常量）。
 */
import { type TopicLineRef } from './topic-agent-line.js';
/**
 * 动作的内部口径。
 * 〔H291〕模型产出三种：`merge`（接已有）／`new`（开新线）／`drop`（不落线）。
 * `branch`（分岔）／`join`（合并）**停止产出**：仍在联合类型里，因为旧数据里带 `branchFrom`／`mergeFrom`
 * 指针的线仍要被 `traceLine`／`normalizeLines` 认出来；校验 ① 已不再收这两个动作。
 */
export type TopicAction = 'merge' | 'new' | 'drop' | 'branch' | 'join';
/** 模型可以产出的动作（① 只认这三个）。 */
export declare const TOPIC_PRODUCIBLE_ACTIONS: readonly TopicAction[];
/** 通过校验后的规范化动作（字段齐、类型对）。 */
export interface NormalizedTopicAction {
    readonly action: TopicAction;
    readonly topicId: string | null;
    readonly topicName: string | null;
    readonly summary: string;
    readonly renameTo: string | null;
    readonly renameWhy: string | null;
    readonly why: string | null;
    /** 〔H291〕接已有：承接的那一段事件在该线上的编号（必填，② 拦）。 */
    readonly afterEventId: string | null;
    /** 〔H286〕岔口指针（H291 起模型不再产出；旧数据仍可能有）。 */
    readonly branchFrom: TopicLineRef | null;
    /** 〔H286〕汇合指针（H291 起模型不再产出；旧数据仍可能有）。 */
    readonly mergeFrom: readonly TopicLineRef[] | null;
}
/** 单条校验读数。 */
export interface TopicCheckReading {
    /** ①…⑥，与简报逐条对应。 */
    readonly id: '①' | '②' | '③' | '④' | '⑤' | '⑥';
    readonly name: string;
    readonly ok: boolean;
    readonly detail: string;
}
/** 一次云端回复的校验结果（`ok` 时才带 `action`）。 */
export interface TopicActionValidation {
    readonly ok: boolean;
    readonly checks: readonly TopicCheckReading[];
    /** 不通过的具体错误（原样写回下一次提示词）。 */
    readonly errors: readonly string[];
    readonly action: NormalizedTopicAction | null;
}
/**
 * 解析：只认一行 JSON 对象（多行／空／坏 JSON／非对象 ⇒ 直接给解析错误）。
 * @deprecated〔H303〕v9 链已从产品路径摘掉（改用文件末尾的 v19 整理链 `tidySegment`）；保留本件只为回退，产品不再调用。
 */
export type ParsedTopicReply = {
    readonly ok: true;
    readonly raw: Record<string, unknown>;
} | {
    readonly ok: false;
    readonly why: string;
};
export declare function parseTopicReply(raw: string): ParsedTopicReply;
/** ① 认的动作集＝三个（`branch`／`join` 停止产出，见 `TopicAction` 注释）。 */
export declare const ACTIONS: readonly TopicAction[];
/** 停止产出的动作（① 拦下时用这段原文说明：字段保留、停止产出）。 */
export declare const TOPIC_RETIRED_ACTIONS: readonly TopicAction[];
export declare const TOPIC_RETIRED_ACTION_NOTE = "\u5206\u5C94\uFF0F\u5408\u5E76\u5DF2\u505C\u6B62\u4EA7\u51FA\uFF08branchFrom\uFF0FmergeFrom \u5B57\u6BB5\u4FDD\u7559\u5728 schema \u91CC\uFF0C\u6A21\u578B\u4E0D\u518D\u4EA7\u51FA\uFF09";
/** 指针归一：接受 {lineId, afterEntryId}，也接受 {line, after}／{lineId, after} 这类同义写法（都归一成规范键）。 */
export declare function normalizeRef(raw: unknown): TopicLineRef | null;
export declare function normalizeCandidate(candidate: Record<string, unknown>): Record<string, unknown>;
export declare function normalizeRefs(value: unknown): readonly TopicLineRef[] | null;
export declare function isVirtualWord(name: string): boolean;
