/**
 * core/tools/model-tools.ts —— **角色主模型的工具直通车**（先读后写；只给字段/动作/内容）
 *
 * ## 所有者口径（2026-12-04，逐字）
 * 「负责角色的主模型。用工具。工具要做成直通车的方式，模型先读后写（必须先读！），
 *   工具调用模型只需要给出字段，动作，内容。」
 * 「模型能改变的是自己的主观认知，自己的日记，便签。改不了记忆。」
 *
 * ## 这一件的边界
 * - **纯调度**：不读写文件、不取时钟；时间 `at` 与四个动作的落地口都由调用方注入
 *   （`ToolDeps`）。文件怎么写归 `core/persist/store.ts` 的写入口，本件不碰 fs。
 * - **权限在工具表本身**：这里只有便签/认知这四个名字；**没有记忆工具**——
 *   所以「模型改不了记忆」不是运行时判断，是**根本没有那条路**。
 * - **先读后写**：`edit`/`delete`/`pin` 执行前必须先在 port 里读到目标条目；
 *   读不到 ⇒ 拒绝（点名「先读再写」），不做「猜一个 id 直接改」。
 *
 * ## 模型怎么表达一次调用
 * 回复里放一段标签围起来的 JSON（其余文字照常当她的话）：
 *
 * ```
 * [[tool]]{"tool":"note_write","args":{"text":"他说喜欢下雨。"}}[[/tool]]
 * ```
 *
 * 解析只认这一种形状：不是合法 JSON／不是已知工具／缺必填字段 ⇒ 逐条进 `rejected`，
 * 不猜、不降级、不把原文当调用。
 */
/**
 * `edit_cognition` 执行器**自己认的名字**（不是产品工具清单）。
 *
 * 产品工具清单＝`core/tools/product-registry.ts:PRODUCT_TOOL_REGISTRY`（四条固定成员）；
 * 注册表按 id 分派，只有 `edit_cognition` 会走到本件，所以这里仍只收这一个名字。
 */
export const MODEL_TOOL_NAMES = ['edit_cognition'];
export const isModelToolName = (value) => typeof value === 'string' && MODEL_TOOL_NAMES.includes(value);
const TOOL_BLOCK = /\[\[tool\]\]([\s\S]*?)\[\[\/tool\]\]/gu;
/** 从她的回复里抠出工具块；**其余文字不动**（那是她要说的话）。 */
export function parseToolCalls(reply) {
    const calls = [];
    const rejected = [];
    for (const match of reply.matchAll(TOOL_BLOCK)) {
        const raw = (match[1] ?? '').trim();
        if (raw === '') {
            rejected.push('空的工具块');
            continue;
        }
        let parsed;
        try {
            parsed = JSON.parse(raw);
        }
        catch {
            rejected.push(`工具块不是合法 JSON：${raw.slice(0, 80)}`);
            continue;
        }
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
            rejected.push(`工具块不是对象：${raw.slice(0, 80)}`);
            continue;
        }
        const record = parsed;
        const tool = typeof record['tool'] === 'string' ? record['tool'].trim() : '';
        const args = typeof record['args'] === 'object' && record['args'] !== null && !Array.isArray(record['args'])
            ? record['args']
            : {};
        if (tool === '') {
            rejected.push('工具块缺 tool');
            continue;
        }
        calls.push({ tool, args });
    }
    return { calls, rejected };
}
/** 她把话说出口之后，工具块要从「说出来的话」里去掉（不让她自己念 JSON）。 */
export function stripToolBlocks(reply) {
    /* 工具块整行拿掉后不留下空行：连续空行压成一个，首尾空白去掉 */
    return reply.replace(TOOL_BLOCK, '').replace(/[ \t]+\n/gu, '\n').replace(/\n{2,}/gu, '\n').trim();
}
/** 认知槽位（只有这两个可改；`world` 不在表里）。 */
export const COGNITION_SLOTS = [
    'self', 'user', 'relation',
    'self_preference', 'self_habit', 'user_preference', 'user_habit',
    'appearance',
];
const textOf = (value) => (typeof value === 'string' ? value.trim() : '');
const idOfArg = (args) => textOf(args['id']);
/**
 * **可改的类型**（所有者 2026-12-05：工具收敛成一个 `edit_cognition`，改哪一栏走参数）。
 *
 * - `note`：便签（她自己的东西）；
 * - `diary`：她的日记本（只写；读走检索/涌现）；
 * - `self`：她对自己的看法（含名字、喜好、怕什么）；
 * - `user`：她对对方的看法。
 *
 * **`memory` 不在表里** —— 改不了记忆是「没有这一格」，不是运行时判断。
 */
