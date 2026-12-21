import { PRODUCT_TOOL_REGISTRY } from '../core/tools/product-registry.js';
/** 行动步骤的提示词（**短**：只讲「你是行动器、需要就调工具、不要说话」）。 */
const ACTION_SYSTEM = [
    '你是「行动器」，不是角色。你只决定**要不要调用工具**，不说话。',
    `工具是注册表里的固定四件：${PRODUCT_TOOL_REGISTRY.ids().join('／')}。细目：`,
    PRODUCT_TOOL_REGISTRY.promptLines().join('\n\n'),
    '- 用户让你记一件事／写便签／提醒你 → 先调 edit_cognition（type=note, action=list）看一眼便签里有没有同样的内容；没有才 write（text=那条内容）',
    '- **同一条不要写两遍**：便签里已经有的，就不要再 write 一次',
    '- 要改／删／置顶已有便签 → 先 edit_cognition（type=note, action=list）拿 id，再 edit／delete／pin',
    '- 用户给你取名字／改名 → edit_cognition（type=self, action=write, text="我叫那个名字"）',
    '- 只是想聊天、没有要记的东西 → **什么都不要调用**',
].join('\n');
/** 跑一次行动步骤（**不抛**：失败只进读数）。 */
export async function runToolAction(input) {
    const calls = [];
    try {
        await input.llm.complete({
            system: ACTION_SYSTEM,
            messages: [{ role: 'user', content: input.sentence }],
            deadline: { __kind: 'timestamp', epochSeconds: input.at + 60 },
            tools: PRODUCT_TOOL_REGISTRY.specs(),
            onToolCalls: (got) => { calls.push(...got); },
        });
    }
    catch (error) {
        return { ran: true, calls: 0, results: [], gap: `行动步骤没跑成：${error instanceof Error ? error.message : String(error)}` };
    }
    if (calls.length === 0)
        return { ran: true, calls: 0, results: [], gap: null };
    const results = [];
    for (const call of calls) {
        let args = {};
        try {
            const parsed = call.arguments === '' ? {} : JSON.parse(call.arguments);
            if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed))
                args = parsed;
        }
        catch {
            results.push({ ok: false, tool: call.name, reason: `参数不是合法 JSON：${call.arguments.slice(0, 80)}`, result: null });
            continue;
        }
        results.push(PRODUCT_TOOL_REGISTRY.executeOne({ tool: call.name, args }, input.context));
    }
    return { ran: true, calls: calls.length, results, gap: null };
}
//# sourceMappingURL=tool-action.js.map