import { buildInitStateRoute } from './init-state.js';
/**
 * **编译回执**（`/init/compile` 写进会话；`/init/compose` 与 `GET /init/state` 读——**同一份**）。
 * 本单之前确认过的进程只留 `compileFingerprint`（没有 keys／bytes）⇒ 那两项如实 `null`，不出假读数。
 */
export function compileReceiptOf(session) {
    if (session === undefined)
        return null;
    const summary = session.compileSummary;
    if (summary !== undefined && summary !== null)
        return summary;
    return session.compileFingerprint === null ? null : { fingerprint: session.compileFingerprint, outputKeys: null, outputBytes: null };
}
/** 两条只读路由（`/init/compose`／`/init/state`）；顺序固定，便于读数比对。 */
export function buildInitExtraRoutes(config) {
    const extra = {
        ...(config.draftPath === undefined ? {} : { draftPath: config.draftPath }),
        ...(config.snapshotPath === undefined ? {} : { snapshotPath: config.snapshotPath }),
    };
    const receipt = () => compileReceiptOf(config.session);
    return [
        // `B`：`/init/compose` **真实现**——把已编译结果组成「她将成为谁」的摘要。
        // `B`：`/init/state`——确认后的**只读快照**（A 单 §4：confirm 后缺读回就缺这一条）。
        buildInitStateRoute({ session: config.session, statePath: config.statePath, compileReceipt: receipt, ...extra }),
    ];
}
//# sourceMappingURL=ui-api-init-extra.js.map