export const EDIT_COGNITION_TYPES = [
    'note', 'diary', 'self', 'user', 'relation',
    /* 行为习惯拆成四类（所有者 2026-12-05）：你的喜好／你的习惯／他的喜好／他的习惯 */
    'self_preference', 'self_habit', 'user_preference', 'user_habit',
    /* 可改的外貌（外观、穿着、发型…）；生理结构外貌在 `identity.json` 里，不可改、不在这里 */
    'appearance',
    /* 〔2026-12-09〕**名字**：结构化的一格。她同意改名时用它写一次 ⇒ 提示词的名字立刻同步。 */
    'name',
];
/** 每种类型允许的动作（权限表：越权动作直接拒，不猜）。 */
const ALLOWED_ACTIONS = {
    note: ['list', 'write', 'edit', 'delete', 'pin'],
    diary: ['write'],
    self: ['list', 'write', 'edit', 'delete'],
    user: ['list', 'write', 'edit', 'delete'],
    /* 关系状态：**经过双方认同**的那一层（不是社会身份，也不是谁单方面认的）。
     * 只收 list／write／edit／delete——关系不是便签，不给 pin。 */
    relation: ['list', 'write', 'edit', 'delete'],
    self_preference: ['list', 'write', 'edit', 'delete'],
    self_habit: ['list', 'write', 'edit', 'delete'],
    user_preference: ['list', 'write', 'edit', 'delete'],
    user_habit: ['list', 'write', 'edit', 'delete'],
    appearance: ['list', 'write', 'edit', 'delete'],
    name: ['write', 'delete'],
};
/**
 * 执行一次工具调用。
 *
 * 顺序固定：**认不认这个工具 → 类型/动作在不在权限表 → 参数够不够 → 先读 → 再写**。
 * 任一步不过 ⇒ `ok:false` 与原因；「先读再写」在这里是硬性的（读不到目标就不动）。
 */
/**
 * 〔2026-12-09〕`edit_cognition type=name` 的执行体（抽出来只为把 `executeTool` 的长处留在棘轮线内）。
 * 结构化的一格：写 ⇒ `writeName(新名)`（`self` 里 `name:<新名>`，提示词下一轮就用它）；删 ⇒ 清掉回建档名。
 */
