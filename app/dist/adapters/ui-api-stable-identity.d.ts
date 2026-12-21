/**
 * `ui-api-stable-identity.ts` —— **稳定身份件**（只收初始化里不可变的生理事实）。
 */
/** 稳定身份件：只收初始化里**不可变**的生理事实；name/self_claim 可改，不收。 */
export declare function stableIdentityOfBlocks(blocks: Record<string, unknown>): Record<string, string> | null;
export declare function writeStableIdentity(blocks: Record<string, unknown>, at: number): void;
export declare const STABLE_IDENTITY_FILE = "app/runtime/identity.json";
