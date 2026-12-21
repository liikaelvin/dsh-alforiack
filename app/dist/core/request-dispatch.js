/**
 * core/request-dispatch.ts —— **请求调度器**：单队列 ＋ 依赖版本对齐等待 ＋ 幂等 ＋ 审计
 *
 * ## 口径（所有者 2026-12-07）
 * 「版本冲突**由调度器等待依赖版本对齐**避免，不用 `ifVersion`／文件锁」。
 * - 请求一条一条过（单队列）⇒ 本机永远只有一个写手，不需要锁；
 * - 步骤可以声明 `requires`（文件／段／版本）⇒ 调度器等这些版本**到齐/更新到所需版本**再执行；
 * - 等不到（过 deadline）⇒ `dependency-timeout`，点名哪几个键没到、现在是多少；
 * - 幂等键：同一个 `idempotencyKey` 再来 ⇒ 直接返回第一次的结果（不重复执行，审计里记 `idempotent: true`）；
 * - 审计：每次派发一行（谁、什么 id、什么动作、成没成、等了多久）；注入的 sink 收，纯数据、不写盘。
 *
 * ## 纪律
 * - **零 I/O、零时钟**：`now`／`sleep`／版本源／执行器全部注入（产品侧接 `setTimeout` 与 `seq`／游标／文件 hash）；
 * - **不忙轮询**：等待是「读一次版本 → 不对就 `sleep(退避)` → 再读」，退避从 5ms 起、翻倍到 100ms 封顶；
 * - **不抛**：失败折成 `ExternalResponse.error`（与协议件同一个失败形状）；执行器抛 ⇒ `internal`（没被吞）。
 */
import { requestErrorOf, requestOkOf, validateRequest, } from './request-protocol.js';
const EMPTY_VERSIONS = Object.freeze({});
/** 审计 sink：记最近 200 条＋转给调用方的 sink（sink 抛了不影响这一轮）。 */
function createAuditSink(options, log) {
    const record = (entry) => {
        log.push(entry);
        if (log.length > 200)
            log.splice(0, log.length - 200);
        try {
            options.audit?.(entry);
        }
        catch { /* 审计 sink 抛了不影响这一轮 */ }
    };
    return { record };
}
/** 版本等待（退避 5→100ms；到 deadline 仍未对齐 ⇒ `ok:false` 并点名）。 */
function createWaitFor(options, firstMs, maxMs) {
    return async (requires, deadline) => {
        if (requires.length === 0)
            return { ok: true, versions: EMPTY_VERSIONS, unmet: [] };
        const keys = requires.map((row) => row.key);
        let backoff = firstMs;
        for (;;) {
            const source = options.versions();
            const current = {};
            for (const key of keys) {
                const version = source.versionOf(key);
                if (version !== null)
                    current[key] = version;
            }
            const unmet = requires.filter((row) => current[row.key] === undefined || current[row.key] < (row.minVersion ?? 1));
            if (unmet.length === 0)
                return { ok: true, versions: current, unmet: [] };
            if (options.now() >= deadline) {
                return { ok: false, versions: current, unmet: unmet.map((row) => `${row.key}（现在 ${String(current[row.key] ?? '还没这一版')}，要 ≥${String(row.minVersion ?? 1)}）`) };
            }
            await options.sleep(backoff);
            backoff = Math.min(maxMs, backoff * 2);
        }
    };
}
/**
 * 造一个调度器。**同一实例内串行**：`dispatch` 一个接一个（版本等待也在队列里，
 * 所以「前一件写完、后一件看见新版本」是自然结果，不需要锁）。
 */
export function createRequestDispatcher(options) {
    const firstMs = options.backoff?.firstMs ?? 5;
    const maxMs = options.backoff?.maxMs ?? 100;
    const defaultDeadlineSeconds = options.defaultDeadlineSeconds ?? 30;
    const idempotent = new Map();
    const log = [];
    let tail = Promise.resolve();
    let waiting = 0;
    const { record } = createAuditSink(options, log);
    const waitFor = createWaitFor(options, firstMs, maxMs);
    const run = async (raw) => {
        const startedAt = options.now();
        const validated = validateRequest(raw);
        if (!validated.ok) {
            const response = requestErrorOf(validated.code, validated.message);
            record({
                at: startedAt, id: String(raw?.id ?? '?'), actor: 'ui', op: '?', target: '?',
                ok: false, code: validated.code, idempotent: false, waitedMs: 0, durationMs: 0, unmet: [],
            });
            return response;
        }
        const request = validated.request;
        const key = request.idempotencyKey;
        if (key !== undefined) {
            const hit = idempotent.get(key);
            if (hit !== undefined) {
                record({
                    at: startedAt, id: request.id, actor: request.actor, op: request.op, target: request.target,
                    ok: hit.ok, code: hit.error?.code ?? null, idempotent: true, waitedMs: 0, durationMs: 0, unmet: [],
                });
                return { ...hit, receipt: `（幂等：这个 idempotencyKey 已经执行过，返回首次结果）${hit.receipt}` };
            }
        }
        const deadline = request.deadline ?? options.now() + defaultDeadlineSeconds;
        const requirements = request.requires ?? [];
        const waited = await waitFor(requirements, deadline);
        if (!waited.ok) {
            const response = requestErrorOf('dependency-timeout', `依赖版本在 deadline 内没对齐：${waited.unmet.join('、')}`);
            if (key !== undefined)
                idempotent.set(key, response);
            record({
                at: startedAt, id: request.id, actor: request.actor, op: request.op, target: request.target,
                ok: false, code: 'dependency-timeout', idempotent: false,
                waitedMs: Math.round((options.now() - startedAt) * 1000), durationMs: Math.round((options.now() - startedAt) * 1000), unmet: waited.unmet,
            });
            return response;
        }
        let response;
        try {
            const result = await options.executor.execute(request, validated.call, waited.versions);
            response = requestOkOf(result.data, result.receipt, result.versions ?? waited.versions);
        }
        catch (error) {
            const code = error?.code;
            const known = typeof code === 'string' && ['forbidden', 'executor-rejected', 'unknown-target'].includes(code);
            response = requestErrorOf(known ? code : 'internal', error instanceof Error ? error.message : String(error));
        }
        if (key !== undefined)
            idempotent.set(key, response);
        record({
            at: startedAt, id: request.id, actor: request.actor, op: request.op, target: request.target,
            ok: response.ok, code: response.error?.code ?? null, idempotent: false,
            waitedMs: Math.round((options.now() - startedAt) * 1000),
            durationMs: Math.round((options.now() - startedAt) * 1000),
            unmet: [],
        });
        return response;
    };
    return {
        dispatch: (raw) => {
            waiting += 1;
            const next = tail.then(() => run(raw)).finally(() => { waiting -= 1; });
            tail = next.catch(() => undefined);
            return next;
        },
        waitFor,
        auditLog: () => log,
        pending: () => waiting,
    };
}
//# sourceMappingURL=request-dispatch.js.map