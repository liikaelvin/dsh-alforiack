/**
 * core/cache/atomic.ts —— **缓存落盘：原子写（`.tmp` → `rename`）＋ 写后回读逐字校验**（A2 新件）
 *
 * ## 出处
 * - 批任务 A2：「原子写（`.tmp`→rename）；…自测：…原子写中途失败不留半份」。
 * - 同仓既有写法：`core/snapshot.ts` 的 `writeAtomic`（`.tmp` → `rename` → 回读比对）。
 *
 * ## 为什么带 io 口（口径：**团队构造**）
 * 「中途失败不留半份」要能**真跑**证明，就得能在一处注入失败。故本件把六个 fs 调用收进 `AtomicIo`，
 *   默认用真 fs（`NODE_IO`）；自测换一份「`renameSync` 必抛」的 io，即可验「目标文件不动、临时文件不残留」。
 *   这是**可测缝**，不是给生产留后门：调用方不传 io 时行为与 `snapshot.ts:writeAtomic` 同构。
 *
 * ## 数值纪律
 * 本件不含任何数值；不取墙钟、不设重试次数、不设超时。
 */
declare module 'node:fs' {
    function renameSync(from: string, to: string): void;
    /** 目录列举（**只给文件名**，不带 `Dirent`）：`disk-port.ts` 的过期扫描与 `lock.ts` 的竞争扫都走注入的 io。 */
    function readdirSync(path: string): readonly string[];
}
/** 七个 fs 调用的最小口子（只为可测；生产用 `NODE_IO`）。 */
export interface AtomicIo {
    readonly existsSync: (path: string) => boolean;
    readonly mkdirSync: (path: string, options: {
        recursive: true;
    }) => void;
    readonly writeFileSync: (path: string, text: string) => void;
    readonly renameSync: (from: string, to: string) => void;
    readonly readFileSync: (path: string, encoding: 'utf8') => string;
    readonly rmSync: (path: string, options: {
        force: true;
    }) => void;
    /** 目录里的文件名（目录不存在 ⇒ 空数组，由实现方决定；`NODE_IO` 交给 `readdirSync`）。 */
    readonly readdirSync: (path: string) => readonly string[];
}
/** 真 fs（与 `snapshot.ts`／`trace-store.ts` 同一批调用，全同步）。 */
export declare const NODE_IO: AtomicIo;
/** 一次原子写的结果（`chars` 为落盘字符数，`verified` 为「回读逐字相同」）。 */
export interface AtomicWrite {
    readonly path: string;
    readonly chars: number;
    readonly verified: boolean;
}
/**
 * 原子写 JSON：序列化 → 写 `<file>.tmp` → `rename` 覆盖 → **回读逐字比对**。
 * 任一步抛 ⇒ 尽力删掉 `.tmp`（`force: true`，不存在也不报），**目标文件保持原样**；异常原样上抛（不吞）。
 */
export declare function writeJsonAtomic(file: string, value: unknown, io?: AtomicIo): AtomicWrite;
/** 读 JSON：**缺文件 ⇒ `null`**（不是空对象，不补默认结构）；坏 JSON ⇒ 抛（不静默覆盖别人的文件）。 */
export declare function readJsonFile(file: string, io?: AtomicIo): unknown;
