/**
 * adapters/ui-api-wired-self-act.ts —— 自主行动（`triggers.selfAct`）的装配：三样输入各回真来源。
 *
 * 从 `ui-api-wired.ts` 按职责拆出：数据件读取、同话题窗三步取数、张力键指认与 `buildSelfActWiring`；
 * 判定与错误文案逐字未改（本件只搬装配，不新造数值）。
 */
import { readFileSync } from 'node:fs';
import { LIFECYCLE_PARAMS_FILE } from '../core/hibernate.js';
import { SNAPSHOT_FILE, readSnapshotRaw } from '../core/snapshot.js';
import { readDerivedSnapshot } from '../core/derive/derived-read.js';
import { selfActConfigOf } from '../core/self-act.js';
import { PROACTIVE_CONFIG_FILE, PROACTIVE_MEMORY_FILE, proactiveAxesOfSnapshot, readMemoryRows } from './proactive-refresh.js';
import { rateMemoryOf } from './idle-wire.js';
export const isPlainObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
/** 读一份数据件（缺／坏 JSON ⇒ 抛，不静默当空）。 */
export const readDataFile = (file) => {
    let text;
    try {
        text = readFileSync(file, 'utf8').replace(/^\uFEFF/u, '');
    }
    catch (error) {
        throw new Error(`自主行动装配读不了数据件（${file}）：${error.message}`);
    }
    try {
        const parsed = JSON.parse(text);
        if (!isPlainObject(parsed))
            throw new Error('不是 JSON 对象');
        return parsed;
    }
    catch (error) {
        throw new Error(`自主行动装配读到坏数据件（${file}）：${error.message}`);
    }
};
/** 数据件的两种写法（裸数／`{value, source|gap}` 信封）⇒ 取数（缺 ⇒ `undefined`，不补）。 */
const unwrapValue = (raw) => (isPlainObject(raw) ? raw['value'] : raw);
/**
 * 矛盾张力取哪个派生键：`core/self-act.ts` 明写「两种拼写都在仓里出现过」
 * （`compile/derived-current.ts` 用 `emo_ambivalence`，盘上断面用 `ambivalence`）⇒ 按**断面里实际有的那个**指认，
 * 两个都没有 ⇒ 抛（不猜键名、不以 0 顶）。
 */
const TENSION_DERIVED_KEYS = ['emo_ambivalence', 'ambivalence'];
function tensionDerivedKeyOf(snapshotFile) {
    const read = readDerivedSnapshot(snapshotFile);
    const derived = read.snapshot.character['derived'];
    if (!isPlainObject(derived)) {
        throw new Error(`断面 ${snapshotFile} 的 character.derived 读不到（矛盾张力要从它取；不以 0 顶、不猜键名）`);
    }
    const key = TENSION_DERIVED_KEYS.find((name) => typeof derived[name] === 'number');
    if (key === undefined) {
        throw new Error(`断面 ${snapshotFile} 的 character.derived 里没有 ${TENSION_DERIVED_KEYS.join('／')} 任一个（实有键：${Object.keys(derived).join('／')}）`);
    }
    return key;
}
/** 记忆库条目 → 料（一条记忆＝一个话题；`topicKey` 用条目 id，跨拍稳定）。 */
function topicsOf(memoryFile) {
    return readMemoryRows(memoryFile).map((row) => ({
        topicKey: row.id,
        topicLabel: row.text === '' ? row.id : row.text,
        source: 'memory',
    }));
}
/**
 * 同话题窗的三步取数（见文件头「同话题窗」）：注入 → 数据件同名键 → 已授权的 `proactiveCooldownMinutes`。
 * **只搬数据件里已有的数**，不新增任何数值；三步都取不到 ⇒ `null`（调用方据此不登记并报原因）。
 */