function editNameOf(call, text, action, deps) {
    const refuse = (reason) => ({ ok: false, tool: call.tool, reason, result: null });
    if (deps.cognition.writeName === undefined)
        return refuse('认知端口没接 writeName ⇒ 这个名字改不了');
    if (action === 'delete') {
        const cleared = deps.cognition.writeName('');
        return cleared.ok ? { ok: true, tool: call.tool, reason: null, result: { type: 'name', action } } : refuse(cleared.reason ?? '清名字被拒');
    }
    if (text === '')
        return refuse('type=name 缺 text（新名字）');
    const done = deps.cognition.writeName(text);
    return done.ok ? { ok: true, tool: call.tool, reason: null, result: { type: 'name', action, name: text } } : refuse(done.reason ?? '改名字被拒');
}
export function executeTool(call, deps) {
    const refuse = (reason) => ({ ok: false, tool: call.tool, reason, result: null });
    if (!isModelToolName(call.tool)) {
        return refuse(`不认识这个工具「${call.tool}」（只有一个：edit_cognition；记忆不在其中）`);
    }
    const args = call.args;
    const type = textOf(args['type']), action = textOf(args['action']);
    if (!EDIT_COGNITION_TYPES.includes(type)) {
        return refuse(`type「${type}」不在可改范围（只收 ${EDIT_COGNITION_TYPES.join('／')}；记忆不在其中）`);
    }
    const allowed = ALLOWED_ACTIONS[type];
    if (!allowed.includes(action)) {
        return refuse(`type=${type} 不允许 action=${action}（允许 ${allowed.join('／')}）`);
    }
    if (type === 'name')
        return editNameOf(call, textOf(args['text']).replace(/^我叫/u, '').trim(), action, deps);
    /* 日记：只写（读走检索/涌现） */
    if (type === 'diary') {
        const text = textOf(args['text']);
        if (text === '')
            return refuse('type=diary 缺 text');
        const done = deps.diary.write(text);
        if (!done.ok)
            return refuse(done.reason ?? '写日记被拒');
        return { ok: true, tool: call.tool, reason: null, result: { type, action, file: done.file ?? null } };
    }
    /* 自我认知／对方侧写：list/write/edit/delete（edit/delete 先读） */
    /* 认知层的类（self／user／relation／你的喜好习惯／他的喜好习惯／可改外貌）：同一套先读后写。 */
    if (COGNITION_SLOTS.includes(type)) {
        const slot = type;
        if (action === 'list') {
            const rows = deps.cognition.list(slot).map((row) => ({
                id: typeof row['id'] === 'string' ? row['id'] : '',
                text: typeof row['text'] === 'string' ? row['text'] : '',
            }));
            return { ok: true, tool: call.tool, reason: null, result: { type, action, rows } };
        }
        if (action === 'write') {
            const text = textOf(args['text']);
            if (text === '')
                return refuse(`type=${type} action=write 缺 text`);
            const done = deps.cognition.write(slot, text);
            if (!done.ok)
                return refuse(done.reason ?? '写认知被拒');
            return { ok: true, tool: call.tool, reason: null, result: { type, action, id: done.id ?? null } };
        }
        const targetId = idOfArg(args);
        if (targetId === '')
            return refuse(`type=${type} action=${action} 缺 id`);
        const exists = deps.cognition.list(slot).some((row) => (typeof row['id'] === 'string' ? row['id'] : '') === targetId);
        if (!exists)
            return refuse(`先读再写：${type} 里没有 id 为「${targetId}」的条目`);
        if (action === 'edit') {
            const text = textOf(args['text']);
            if (text === '')
                return refuse(`type=${type} action=edit 缺 text`);
            const done = deps.cognition.edit(slot, targetId, text);
            if (!done.ok)
                return refuse(done.reason ?? '改认知被拒');
            return { ok: true, tool: call.tool, reason: null, result: { type, action, id: targetId } };
        }
        const done = deps.cognition.delete(slot, targetId);
        if (!done.ok)
            return refuse(done.reason ?? '删认知被拒');
        return { ok: true, tool: call.tool, reason: null, result: { type, action, id: targetId } };
    }
    /* 便签：先读那一半（list）与四个写动作 */
    if (action === 'list') {
        const notes = deps.note.list().map((note) => ({
            id: typeof note['id'] === 'string' ? note['id'] : '',
            text: typeof note['text'] === 'string' ? note['text'] : '',
            about: typeof note['about'] === 'string' ? note['about'] : '',
            pinned: note['pinned'] === true,
        }));
        return { ok: true, tool: call.tool, reason: null, result: { type, action, notes } };
    }
    if (action === 'write') {
        const text = textOf(args['text']);
        if (text === '')
            return refuse('type=note action=write 缺 text');
        const about = textOf(args['about']);
        const pinned = args['pinned'] === true;
        const done = deps.note.write({ text, ...(about === '' ? {} : { about }), ...(pinned ? { pinned } : {}) });
        if (!done.ok)
            return refuse(done.reason ?? '写便签被拒');
        return { ok: true, tool: call.tool, reason: null, result: { type, action, id: done.id ?? null } };
    }
    /* edit／delete／pin 都必须**先读**：读不到目标就不动（先读后写是硬规矩） */
    const id = idOfArg(args);
    if (id === '')
        return refuse(`type=note action=${action} 缺 id`);
    const existing = deps.note.read(id);
    if (existing === null)
        return refuse(`先读再写：没有 id 为「${id}」的便签（改／删／置顶前必须先读到它）`);
    if (action === 'edit') {
        const patch = {};
        if (args['text'] !== undefined)
            patch.text = textOf(args['text']);
        if (args['about'] !== undefined)
            patch.about = textOf(args['about']);
        if (args['pinned'] !== undefined)
            patch.pinned = args['pinned'] === true;
        if (Object.keys(patch).length === 0)
            return refuse('action=edit 没有要改的字段');
        const done = deps.note.edit(id, patch);
        if (!done.ok)
            return refuse(done.reason ?? '改便签被拒');
        return { ok: true, tool: call.tool, reason: null, result: { type, action, id } };
    }
    if (action === 'delete') {
        const done = deps.note.delete(id);
        if (!done.ok)
            return refuse(done.reason ?? '删便签被拒');
        return { ok: true, tool: call.tool, reason: null, result: { type, action, id } };
    }
    const done = deps.note.pin(id, args['pinned'] === true);
    if (!done.ok)
        return refuse(done.reason ?? '改置顶被拒');
    return { ok: true, tool: call.tool, reason: null, result: { type, action, id, pinned: args['pinned'] === true } };
}
/** 一批调用：逐个执行，任一失败只影响它自己（结果逐条回）。 */
export function executeTools(calls, deps) {
    return calls.map((call) => executeTool(call, deps));
}
//# sourceMappingURL=model-tools.js.map