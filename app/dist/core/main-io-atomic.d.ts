/** 原子写要用的 `rename`：`adapters/node-builtins.d.ts` 未声明（同 `core/snapshot.ts` 的补声明，可合并）。 */
declare module 'node:fs' {
    function renameSync(from: string, to: string): void;
}
/**
 * **原子写文本**（`.tmp` → `rename` → 回读逐字校验）：与 `core/cache/atomic.ts:writeJsonAtomic` 同一手法，
 * 只是内容是原样文本（`steps.jsonl` 追加、日记正文都要它）。失败 ⇒ 清掉 `.tmp` 后原样上抛。
 */
export declare function writeTextAtomic(file: string, text: string): number;
/** **原子追加一行**：读旧文 → 追加 → 整份原子重写（单写手 ⇒ 不并发追加；坏行不影响旧行可读）。 */
export declare function appendLineAtomic(file: string, line: string): number;
/**
 * **原子追加原文**（`MainIo.writeText(mode='append')` 的实现）：读旧文 → 接上调用方给的原文 → 整份原子重写。
 * 与 `appendLineAtomic` 的差别只有一处：**本函数不补换行**（调用方的文本自己带 `\n`；
 * 潜意识链的两份日志都是「一行一笔、行尾自带 `\n`」⇒ 逐字保持改前字节）。
 */
export declare function appendRawAtomic(file: string, text: string): number;
