/**
 * `ui-api-turn-report.ts` —— **`POST /turn` 落盘之后的效应与响应组装**（聊天记录／行式剧本／采集样本／读数块）。
 *
 * 从 `turnHandler` 里整段搬出（顺序、判据、字段形状一字未改；每个失败都只记读数、不把这一轮判 500）。
 */
import type { BridgeRun } from './ui-api-wired.js';
import type { TurnBundleData } from './ui-api-turn-types.js';
import type { UiWriteApiConfig } from './ui-api-config.js';
import type { WxRefreshReading } from './wx-refresh.js';
import type { TidyBoundaryRecord } from './ui-api-wired.js';
import type { writeInitParams } from '../core/init/init-params.js';
import type { writeBaseBack } from './base-writeback.js';
import type { writeAxesBack } from './axis-writeback.js';
import type { withTidyBoundary } from './ui-api-tidy-boundary.js';
import type { UserWho, MessageIdSource } from './user-said.js';
/** 这一轮在入口里已经算好的东西（整段搬出只为单文件 ≤400 行，值不重算）。 */
interface TurnResponseInput {
    readonly config: UiWriteApiConfig;
    readonly log: (line: string) => void;
    readonly bundle: TurnBundleData;
    readonly toolRun: {
        readonly messages: readonly string[];
        readonly response: string;
        readonly reading: Record<string, unknown>;
    };
    readonly turnStartedAt: number;
    readonly messageId: string;
    readonly who: UserWho;
    readonly message: {
        readonly messageId: string;
        readonly source: MessageIdSource;
    };
    readonly run: BridgeRun;
    readonly fromTeacher: boolean;
    readonly sentence: string;
    readonly wxRefresh: WxRefreshReading;
    readonly baseWriteback: ReturnType<typeof writeBaseBack> | null;
    readonly axesWriteback: ReturnType<typeof writeAxesBack> | null;
    readonly boundaryApplied: ReturnType<typeof withTidyBoundary>;
    readonly tidyBoundaryRead: {
        readonly record: TidyBoundaryRecord | null;
        readonly error: string | null;
    };
    readonly boundaryInitParams: ReturnType<typeof writeInitParams> | null;
}
export declare function turnResponseOf(input: TurnResponseInput): Promise<unknown>;
export {};
