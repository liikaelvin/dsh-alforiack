import { SUPPORT_TRIGGER_WIRING_KEYS } from './support-catalog.js';
/**
 * ══════════════════════════════════════════════════════════════════════════════════════════════
 * `X2` · **装配键集断言**（`M2`：`createSignalBridge` 的 `triggers` 少传 4 类键，全程静默）
 *
 * ## 为什么要有这一条
 * `M2` 的病根不是某处写错，而是**「没传」和「明确关掉」长得一样**：接口里每个键都标 `?`，
 * 于是 `triggers: { dialogue }` 这种半接线既过类型检查、也不报错——`jobRunners` 缺 ⇒ 到期作业全 `unrun`、
 * `selfAct` 缺 ⇒ T5 不挂、`diary` 缺 `writeDiary` ⇒ 只登记不写、`hibernate` 缺 `driftStep`／`shockJudge`
 * ⇒ 补演/冲击恒 `undetermined`，四条后果都只在深层的 notes／receipts 里露一点。
 *
 * ## 口径（三条，写死在这里，不按调用方口味调）
 * 1. **唯一来源＝上面的接口**：清单 `TRIGGER_WIRING_KEYS` 与 `keyof TriggerWiringOptions` 用**类型断言**
 *    钉死（`_TRIGGER_WIRING_KEYS_EXHAUSTIVE`）——接口里增删一个键而不同步改清单 ⇒ `tsc` 直接红。
 *    清单不是本层凭印象手写的第二份真相。
 * 2. **判的是「有没有交代」，不是「值好不好」**：键不存在、或值是 `undefined` ⇒ 记**没交代**；
 *    显式给 `false` ⇒ **算交代**（接口里 `false` 的语义本来就是「明确关掉」）。本层不替调用方补值、不造默认实现。
 * 3. **多传可、少传红**：不在清单里的键**不判红**（只作为 `unlistedTriggerKeys` 报出来，防拼错）；
 *    清单里的键少一个即红——`assertTriggerWiringKeys` 抛错并点名缺哪几个。
 *
 * ## 何时抛
 * `assertTriggerWiringKeys` 由调用方显式调用；`createWiredMain` 只在 `strictTriggers === true` 时当场抛。
 * **产品装配已开严格模式**：`adapters/ui-api-wired.ts:createSignalBridge` 把七个键逐条交代齐（没有实现体的
 * 显式给 `false`／`{}`），并传 `strictTriggers: true` ⇒ 产品三条生命周期路由建库时缺一个键就**当场抛**。
 * `strictTriggers` 的缺省仍是 `false`：本层不替调用方补值，也不替调用方定「该不该挂」；缺省路径只**如实报**
 * （`wiring().missingTriggerKeys`，随 `/tick`（外部路由名，未改）／`/app/open`／`/app/close` 三条路由的 `wiring` 块回交）。
 * ══════════════════════════════════════════════════════════════════════════════════════════════
 */
/** `triggers` 的必填键清单（**顺序即报告顺序**；内容由类型断言与接口钉死，见上）。
 *  〔H110〕**值改由支持库目录给**（`core/support-catalog.ts` 的 `SUPPORT_TRIGGER_WIRING_KEYS`，逐字同值且同序）；
 *  `type TriggerWiringKey` 与下面的 `_TRIGGER_WIRING_KEYS_EXHAUSTIVE` 类型断言一字未动。 */
export const TRIGGER_WIRING_KEYS = SUPPORT_TRIGGER_WIRING_KEYS;
const _TRIGGER_WIRING_KEYS_EXHAUSTIVE = true;
/** 这一套 `triggers` 里**没交代**的必填键（空数组＝齐全）。纯读，不改传入对象。 */
export function missingTriggerWiringKeys(provided) {
    const object = provided ?? {};
    const missing = [];
    for (const key of TRIGGER_WIRING_KEYS) {
        if (object[key] === undefined)
            missing.push(key);
    }
    return missing;
}
/** 这一套 `triggers` 里给了、但**不在接口里**的键（多传不判红，只报出来）。 */
export function unlistedTriggerWiringKeys(provided) {
    const declared = new Set(TRIGGER_WIRING_KEYS);
    return Object.keys(provided ?? {}).filter((key) => !declared.has(key));
}
/** **少传即红**：缺一个键就抛，点名缺哪几个、已给哪些、怎么算「明确关掉」。 */
export function assertTriggerWiringKeys(provided, where = 'createWiredMain') {
    const missing = missingTriggerWiringKeys(provided);
    if (missing.length === 0)
        return;
    const given = Object.keys(provided ?? {});
    const gaveText = given.length === 0 ? '（空）' : given.join('／');
    throw new Error(`${where} 的 triggers 少传键：${missing.join('／')}（必填键集＝${TRIGGER_WIRING_KEYS.join('／')}，`
        + `来源＝接口 TriggerWiringOptions；已给＝${gaveText}；要明确关掉请给 false，不要不传）`);
}
//# sourceMappingURL=main-trigger-options.js.map