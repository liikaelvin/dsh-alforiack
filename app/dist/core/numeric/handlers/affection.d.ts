import type { HandlerContext, HandlerOutput, RegisteredModule } from '../../main.js';
import type { SignalId } from '../../events.js';
/** 模块 id＝它的缓存片区名。 */
export declare const AFFECTION_MODULE_ID = "affection";
/** 只监听段 7（`PIPE_SEGMENTS` 的「感情」）。 */
export declare const AFFECTION_SIGNALS: readonly SignalId[];
/** 感情：情绪出口 → 冲击 → 六维一步。 */
export declare function handleAffection(context: HandlerContext): Promise<HandlerOutput>;
/** 契约（`requires`／`provides` 是结构标签；值域归 A1）。 */
export declare const affectionModule: RegisteredModule;
