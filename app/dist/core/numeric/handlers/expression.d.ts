import type { HandlerContext, HandlerOutput, RegisteredModule } from '../../main.js';
import type { SignalId } from '../../events.js';
/** 模块 id＝它的缓存片区名。 */
export declare const EXPRESSION_MODULE_ID = "expression";
/** 只监听段 11（`PIPE_SEGMENTS` 的「表达」）。 */
export declare const EXPRESSION_SIGNALS: readonly SignalId[];
/** 表达：上游取值 → 六维 → 渲染形态。 */
export declare function handleExpression(context: HandlerContext): Promise<HandlerOutput>;
/** 契约（`requires`／`provides` 是结构标签；值域归 A1）。 */
export declare const expressionModule: RegisteredModule;
