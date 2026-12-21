/**
 * core/charter/registry.ts —— 〔B0〕**能力表：capability → handler**（纯内存，零 I/O）
 *
 * ## 出处
 * `docs/plan-memory-v2-mainline.md`：
 * - §四「章程调**能力**，不调**模块名**：`memory.pack`／`memory.tidy`／`memory.merge`；
 *   新库实现同一能力，换模块不换调度器」；
 * - §十 B0「模块接口：registry capability -> handler」。
 *
 * ## 三句话
 * 1. 章程只写能力名（字符串）；注册表是**唯一**把名字落到实现的地方。
 * 2. 同一能力注册两次 ⇒ 抛（不静默覆盖，免得两个模块抢一步）。
 * 3. 要能力时拿不到 ⇒ 抛并**点名**该能力 ＋ 已注册清单（fail closed）。
 *
 * 本件不认任何具体能力、不知道业务、不读盘；能力由各批的 wire 注册（B1+）。
 */
const assertCapabilityName = (capability) => {
    if (typeof capability !== 'string' || capability.trim() === '') {
        throw new Error(`[charter] 能力名须为非空字符串（形如 'memory.pack'；拿到 ${JSON.stringify(capability)}）`);
    }
    return capability;
};
/** 建一张空能力表。 */
export function createCapabilityRegistry() {
    const handlers = new Map();
    const registry = {
        get size() {
            return handlers.size;
        },
        register(capability, handler) {
            const name = assertCapabilityName(capability);
            if (typeof handler !== 'function') {
                throw new Error(`[charter] 能力 '${name}' 的 handler 须为函数（拿到 ${typeof handler}）`);
            }
            if (handlers.has(name))
                throw new Error(`[charter] 能力 '${name}' 已注册过（不静默覆盖：两个模块不许抢一步）`);
            handlers.set(name, handler);
            return registry;
        },
        has(capability) {
            return handlers.has(capability);
        },
        names() {
            return Object.freeze([...handlers.keys()]);
        },
        handlerOf(capability) {
            const handler = handlers.get(capability);
            if (handler === undefined) {
                const registered = handlers.size === 0 ? '（无）' : [...handlers.keys()].join('、');
                throw new Error(`[charter] 能力 '${capability}' 没有注册（已注册：${registered}）⇒ 拒绝执行，不猜实现。`);
            }
            return handler;
        },
    };
    return registry;
}
//# sourceMappingURL=registry.js.map