import type { HandlerContext, HandlerOutput, RegisteredModule } from '../../main.js';
import type { SignalId } from '../../events.js';
/** 模块 id＝它的缓存片区名。 */
export declare const DIARY_MODULE_ID = "diary";
/** 只监听段 13（`PIPE_SEGMENTS` 的「日记」）。 */
export declare const DIARY_SIGNALS: readonly SignalId[];
/** 日记：模型原文 → 判定 ＋ 摘要（**不写盘**：写交持久层）。 */
export declare function handleDiary(context: HandlerContext): Promise<HandlerOutput>;
/** 契约（`requires`／`provides` 是结构标签；值域归 A1）。 */
export declare const diaryModule: RegisteredModule;
