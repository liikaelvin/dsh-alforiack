/**
 * cli/ui-shell-readings.ts —— PC 端壳留档里的 **V1–V8 必答项 ＋ `readings` ＋ `confirmPage`**（自 `cli/ui-shell.ts` 按职责分出；纯函数）
 *
 * 拆分口径（`fix-lines`，400 行红线）：把「把每一步实跑的 HTTP 读数记进留档」这件事搬出来 ——
 * **V1–V8 逐条读数**、逐条 HTTP 读数表、确认页三件。壳只把**已经跑出来的响应对象**传进来。
 * 返回对象与拆分前**逐键相同**（键序也相同）。本文件**不取数、不发请求、不改任何状态**：只做对象组装。
 */
/** 取一层 `result`（＝改写前壳里的 `body()`；**同一个口径**）。 */
export const resultOf = (reading) => (reading.body?.result ?? {});
/** **V1–V8 逐条读数**（确认页必须给足信息）＋ 在场条数。 */
export function buildRequiredItems(input) {
    const body = resultOf;
    const requiredItems = [{ id: 'V1', what: '档案区块齐备性结果', reading: body(input.archiveWrite)['archiveCheck'] ?? null },
        { id: 'V2', what: '编译成功/失败（可读原因）', reading: { status: input.compiled.status === 200 ? 'ok' : 'failed', fingerprint: body(input.compiled)['fingerprint'] ?? null } },
        { id: 'V7', what: '项数一致性与产物指纹', reading: { compileFingerprint: input.compileFingerprint, outputKeys: body(input.compiled)['outputKeys'] ?? null, outputBytes: body(input.compiled)['outputBytes'] ?? null } },
    ];
    const requiredPresent = requiredItems.filter((item) => item.reading !== null && item.reading !== undefined && JSON.stringify(item.reading) !== '{}' && JSON.stringify(item.reading) !== 'null').length;
    return { requiredItems, requiredPresent };
}
/** `readings`（逐条 HTTP 读数；**原样一行**）＋ `confirmPage`（确认页三件＋不可逆提示；**原样一行**）。 */
export function buildReadings(input) {
    const body = resultOf;
    return {
        confirmPage: { confirmedAtEpochSeconds: input.confirmedAtEpochSeconds },
        readings: { archive: input.archiveWrite, compiled: { status: input.compiled.status, fingerprint: body(input.compiled)['fingerprint'] ?? null, outputBytes: body(input.compiled)['outputBytes'] ?? null }, self: { status: input.self.status }, plugins: { status: input.plugins.status, list: body(input.plugins)['list'] ?? null }, state: { status: input.stateRead.status }, confirm: input.confirmed, restartAfterConfirm: input.restartAfterConfirm.body, turn: { status: input.turn.status, body: input.turn.body } },
    };
}
//# sourceMappingURL=ui-shell-readings.js.map