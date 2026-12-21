import { carrierOfSignal } from './main-trigger-signals.js';
/** 交接面的命名空间（只有这两类是「装配方必须接通」的；其余不判，理由见上方 A4 段落）。 */
const HANDOFF_NAMESPACES = ['cache', 'emit'];
/** 条目的命名空间（`cache:x` ⇒ `'cache'`；没有冒号 ⇒ `null`）。 */
function namespaceOf(item) {
    const at = item.indexOf(':');
    if (at <= 0)
        return null;
    return item.slice(0, at);
}
/** `cache:<owner>`／`cache:<owner>.<field>` ⇒ `<owner>`（片区写手＝模块 id）。 */
function cacheOwnerOf(item) {
    const rest = item.slice('cache:'.length);
    const dot = rest.indexOf('.');
    return (dot < 0 ? rest : rest.slice(0, dot)).trim();
}
/** 谁提供这一条（`cache:` 认「片区写手 id」与逐字声明；`emit:` 只认逐字声明）。没有 ⇒ `null`。 */
function providerOfAssembly(modules, item) {
    const declarer = modules.find((module) => module.provides.includes(item));
    if (declarer !== undefined)
        return declarer.id;
    if (namespaceOf(item) === 'cache') {
        // 片区级 `cache:<owner>`：写手就是 id 为 `<owner>` 的模块（片区只能由它自己写，见 `patch.owner` 校验）。
        // **字段级 `cache:<owner>.<field>` 不认「id 撞上就算」**：模块还在、但没在 provides 里声明这一格
        // ⇒ 消费者照样没人供（A4 负控「删掉一条 provides」必须真红，靠的就是这一条）。
        const rest = item.slice('cache:'.length);
        if (!rest.includes('.')) {
            const writer = modules.find((module) => module.id === rest.trim());
            if (writer !== undefined)
                return writer.id;
        }
    }
    return null;
}
/**
 * **装配自检**（纯函数：不读盘、不读钟、不抛）。逐条算出缺口，由 `assertAssembly` 决定拒启。
 * 输入只三样：已登记模块的声明面、runner 表、runner 键表（键表由调用方给 `JOB_RUNNER_KEYS`，本函数不自立）。
 */
