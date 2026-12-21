import { isSignalId } from './events.js';
import { createLifecycleModule } from './lifecycle.js';
import { SUPPORT_ACTIONS } from './support-catalog.js';
/**
 * 生产绑定的唯一清单。
 *
 * 〔TASK-SUPPORT-GAPS·H1〕**T2 生命周期模块**是本清单的第一条（也是目前唯一一条）：
 * 它原来在 `main.ts` 里内联 `register`，现在改由扩展点登记；`enabled` 保留 `triggers.lifecycle === false`
 * 的旧语义（关掉就既不登记、也不进 `wiring()`）。
 */
export const SUPPORT_BINDINGS = [
    {
        id: 'S07',
        module: createLifecycleModule(),
        note: 'T2：声明按清单 id 监听（turn.open／turn.close），事件名从 payload.event／trace.trigger 认；只写自己片区、永不 emits。',
        enabled: (options) => options.lifecycle !== false,
    },
];
/** 抛（统一前缀，消息里带条目 id）。 */
function fail(message) {
    throw new Error(`[support] ${message}`);
}
/** 目录索引；重复 id ⇒ 当场抛（不自动去重）。 */
const catalogOf = (entries) => {
    const map = new Map();
    for (const entry of entries) {
        if (map.has(entry.id))
            fail(`目录重复编号「${entry.id}」（一个编号只许一条）`);
        map.set(entry.id, entry);
    }
    return map;
};
/** 绑定索引；未知 id／同 id 两条 ⇒ 当场抛（消息带 id）。 */
const bindingsOf = (bindings, catalog) => {
    const map = new Map();
    for (const binding of bindings) {
        if (!catalog.has(binding.id))
            fail(`条目「${binding.id}」的处理者绑定不在支持库目录里（未知编号，不自动登记）`);
        if (map.has(binding.id))
            fail(`条目「${binding.id}」有两条处理者绑定（一个条目只有一个执行者）`);
        map.set(binding.id, binding);
    }
    return map;
};
/** 模块形状：`handle` 是函数、`on` 非空且每条都在信号清单里（错误带条目 id）。 */
const assertModuleOf = (id, module) => {
    if (typeof module.handle !== 'function')
        fail(`条目「${id}」的处理者缺 handle（契约必须有 handle）`);
    if (!Array.isArray(module.on) || module.on.length === 0)
        fail(`条目「${id}」的处理者 on 为空（至少声明一条信号）`);
    for (const signal of module.on) {
        if (!isSignalId(signal))
            fail(`条目「${id}」的处理者声明了清单外信号「${String(signal)}」（不自动登记）`);
    }
};
/**
 * 按目录登记扩展点处理者（唯一入口；默认目录＝`SUPPORT_ACTIONS`）。
 * 返回**实际登记**的条目 id（顺序＝目录顺序）；空绑定 ⇒ 什么都不登记、返回空表。
 */
export function registerSupportEntries(main, bindings, entries = SUPPORT_ACTIONS, options = {}) {
    const catalog = catalogOf(entries);
    const bound = bindingsOf(bindings, catalog);
    const isOn = (binding) => binding.enabled === undefined || binding.enabled(options);
    const registered = [];
    const active = [];
    for (const entry of entries) {
        const binding = bound.get(entry.id);
        if (entry.extensible !== true) {
            if (binding !== undefined) {
                fail(`条目「${entry.id}」不是扩展点条目（没有 extensible: true）却有处理者绑定（历史动作由 main 内联执行，再登记即双跑）`);
            }
            continue;
        }
        if (binding === undefined)
            fail(`条目「${entry.id}」缺处理者：extensible: true 的条目必须有一条 SupportHandlerBinding`);
        if (!isOn(binding))
            continue;
        assertModuleOf(entry.id, binding.module);
        try {
            main.register(binding.module);
        }
        catch (error) {
            const reason = error instanceof Error ? error.message : String(error);
            fail(`条目「${entry.id}」的处理者登记失败：${reason}`);
        }
        registered.push(entry.id);
        active.push(binding);
    }
    return { registered, active };
}
//# sourceMappingURL=support-dispatch.js.map