function pickTopicRepeatWindow(injection, lifecycle) {
    const usable = (value) => typeof value === 'number' && Number.isFinite(value) && value > 0;
    if (injection.topicRepeatWindowMinutes !== undefined) {
        if (!usable(injection.topicRepeatWindowMinutes))
            return null;
        return { minutes: injection.topicRepeatWindowMinutes, source: '调用方注入（自跑／仪器）' };
    }
    const own = unwrapValue(lifecycle['topicRepeatWindowMinutes']);
    if (usable(own))
        return { minutes: own, source: 'app/data/lifecycle-params.json 的 topicRepeatWindowMinutes' };
    const cooldown = unwrapValue(lifecycle['proactiveCooldownMinutes']);
    if (usable(cooldown)) {
        return {
            minutes: cooldown,
            source: '入口推导：app/data/lifecycle-params.json 的 proactiveCooldownMinutes（同话题窗数据件无条目 ⇒ 口径＝冷却窗内不重复同一话题；未新增数值）',
        };
    }
    return null;
}
/**
 * 装出 `triggers.selfAct`：能装则装（`value` 是模块选项），装不出则 `value=false` 并把原因写清。
 * **不抛**：数据件读不了／断面读不了都折成 `registered:false`＋`reason`（三条生命周期路由照常 200，
 * 缺口在 `wiring.selfAct` 里读得到，不静默）。
 */
export function buildSelfActWiring(injection = {}) {
    const memoryFile = injection.memoryFile ?? PROACTIVE_MEMORY_FILE;
    const snapshotFile = injection.snapshotFile ?? SNAPSHOT_FILE;
    const readMemoryCount = () => {
        try {
            return readMemoryRows(memoryFile).length;
        }
        catch {
            return null;
        }
    };
    try {
        const lifecycle = readDataFile(injection.lifecycleParamsFile ?? LIFECYCLE_PARAMS_FILE);
        const proactive = readDataFile(injection.proactiveConfigFile ?? PROACTIVE_CONFIG_FILE);
        const picked = pickTopicRepeatWindow(injection, lifecycle);
        if (picked === null) {
            return {
                value: false,
                readout: {
                    registered: false,
                    reason: '同话题窗取不到数（缺依据）：调用方没注入、app/data/lifecycle-params.json 没有 topicRepeatWindowMinutes、'
                        + '同文件的 proactiveCooldownMinutes 也不是正数 ⇒ 自主行动模块不登记（不发明数值、不拿别的键顶替；补上同名键即自动优先）',
                    memoryRows: readMemoryCount(),
                    topicRepeatWindowMinutes: null,
                    topicRepeatWindowMinutesSource: null,
                },
            };
        }
        const window = picked.minutes;
        const tensionKey = tensionDerivedKeyOf(snapshotFile);
        const config = selfActConfigOf({ lifecycle, proactive, topicRepeatWindowMinutes: window, tensionDerivedKey: tensionKey });
        return {
            value: {
                config,
                snapshot: () => ({ character: readDerivedSnapshot(snapshotFile).snapshot.character }),
                topics: () => topicsOf(memoryFile),
                // 〔B-33〕时间腿的输入（记忆面）；`#70②`「两条腿：情绪腿 ＋ 时间腿」，不给就只有一条腿。
                memory: () => rateMemoryOf(memoryFile),
                // 〔B-39〕五个派生量的自变量：四根人格轴（缺 ⇒ 判定抛并点名，不按 0.5 顶）。
                axes: () => proactiveAxesOfSnapshot(readSnapshotRaw(snapshotFile)),
            },
            readout: {
                registered: true,
                reason: `已登记：张力键 ${tensionKey}；料＝记忆库 ${memoryFile} 的条目；同话题窗 ${String(window)} 分钟（来源：${picked.source}）`,
                memoryRows: readMemoryCount(),
                topicRepeatWindowMinutes: window,
                topicRepeatWindowMinutesSource: picked.source,
            },
        };
    }
    catch (error) {
        return {
            value: false,
            readout: {
                registered: false,
                reason: `自主行动装配失败（如实报，不静默半接线）：${error instanceof Error ? error.message : String(error)}`,
                memoryRows: readMemoryCount(),
                topicRepeatWindowMinutes: null,
                topicRepeatWindowMinutesSource: null,
            },
        };
    }
}
/**
 * `config.selfAct` 三态 → 接线（缺省＝按真实数据件装；`false`＝调用方明确关掉，读数写清）。
 * 与 `createSignalBridge` 原先内联的那段同语义；拆出来只为让建桥本体 ≤80 行。
 */
export function selfActWiringOf(injection) {
    if (injection === false) {
        return {
            value: false,
            readout: {
                registered: false,
                reason: '调用方显式关掉（createSignalBridge 的 selfAct:false）',
                memoryRows: null,
                topicRepeatWindowMinutes: null,
                topicRepeatWindowMinutesSource: null,
            },
        };
    }
    return buildSelfActWiring(injection ?? {});
}
//# sourceMappingURL=ui-api-wired-self-act.js.map