export function checkAssembly(input) {
    const modules = input.modules;
    const gaps = [];
    const addressedRequires = [];
    const addressedProvides = [];
    const unaddressed = [];
    const terminal = [];
    const regionTerminal = [];
    const fieldTerminal = [];
    checkRequires(modules, gaps, addressedRequires, unaddressed);
    checkProvides(modules, gaps, addressedProvides, unaddressed, terminal, regionTerminal, fieldTerminal);
    const runners = checkRunnerSlots(input, gaps);
    return {
        modules: modules.map((module) => module.id),
        handoff: { requires: addressedRequires, provides: addressedProvides, unaddressed },
        terminal,
        regionTerminal,
        fieldTerminal,
        runners,
        gaps,
    };
}
/** 第 1 格：requires 有提供者（`cache:`／`emit:` 两个命名空间；其余只记 unaddressed，不拒启）。 */
function checkRequires(modules, gaps, addressedRequires, unaddressed) {
    for (const module of modules) {
        for (const item of module.requires) {
            const space = namespaceOf(item);
            if (space === null || !HANDOFF_NAMESPACES.includes(space)) {
                unaddressed.push({ module: module.id, item });
                continue;
            }
            addressedRequires.push(item);
            if (providerOfAssembly(modules, item) === null) {
                gaps.push({
                    kind: 'require-unprovided',
                    owner: module.id,
                    item,
                    detail: space === 'cache'
                        ? `没有任何已登记模块写片区「${cacheOwnerOf(item)}」，也没人逐字声明提供它`
                        : '没有任何已登记模块在 provides 里声明产出它',
                });
            }
        }
    }
}
/** 第 2 格：provides 有人消费（从产出方看同一条边；`cache:` 分片区级／字段级两级读者）。 */
function checkProvides(modules, gaps, addressedProvides, unaddressed, terminal, regionTerminal, fieldTerminal) {
    for (const module of modules) {
        for (const item of module.provides) {
            const space = namespaceOf(item);
            if (space === null || !HANDOFF_NAMESPACES.includes(space)) {
                unaddressed.push({ module: module.id, item });
                continue;
            }
            addressedProvides.push(item);
            if (space === 'cache') {
                const owner = cacheOwnerOf(item);
                // 〔H51〕两级读者分开算，**不互相顶替**：
                //   整片区条目 `cache:<owner>`（无 `.`）只认整片区读者；字段条目 `cache:<owner>.<field>` 只认逐字读者。
                const regionItem = !item.slice('cache:'.length).includes('.');
                const exactReaders = modules.filter((other) => other.id !== module.id && other.requires.includes(item));
                const regionReaders = modules.filter((other) => other.id !== module.id && other.requires.includes(`cache:${owner}`));
                const consumed = regionItem ? regionReaders.length > 0 : exactReaders.length > 0;
                if (consumed)
                    continue;
                const row = { module: module.id, item };
                terminal.push(row);
                // 整片区条目：整片区没人读 ⇒ 片区级；字段条目：整片区有读者 ⇒ 字段级，否则仍是片区级。
                if (regionItem || regionReaders.length === 0)
                    regionTerminal.push(row);
                else
                    fieldTerminal.push(row);
                continue;
            }
            const name = item.slice('emit:'.length).trim();
            let carrier = null;
            try {
                carrier = carrierOfSignal(name);
            }
            catch {
                carrier = null;
            }
            if (carrier === null) {
                gaps.push({ kind: 'provide-unconsumed', owner: module.id, item, detail: '产出的名字既不是 SIGNAL_IDS 也不是 TRIGGER_SIGNAL_IDS 里的信号 ⇒ 无处可听' });
                continue;
            }
            const listeners = modules.filter((other) => other.carriers.includes(carrier));
            if (listeners.length === 0) {
                gaps.push({ kind: 'provide-unconsumed', owner: module.id, item, detail: `承载信号「${carrier}」上没挂任何模块 ⇒ 排出去没人接` });
            }
        }
    }
}
/** 第 3 格：每个 runner 非空（键表由调用方给；本函数不自立清单）。 */
function checkRunnerSlots(input, gaps) {
    const expected = [...input.runnerKeys];
    const present = expected.filter((key) => typeof input.runners[key] === 'function');
    const missing = expected.filter((key) => input.runners[key] === undefined);
    const notFunction = expected.filter((key) => input.runners[key] !== undefined && typeof input.runners[key] !== 'function');
    const unlisted = Object.keys(input.runners).filter((key) => !expected.includes(key));
    for (const key of missing) {
        gaps.push({ kind: 'runner-empty', owner: key, item: key, detail: '没注入执行体（这个键在 JOB_RUNNER_KEYS 里；缺 ⇒ 该作业到期恒 unrun，永远不跑）' });
    }
    for (const key of notFunction) {
        gaps.push({ kind: 'runner-empty', owner: key, item: key, detail: `给的不是函数（${typeof input.runners[key]}）⇒ 与没给同效` });
    }
    return { expected, present, missing, notFunction, unlisted };
}
/** 读数非空 ⇒ **拒启**并逐条点名（`Error` 一次带全，不逐条抛、不只报第一条）。 */
export function assertAssembly(report, where) {
    if (report.gaps.length === 0)
        return;
    const lines = report.gaps.map((gap) => {
        if (gap.kind === 'require-unprovided')
            return `  · requires 无提供者：模块「${gap.owner}」要「${gap.item}」——${gap.detail}`;
        if (gap.kind === 'provide-unconsumed')
            return `  · provides 无人消费：模块「${gap.owner}」产出「${gap.item}」——${gap.detail}`;
        return `  · runner 空：键「${gap.item}」——${gap.detail}`;
    });
    throw new Error(`[main] 装配自检不通过：${where} **拒绝启动**（缺 ${String(report.gaps.length)} 项，不是警告）\n${lines.join('\n')}`);
}
//# sourceMappingURL=main-assembly.js.map