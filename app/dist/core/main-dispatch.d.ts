/**
 * core/main-dispatch.ts —— 登记校验、分派表（由 `on[]` 反向生成）、`handle` 产出校验、
 * 过期清理读数折叠与扫描根：只判形状，不跑业务。
 */
import { type SignalId } from './events.js';
import type { CacheSweep } from './cache/disk-port.js';
import type { HandlerOutput, Patch, RegisteredModule } from './main-contract.js';
import type { MainDeps } from './main-deps.js';
/** 登记校验：id 非空且不重复、`on[]` 每条都在清单里且不重复、`requires/provides` 非空串、`handle` 是函数。 */
export declare function assertModule(module: RegisteredModule): void;
/** 分派表：每个信号 id 都出现在表里（没人听＝`[]`），表由 `on[]` 反向生成，不手写。 */
export declare function buildDispatch(modules: readonly RegisteredModule[]): Readonly<Record<SignalId, readonly string[]>>;
/** 校验过的一条 emit（`id` 已收窄为清单里的信号）。 */
interface CheckedEmit {
    readonly id: SignalId;
    readonly trigger?: string;
    readonly payload?: Readonly<Record<string, unknown>>;
}
/** 校验一个 `handle` 产出：形状对不对、`patch` 有没有越界、`emits` 是不是清单里的信号。 */
export declare function readOutput(moduleId: string, output: HandlerOutput): {
    readonly patch: readonly Patch[];
    readonly emits: readonly CheckedEmit[];
};
/** 把一个未知返回值**当读数看**：形如 `CacheSweep` 才取；否则 `null`（不把「返回了个东西」当「清了」。） */
export declare function asSweep(value: unknown): CacheSweep | null;
/**
 * 过期清理要扫哪个目录：**只认注入的 `cacheRoot`**（〔H35·F1〕删掉 `CACHE_ROOT` 缺省那一档）。
 * 端口既不自报根、又没实现 `expire` 时，本件仍按注入的根自扫——`rootSource` 恒为 `'cacheRoot'`
 * （不再有「`default`＝本件只是猜」的状态；要给别的根就注入别的 `cacheRoot`）。
 */
export declare function sweepRootOf(deps: MainDeps): {
    readonly root: string;
    readonly source: 'cacheRoot';
};
export {};
