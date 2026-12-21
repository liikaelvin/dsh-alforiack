/**
 * lib/preset.js —— 专用 agent preset `xinyun-role` 的定义与可选注册工具（设计文档 §3.1）
 *
 * 纪律：
 *  - 正式声明走插件 bundle 的 cordis.patch.yml（`@deepseek-ai/dsh-agent-preset` 行，
 *    `config: { id: 'xinyun-role', plugins: [] }`），由宿主 Loader 声明式注册/卸载；
 *    apply() 不再调用任何运行时 register（根因修复：异步 register 未保存 disposer 导致重复启用 Duplicate）。
 *  - `defineXinyunRolePreset` 是纯函数，可单测，不碰宿主；默认 plugins 为 []（不把角色插件自己再挂成子插件）。
 *  - `registerXinyunRolePreset` 仅作为可选工具保留，默认不被 apply 调用；正确处理 async register /
 *    async disposer、幂等清理、重复注册（Duplicate）安全降级为未注册且不抛/不产生 unhandled rejection。
 *  - 不调用任何未确认 API。
 */

import { readService } from './host-service.js';

export const XINYUN_ROLE_PRESET_ID = 'xinyun-role';
export const XINYUN_ROLE_BUNDLE_ID = 'alforiack';

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * 定义 `xinyun-role` preset（纯定义）。默认不挂任何子插件：角色 host 插件自身已作为 bundle 插件行加载，
 * 若把 alforiack 放进 preset.plugins，用该 preset 建 Agent 时子 scope 会再次 apply 插件并重复注册 preset。
 * @param {{name?: string, description?: string, plugins?: string[]}} [options]
 */
export function defineXinyunRolePreset(options = {}) {
  const plugins = Array.isArray(options.plugins)
    ? [...new Set(options.plugins.filter((item) => typeof item === 'string' && item.trim() !== ''))]
    : [];
  return Object.freeze({
    id: XINYUN_ROLE_PRESET_ID,
    name: typeof options.name === 'string' && options.name.trim() !== '' ? options.name.trim() : '方寸心云',
    description: typeof options.description === 'string' && options.description.trim() !== ''
      ? options.description.trim()
      : '方寸心云（Alforiack）角色会话：角色主插件由 host 侧 alforiack 承担，不挂额外子插件，不挂通用编码工具。',
    plugins: Object.freeze(plugins),
  });
}

/**
 * 把 register 返回的 Promise 结果归一化为异步清理函数（函数 / {dispose} / {unregister}）。
 * @returns {null | (() => Promise<unknown>)}
 */
function normalizeDisposer(value) {
  if (typeof value === 'function') return async () => value();
  if (value !== null && typeof value === 'object' && typeof value.dispose === 'function') {
    return async () => value.dispose();
  }
  if (value !== null && typeof value === 'object' && typeof value.unregister === 'function') {
    return async () => value.unregister();
  }
  return null;
}

const isDuplicateError = (error) => {
  const message = error instanceof Error ? error.message : String(error);
  return /duplicate agent preset/i.test(message);
};

/**
 * 可选运行时注册工具（默认不被 apply 调用；宿主声明式 preset 行才是正式路径）。
 * 真实 registry 的 register 是 async，返回 Promise<async disposer>。
 *  - 重复注册（Duplicate agent preset）安全返回 `{registered:false, duplicate:true}`，不 throw；
 *  - 卸载/重复 dispose 幂等，并等待异步 disposer 完成；若 register 尚在飞时 dispose，会等其返回后立即撤销；
 *  - 优先在 ctx.effect 内托管清理（宿主卸载/HMR 自动撤销），同时保留显式 dispose()。
 * @returns {Promise<{registered: boolean, duplicate: boolean, definition: object, reason?: string, result?: unknown, error?: string, dispose: () => Promise<boolean>}>}
 */
