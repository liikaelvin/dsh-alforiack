/**
 * core/memory/topic-agent-line-merge.ts —— 归并 loop：v9 逐段调云端 → 校验 → 重试（≤2 次）→ 落库／pending。
 */
import type { TopicLineMergeRequest, TopicLineMergeResult } from './topic-agent-line-merge-types.js';
/**
 * **归并 loop**：逐段取料 → 调云端 → 校验 → 通过落库；不通过带具体错误重下（≤2 次）→ 仍失败进 `pending`。
 * @deprecated〔H303〕v9 链已从产品路径摘掉（改用文件末尾的 v19 整理链 `tidySegment`）；保留本件只为回退，产品不再调用。
 *
 * 一次调用只处理 1 个对话段；模型只读「当前话题库」，所以先后顺序会影响结果（这是线的本质，不做全局重排）。
 */
export declare function mergeTopicLines(request: TopicLineMergeRequest): Promise<TopicLineMergeResult>;
