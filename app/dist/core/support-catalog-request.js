const REQUEST_FILE = 'app/src/core/request-protocol.ts';
const DISPATCH_FILE = 'app/src/core/request-dispatch.ts';
export const REQUEST_SUPPORT_ACTIONS = [
    {
        id: 'S18', class: 'dispatch',
        trigger: '外部请求带 requires（文件/段/版本）；提示词渲染前与出话前（P1：记忆库＋断面＋信念库〔懒建则免〕）',
        calls: ['createRequestDispatcher', 'waitFor', 'waitForPromptRender'],
        order: 'await',
        landsAt: null,
        consumedBy: ['POST /request', '提示词渲染前的依赖等待（V14 的 wait 集合）'],
        lifetime: '请求期内（超 deadline ⇒ dependency-timeout，可见失败；不忙轮询）',
        check: '有：check-request-protocol.mjs（等待/超时/串行/三份键集合）；check-outbound-inventory',
        anchor: { file: DISPATCH_FILE, text: 'function createWaitFor(options: RequestDispatcherOptions', line: 152 },
    },
    {
        id: 'L08', class: 'lifecycle',
        trigger: '每次请求派发（含幂等命中/依赖超时）',
        calls: ['record'],
        order: 'sync',
        landsAt: null,
        consumedBy: ['auditLog()', 'stderr [request] 行'],
        lifetime: '进程内最近 200 条',
        check: '有：check-request-protocol.mjs 核审计行（actor/id/ok/code/waited/idempotent）',
        anchor: { file: DISPATCH_FILE, text: 'const record = (entry: RequestAuditEntry): void => {', line: 126 },
    },
    {
        id: 'V14', class: 'validate',
        trigger: '任何外部请求进入请求面',
        calls: ['validateRequest', 'pathLikeIn'],
        order: 'sync',
        landsAt: null,
        consumedBy: ['createRequestDispatcher.dispatch'],
        lifetime: '—',
        check: '有：check-request-protocol.mjs（未知 target/op、只读被写、路径形状 payload 逐条真红）',
        anchor: { file: REQUEST_FILE, text: 'export function validateRequest(raw: unknown): RequestValidation {', line: 176 },
    },
];
//# sourceMappingURL=support-catalog-request.js.map