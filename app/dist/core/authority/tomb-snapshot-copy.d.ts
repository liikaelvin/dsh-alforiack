import type { AscensionAttempt } from './ascension-flow.js';
declare module 'node:fs' {
    function renameSync(from: string, to: string): void;
}
/** §四：副本目录（与 `snapshot.ts` 的 `SNAPSHOT_FILE` 同基准＝工作区根）。 */
export declare const TOMB_COPY_DIR = "app/runtime/tomb";
/** `tomb/<id>.json`：`id` 只当文件名 ⇒ 禁分隔符与 `..`（防穿越）。 */
export declare function tombCopyPath(id: string, dir?: string): string;
/** 复制回执：**只含读数**（路径／字符数／原文指纹），不含句柄、不含 attempt/grant。 */
export interface TombSnapshotCopy {
    readonly kind: 'tomb-snapshot-copy';
    readonly id: string;
    readonly path: string;
    readonly chars: number;
    readonly fingerprint: string;
    readonly readonly: true;
}
/** §四 复制：源缺 ⇒ 抛（§一 不造值）→ `.tmp` → `rename` → 回读逐字比对，不等即抛。 */
export declare function copySnapshotToTomb(id: string, snapshotFile?: string, dir?: string): TombSnapshotCopy;
/** 复制点＝飞升落盘：未授予 `grant` ⇒ 抛（不飞升不产生墓碑）。 */
export declare function sealAscendedSnapshot(attempt: AscensionAttempt, id: string, snapshotFile?: string, dir?: string): TombSnapshotCopy;
/** 墓碑面读副本（§四「只读这份」）：深冻结，无写路径；缺文件／坏 JSON ⇒ 抛。 */
export declare function readTombCopy(id: string, dir?: string): unknown;
