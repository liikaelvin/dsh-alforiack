/**
 * core/memory/topic-agent-line-prompt.ts —— 提示词：v9 规则正文的取料（markdown 取段／文件定位／按进程缓存）与输入拼装。
 */
import type { ThemeContext } from './theme-of-event.js';
import { type TopicLibraryRow } from './topic-agent-line.js';
/** 提示词正文的数据件路径（单一事实源；相对仓根）。 */
export declare const TOPIC_AGENT_PROMPT_PATH = "prompts/topic-merge.v8.md";
/** 正文所在小节标题（该小节下第一个围栏块＝提示词正文，逐字取用、不加工）。 */
export declare const TOPIC_AGENT_PROMPT_SECTION = "## \u4E00\u3001\u63D0\u793A\u8BCD\u6B63\u6587";
/** 从 markdown 取「## 一、提示词正文」小节下的第一个围栏块正文（缺件／空正文一律抛）。 */
export declare function extractPromptBody(markdown: string): string;
/** 提示词文件绝对路径：从 cwd 起向上找 ≤4 层（跟仓根相对路径约定走）；找不到就抛并列出试过的路径。 */
export declare function topicMergePromptFile(): string;
/**
 * 读 v9 提示词规则正文（首次读盘后按进程缓存；正文是发布的规则，不是热配置）。
 * @deprecated〔H303〕v9 链已从产品路径摘掉（改用文件末尾的 v19 整理链 `tidySegment`）；保留本件只为回退，产品不再调用。
 */
export declare function loadTopicMergePrompt(): string;
/**
 * 云端提示词 ＝ **规则正文（`prompts/topic-merge.v1.md` 逐字）** ＋ 本次输入（甲：话题线清单／乙：对话段原文）。
 * @deprecated〔H303〕v9 链已从产品路径摘掉（改用文件末尾的 v19 整理链 `tidySegment`）；保留本件只为回退，产品不再调用。
 *
 * `retryErrors` 非空时，把上一次的不通过原因原样写回（带具体错误重下）。
 * 规则文字只住在那份 markdown 里；本函数只拼输入，不再复述任何判定规则。
 */
export declare function buildTopicPrompt(eventId: string, context: ThemeContext, rows: readonly TopicLibraryRow[], retryErrors?: readonly string[], daypartKey?: string): string;
