/**
 * core/memory/topic-agent-shared.ts —— 拆分后的公共小件：本域报错前缀与对象判定（唯一一份实现）。
 */
/** 本域统一报错前缀（原文逐字）。 */
export declare function fail(message: string): never;
/** 普通对象判定（数组与 null 都不算）。 */
export declare const isRecord: (value: unknown) => value is Record<string, unknown>;
/** 去空白后取串；非字符串／空串 ⇒ `null`。 */
export declare function trimmedOrNull(value: unknown): string | null;
