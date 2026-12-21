/**
 * `ui-api-tidy-boundary.ts` —— **后台整理边界件**（读／深合并／并进前台那一次断面写）。
 */
import { type Snapshot } from '../core/snapshot.js';
import { type TidyBoundaryRecord } from './ui-api-wired.js';
/**
 * 〔双泵·单写者〕**读后台边界件**（`state/tidy-boundary.json`）。
 *
 * - 文件不在 ⇒ `null`（一次都没整理过，**不是错误**）；
 * - 有文件但形状坏（`schema` 不符／字段类型不对）⇒ **抛**（坏块不静默当「没有边界」）。
 *
 * 谁写谁读：后台泵写（`postTurnWork` 末尾，经 `main.io.writeText('state', …)`）；
 * 前台 `/turn` 每轮开头读一次，并进那一轮**唯一一次** snapshot 写。
 */
export declare function readTidyBoundaryFile(file: string): TidyBoundaryRecord | null;
/** 深合并（对象递归、其余整段替换；`undefined` 跳过）——只用于边界件的补丁累积。 */
export declare function deepPatchMerge(base: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown>;
/**
 * 〔双泵·单写者〕**前台把后台的补丁并进本轮断面对象**（在**那唯一一次** `writeSnapshot` 之前）。
 *
 * 只并 `character` 那几格（`lastTidyAt`／`lastTidyGap`／`affectionBase`）——它们都是 `writeSnapshot` 的
 * `ordered()` 会搬的键；`initParams` 补丁走它自己的写口（见 `turnHandler` 里那一行）。
 */
export declare function withTidyBoundary(snapshot: Snapshot, boundary: TidyBoundaryRecord | null): {
    readonly snapshot: Snapshot;
    readonly applied: readonly string[];
};
