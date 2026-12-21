/**
 * lib/host-service.js —— 可选宿主服务的安全读取（Cordis inject 纪律）
 *
 * Cordis 的 context 代理在插件未声明 `inject` 时直接读服务属性（如 `ctx.llm`）会抛
 * `cannot get property "<name>" without inject`。可选服务应通过 `ctx.get(name)` 读取：
 *  - 不要求 inject；
 *  - 返回值保持调用方 context 的追踪/作用域（例如 `agent.ctx.get('systemPrompt')`
 *    注册仍归属该 agent 的 scope）；
 *  - 未提供时返回 undefined/null，由调用方降级。
 *
 * 仅当宿主对象没有 `get`（裸对象/极简假 ctx）时才回退直接属性访问，以兼容旧宿主测试。
 */

/** @returns {any | null} 服务值；缺失/不可读时为 null。 */
export function readService(ctx, name) {
  if (ctx === null || ctx === undefined) return null;
  if (typeof ctx !== 'object' && typeof ctx !== 'function') return null;
  const roots = [ctx];
  try {
    if (ctx.root !== undefined && ctx.root !== null && ctx.root !== ctx) roots.push(ctx.root);
  } catch { /* root 不可读时只试当前 ctx */ }
  for (const source of roots) {
    if (typeof source.get === 'function') {
      try {
        const value = source.get(name);
        if (value !== undefined) return value;
      } catch { /* 再试属性访问（注入后的 ctx 可能只暴露属性） */ }
    }
    try {
      const value = source[name];
      if (value !== undefined) return value;
    } catch { /* 继续试下一个 root */ }
  }
  return null;
}

export default readService;
