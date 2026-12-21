/**
 * core/memory/reconsolidation.ts —— **提取 → 可改写窗口（再巩固）**（资产 `记忆系统.md` L94–113）
 *
 * ## 出处（原样句）
 * - L100「**提取使记忆进入一个**可以被改写的窗口**（再巩固）**,在那个窗口里更新过的记忆,旧的恐惧反应可以不再出现」；
 * - L104「而我们的库里已经有了入口 —— 日记系统的重读与主动联想检索」；
 * - L112–113「★ 而『可改写窗口』这一条解释了库里一件事:为什么**重读**会同时刷新激活值**与**带来新情绪
 *   —— **因为重读不是『再看一遍』,是把它重新交回给评价层过一遍**」。
 * - 判定出处:`design-diff-memory.md` **#10**（缺失／修代码／中）；
 *   `design-code-pending-master.md` MEM 片「L100~L113︱N｜提取使记忆进入可改写窗口（再巩固）｜/」（落点 `/`）。
 *
 * ## 本条补的是什么（C 类 · 不必新取值）
 * 改前:`grep -rn -E "再巩固|reconsolidat" app/src/` ⇒ **0 命中** —— 「提取」与「改写」之间**没有任何状态**:
 *   `retrieve()` 只读出条目,`writeMemory()` 直接落库,**中间那次「交回评价层」没有落点**。
 * 现在:`ReconsolidationWindow` 是**该状态的唯一持有者**,`openFrom / applyWithin / close` 三动作齐备。
 *
 * ## 数值纪律（R9）:本文件**不含任何数值**
 * 「窗口」的**时长**文档未载(L100 只说「一个可以被改写的窗口」,没有长度)
 * ⇒ 载荷里**没有**过期时刻/时长字段;窗口的**关闭**由调用方显式 `close()`(**不自动过期** ——
 *   代码不发明一个未载的时长)。
 */
/** 窗口的来源必须来自资产 L104 列出的两个入口(=「现在没有第三个入口」). */
const REOPEN_SOURCES = ['重读', '主动联想检索'];
/**
 * **开启**:一次**提取**使该条进入可改写窗口。
 *
 * - `source` 不在 L104 的两个入口里 ⇒ **抛错**(不许凭空多出第三条入口);
 * - `atEpochSeconds` 非有限数 ⇒ **抛错**;
 * - **反复提取**:在同一个窗口上再 `openFrom` ⇒ `updates` 保留、`openedAt` 更新为本次提取时刻
 *   (提取多次就是一个仍开着的窗口,不并成两个窗口 —— L100 只写了「提取使…进入窗口」)。
 */
export function openFrom(source, extraction, previous) {
    if (!REOPEN_SOURCES.includes(source)) {
        throw new Error(`再巩固窗口的入口只有「重读 / 主动联想检索」(资产 L104),收到 ${JSON.stringify(source)}`);
    }
    if (typeof extraction.entryId !== 'string' || extraction.entryId === '') {
        throw new Error(`提取的条目 id 不得为空(收到 ${JSON.stringify(extraction.entryId)})`);
    }
    if (!Number.isFinite(extraction.atEpochSeconds)) {
        throw new Error(`提取时刻必须是有限数(收到 ${String(extraction.atEpochSeconds)})`);
    }
    if (previous !== undefined && previous.entryId !== extraction.entryId) {
        throw new Error(`窗口属于 ${previous.entryId},不能拿 ${extraction.entryId} 的提取去续它(一条记忆一个窗口)`);
    }
    return {
        entryId: extraction.entryId,
        openedAtEpochSeconds: extraction.atEpochSeconds,
        source,
        current: { text: extraction.text, activation: extraction.activation },
        updates: previous === undefined ? [] : [...previous.updates],
    };
}
/**
 * **窗口内改写**:只有**开着**的窗口能被改写。
 * - `viaAppraisal !== true` ⇒ **抛错**(L108/L113:这条边「走的是评价通路,不是直连」);
 * - `atEpochSeconds` 早于开启时刻 ⇒ **抛错**(窗口之外的更新不属于本次再巩固);
 * - 非有限激活值 ⇒ **抛错**。
 */
export function applyWithin(window, update) {
    if (update.viaAppraisal !== true) {
        throw new Error(`再巩固窗口内只接受经评价通路的更新(资产 L108「走的是评价通路,不是直连」)⇒ viaAppraisal 必须为 true;条目 ${window.entryId}`);
    }
    if (!Number.isFinite(update.atEpochSeconds) || update.atEpochSeconds < window.openedAtEpochSeconds) {
        throw new Error(`更新时刻必须不早于窗口开启时刻(开启=${String(window.openedAtEpochSeconds)}),收到 ${String(update.atEpochSeconds)} —— 窗口外的改写不属于再巩固`);
    }
    if (!Number.isFinite(update.activation)) {
        throw new Error(`更新后的激活值必须是有限数(收到 ${String(update.activation)})`);
    }
    return {
        ...window,
        current: { text: update.text, activation: update.activation },
        updates: [...window.updates, { atEpochSeconds: update.atEpochSeconds, text: update.text, activation: update.activation }],
    };
}
/** **关闭**:窗口期结束;`closedAtEpochSeconds` 早于开启时刻 ⇒ **抛错**(关闭不能先于开启)。 */
export function close(window, closedAtEpochSeconds) {
    if (!Number.isFinite(closedAtEpochSeconds) || closedAtEpochSeconds < window.openedAtEpochSeconds) {
        throw new Error(`关闭时刻不得早于开启时刻(开启=${String(window.openedAtEpochSeconds)}),收到 ${String(closedAtEpochSeconds)}`);
    }
    return {
        entryId: window.entryId,
        openedAtEpochSeconds: window.openedAtEpochSeconds,
        closedAtEpochSeconds,
        source: window.source,
        updateCount: window.updates.length,
        changed: window.updates.length > 0,
        updates: window.updates,
    };
}
//# sourceMappingURL=reconsolidation.js.map