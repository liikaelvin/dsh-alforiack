/**
 * adapters/ui-api-wired-turn-chain.ts —— 六段片区（wall→appraisal→emotion→affection→expression→speech→turn-write）
 * 的装配侧喂入参＋端口：数只从断面／数据件／既有实现体来，端口接产品实现（本件只装配）。
 *
 * 从 `ui-api-wired.ts` 按职责拆出；`turnChainWiringOf` 再按「入参／端口／出话」三段拆到 ≤80 行，
 * 判定、顺序与错误文案逐字未改。
 */
import { type TurnChainOptions } from '../core/modules/turn-chain.js';
import type { CachePort } from '../core/main.js';
import type { ClockSource } from '../ports/clock.js';
/** 〔H35·F5〕装配点要的那三样（缓存读口／钟／日志）；快照文件由本层给产品常量（调用方要换盘走 `chdir`，与既有件同口径）。 */
export interface TurnChainFeedDeps {
    readonly cache: CachePort;
    readonly clock: ClockSource;
    readonly log: (line: string) => void;
    /** 断面文件（缺省＝`core/snapshot.ts:SNAPSHOT_FILE`，与 `/turn` 读同一个文件）。 */
    readonly snapshotFile?: string;
}
/**
 * 〔H35·F5〕造 `createTurnChainSpecs` 的挂载选项（`inputs` ＋ `ports`）。
 * 建桥时装一次；`inputs()` 每段进来刷新本拍上下文，`ports` 读同一个闭包（不读模块、不自定位）。
 */
export declare function turnChainWiringOf(deps: TurnChainFeedDeps): TurnChainOptions;
