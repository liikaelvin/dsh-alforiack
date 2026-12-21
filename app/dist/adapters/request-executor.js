import { PRODUCT_TOOL_REGISTRY } from '../core/tools/product-registry.js';
export function createRequestExecutor(input) {
    return {
        execute: (request, call) => {
            if (call === null) {
                const reader = input.readers?.[request.target];
                if (reader === undefined) {
                    throw Object.assign(new Error(`target=${request.target} 没有本机读取器（这个命名空间只读且未装配）`), { code: 'executor-rejected' });
                }
                const data = reader();
                return { data, receipt: `read ${request.target}：已返回本机读到的内容（不落盘、不改状态）` };
            }
            const result = PRODUCT_TOOL_REGISTRY.executeOne(call, input.context());
            if (!result.ok) {
                throw Object.assign(new Error(result.reason ?? `工具「${call.tool}」拒绝执行`), { code: 'executor-rejected' });
            }
            return {
                data: result.result,
                receipt: result.content ?? `已执行 ${call.tool}：${JSON.stringify(result.result)}`,
            };
        },
    };
}
//# sourceMappingURL=request-executor.js.map