export async function registerXinyunRolePreset(ctx, options = {}) {
  const definition = defineXinyunRolePreset(options);
  const agentPresets = readService(ctx, 'agentPresets');
  const register = typeof agentPresets?.register === 'function' ? agentPresets.register : null;
  if (register === null) {
    return {
      registered: false,
      duplicate: false,
      definition,
      reason: 'ctx.agentPresets.register 不可用（宿主未提供已确认的注册 API）；preset 定义已就绪，跳过注册',
      dispose: async () => false,
    };
  }

  let rawResult;
  let disposer = null;
  let disposed = false;
  let lateRemoved = false;
  let registration = null;
  let cleanupPromise = null;
  let effectDisposer = null;

  const invokeDisposer = async (value) => {
    const fn = normalizeDisposer(value);
    if (fn === null) return false;
    try {
      await fn();
      return true;
    } catch {
      return false;
    }
  };

  const startRegistration = () => {
    if (registration !== null) return registration;
    registration = Promise.resolve()
      .then(() => register.call(agentPresets, definition))
      .then(
        async (value) => {
          if (disposed) {
            lateRemoved = await invokeDisposer(value);
            return { ok: false, late: true };
          }
          rawResult = value;
          disposer = normalizeDisposer(value);
          return { ok: true, result: value };
        },
        (error) => ({
          ok: false,
          duplicate: isDuplicateError(error),
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    return registration;
  };

  const cleanupOnly = () => {
    if (cleanupPromise !== null) return cleanupPromise.then(() => false);
    disposed = true;
    cleanupPromise = (async () => {
      let removed = false;
      if (registration !== null) {
        await registration; // registration 自身捕获错误，不会 reject
      }
      if (disposer !== null) {
        const fn = disposer;
        disposer = null;
        try {
          await fn();
          removed = true;
        } catch {
          removed = false;
        }
      }
      return removed || lateRemoved;
    })();
    return cleanupPromise;
  };

  const dispose = async () => {
    const removed = await cleanupOnly();
    if (effectDisposer !== null) {
      const disposerFn = effectDisposer;
      effectDisposer = null;
      try { disposerFn(); } catch { /* effect 已失效；仍返回 registered 移除结果 */ }
    }
    return removed;
  };

  if (typeof ctx?.effect === 'function') {
    try {
      // 由宿主 effect 托管：卸载时自动触发异步清理；同时保留 disposer 供显式 dispose。
      const registeredEffect = ctx.effect(() => {
        startRegistration();
        return () => { void cleanupOnly(); };
      });
      if (typeof registeredEffect === 'function') effectDisposer = registeredEffect;
      else if (isRecord(registeredEffect) && typeof registeredEffect.dispose === 'function') {
        effectDisposer = () => registeredEffect.dispose();
      }
    } catch {
      startRegistration();
    }
  } else {
    startRegistration();
  }

  const outcome = await registration;
  if (!outcome.ok || disposed) {
    if (disposed && outcome.ok) {
      return {
        registered: false,
        duplicate: false,
        definition,
        reason: '在注册完成前已卸载/dispose；preset 已撤销，不视为已注册',
        dispose: dispose,
      };
    }
    if (outcome.duplicate) {
      return {
        registered: false,
        duplicate: true,
        definition,
        error: outcome.error,
        reason: 'preset 已由其他声明注册（Duplicate agent preset）；本次不接管、不移除既有注册',
        dispose: dispose,
      };
    }
    return {
      registered: false,
      duplicate: false,
      definition,
      ...(outcome.error === undefined ? {} : { error: outcome.error }),
      reason: 'ctx.agentPresets.register 调用失败；preset 未注册',
      dispose: dispose,
    };
  }

  return {
    registered: true,
    duplicate: false,
    definition,
    result: rawResult,
    dispose,
  };
}

/** 校验会话投影出的 agentPreset 是否就是本 preset（供 preflight 使用，不依赖未确认事件 API）。 */
export function isXinyunRolePreset(value) {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value === XINYUN_ROLE_PRESET_ID;
  if (isRecord(value)) {
    return value.id === XINYUN_ROLE_PRESET_ID || value.presetId === XINYUN_ROLE_PRESET_ID;
  }
  return false;
}
