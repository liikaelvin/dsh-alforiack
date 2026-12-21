/**
 * adapters/charter-runtime-shared.ts —— 常驻 runtime 各件共用的小判据（抛法／对象与数的形状）
 *
 * 只放三件：统一抛法（前缀标模块）＋ `isPlainObject`／`isFiniteNumber`。不读盘、不持状态。
 */
/** 统一抛法（同仓风格：前缀标模块；不合形状即抛，不兜底）。 */
export declare function fail(message: string): never;
export declare const isPlainObject: (value: unknown) => value is Record<string, unknown>;
export declare const isFiniteNumber: (value: unknown) => value is number;
