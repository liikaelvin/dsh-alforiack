import type { VersionSource } from '../core/request-dispatch.js';
export interface RequestVersionSourceInput {
    /** 运行期根（`app/runtime`）：`file:<相对路径>` 相对它解析。 */
    readonly runtimeRoot: string;
    /** 片区根（缺省＝`<runtimeRoot>/cache`）。 */
    readonly cacheRoot?: string;
    /** 号发生器的落点（缺省＝`<runtimeRoot>/cache/seq.json`）。 */
    readonly seqFile?: string;
    /** 游标落点（缺省＝`<runtimeRoot>/cache/signals/cursor.json`）。 */
    readonly cursorFile?: string;
}
/** FNV-1a（32 位、无符号）：小文件够用，不引 Buffer、不读钟。 */
export declare function fingerprintOf(text: string): number;
export declare function createRequestVersionSource(input: RequestVersionSourceInput): VersionSource;
