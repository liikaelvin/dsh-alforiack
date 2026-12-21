/**
 * core/numeric/handlers/payload.ts —— handler 的**入参取值纪律**（不填默认值）
 *
 * 六个模块的 `handle({signal, cache, now})` 都从 `signal.payload` 取**装配层已经取好的值**：
 * 数值层不读盘（D1）、不猜缺项、也不把「缺字段」当 0／空表。故本件只做三件事：
 * 1. 取字段——缺键即**抛**，点名谁缺什么；
 * 2. 形状校验——必须是对象／数组／有限数，否则抛；
 * 3. 不提供任何默认值（本件没有一处字面量参与取值）。
 */
/** 取 payload 上的键；**缺键即抛**（不按 undefined 顶，也不回退默认值）。 */
export declare function requireField(payload: Readonly<Record<string, unknown>>, key: string, who: string): unknown;
/** 取可选键：缺 ⇒ `undefined`（存在性由调用方自己判；本件不代拟值）。 */
export declare function optionalField(payload: Readonly<Record<string, unknown>>, key: string): unknown;
/** 必须是有键对象（数组／null 不算）。 */
export declare function asRecord(value: unknown, who: string, what: string): Readonly<Record<string, unknown>>;
/** 必须是有限数。 */
export declare function asFiniteNumber(value: unknown, who: string, what: string): number;
/** 必须是非空串。 */
export declare function asNonEmptyString(value: unknown, who: string, what: string): string;
/** 必须是「记录 → 有限数」的表（键值表；空表允许 —— 空不是缺）。 */
export declare function asNumberRecord(value: unknown, who: string, what: string): Readonly<Record<string, number>>;
