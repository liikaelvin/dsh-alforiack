/** 未注册工具的统一拒绝文案（点名已注册的 id，不猜它想干什么）。 */
function unknownToolReason(id, ids) {
    const known = ids.length === 0 ? '（注册表是空的）' : ids.join('／');
    return `不认识这个工具「${id}」（已注册：${known}）；未注册的工具不执行，也不拿别的工具顶替`;
}
/** 造注册表：条目按传入顺序进 `specs()`；`promptLines()` 按 `promptOrder` 稳定排序。 */
/**
 * **线名**（发给模型的那个名字）：只许 `^[a-zA-Z0-9_-]+$`。
 *
 * 〔2026-12-09 事故〕改前直接把内部 id（`memory.recall`／`cognition.read`／`diary.read`）发给模型，
 * DeepSeek 回 400：`Invalid 'tools[1].function.name': string does not match pattern '^[a-zA-Z0-9_-]+$'`
 * ⇒ 每一轮的工具决策整条失败（`[tool-action] 调用 0 条`），**四件工具从来没被真正调用过**。
 * 现在线名＝点换下划线；解析时两种写法都认，内部 id 与提示词文案不动。
 */
export const wireNameOf = (id) => id.replace(/\./gu, '_');
/** 注册表（缺省实现）里的名字归一：线名也能落到同一个条目。 */
const canonicalNameOf = (name, ids) => {
    if (ids.includes(name))
        return name;
    const dotted = name.replace(/_/gu, '.');
    return ids.includes(dotted) ? dotted : name;
};
export function createToolRegistry(defs) {
    const byId = new Map(defs.map((def) => [def.id, def]));
    const ids = Object.freeze(defs.map((def) => def.id));
    /* 发给模型的 spec 一律用**线名**（见 `wireNameOf`）：内部 id 带点号，OpenAI 兼容端点拒收。 */
    const specs = Object.freeze(defs.map((def) => ({
        ...def.schema,
        function: { ...def.schema.function, name: wireNameOf(def.id) },
    })));
    const promptLines = Object.freeze([...defs]
        .sort((left, right) => (left.promptOrder ?? 0) - (right.promptOrder ?? 0))
        .map((def) => def.promptLine));
    const executeOne = (call, context) => {
        const def = byId.get(canonicalNameOf(call.tool, ids));
        if (def === undefined)
            return { ok: false, tool: call.tool, reason: unknownToolReason(call.tool, ids), result: null };
        try {
            return def.execute(call, context);
        }
        catch (error) {
            const message = error instanceof Error ? `${error.name}：${error.message}` : String(error);
            return { ok: false, tool: call.tool, reason: `执行「${call.tool}」时抛异常：${message}`, result: null };
        }
    };
    return {
        specs: () => specs,
        promptLines: () => promptLines,
        has: (id) => byId.has(id),
        ids: () => ids,
        executeOne,
        executeMany: (calls, context) => calls.map((call) => executeOne(call, context)),
    };
}
/**
 * 把注册表接成 `core/tool-steps.ts` 的执行器。
 *
 * `specs` 逐字来自注册表；`execute` 只做「解析参数 → 按 id 分派」。这段是**唯一**把
 * `tool_calls` 翻成工具执行的地方——循环（`withToolSteps`）不认识任何工具名。
 */
export function toolStepExecutorOf(registry, context) {
    const receiptBudget = context.retrieval?.receiptBudget;
    return {
        specs: registry.specs(),
        ...(receiptBudget === undefined ? {} : { budget: () => ({ remainingChars: receiptBudget.remaining(), exhausted: receiptBudget.exhausted() }) }),
        execute: (calls) => calls.map((call) => {
            let args = {};
            try {
                const parsed = call.arguments === '' ? {} : JSON.parse(call.arguments);
                if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed))
                    args = parsed;
            }
            catch {
                return { id: call.id, name: call.name, ok: false, content: '参数不是合法 JSON，没有执行。' };
            }
            const result = registry.executeOne({ tool: call.name, args }, context);
            const exhausted = result.result?.['budgetExhausted'] === true;
            if (result.content !== undefined)
                return { id: call.id, name: call.name, ok: result.ok, content: result.content, ...(exhausted ? { budgetExhausted: true } : {}) };
            return {
                id: call.id,
                name: call.name,
                ok: result.ok,
                content: result.ok ? `已执行 ${call.name}：${JSON.stringify(result.result)}` : `没做成：${result.reason ?? '未知原因'}`,
                ...(exhausted ? { budgetExhausted: true } : {}),
            };
        }),
    };
}
//# sourceMappingURL=registry.js.map