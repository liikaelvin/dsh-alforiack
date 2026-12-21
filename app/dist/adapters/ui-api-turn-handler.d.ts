/**
 * `ui-api-turn-handler.ts` —— **`POST /turn`**（去重 → 抓取 → 统一装配 → 前台落盘）。
 */
import { UiWriteApiConfig } from './ui-api-config.js';
export declare function turnHandler(config: UiWriteApiConfig, request: {
    readonly body?: unknown;
}): Promise<unknown>;
