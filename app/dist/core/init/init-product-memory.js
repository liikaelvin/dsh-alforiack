/**
 * core/init/init-product-memory.ts —— **初始化那一次也要落下产品读口的记忆库**（`f1`）
 *
 * ## 病根（`app/reports/e2e2-s012.md` §3.1／§4.1 实跑）
 * 真初始化三步之后，记忆只落在**兄弟名** `<断面目录>/memory-library.json`（`adapters/draft-store.ts:confirmDraft`
 * 的默认落点），而**产品读口**是 `app/runtime/memory.json`（`adapters/proactive-refresh.ts:PROACTIVE_MEMORY_FILE`
 * ＋`adapters/turn-assembly.ts:RUNTIME_MEMORY_FILE` 同一路径）。两者不是同一个文件 ⇒ 紧跟其后的 `POST /turn` 在
 * 「刷新主动表达率」这一步**真抛**：`刷新主动表达率缺文件（不补默认值）：app/runtime/memory.json`
 * （该抛点是口径：缺文件不补默认值，本件**不改**它）。
 *
 * ## 本件做什么（只搬条目，不造值）
 * 把初始化**已经写好的**那份记忆库（`memory-library.json`，条目由 `core/init/memory-seed.ts` 产出）**合并写**进
 * 产品读口（`app/runtime/memory.json`），走既有写口 `adapters/memory-store.ts:writeMemoryEntries`（按 `id` 合并、幂等、
 * 外来字段不抹）。**已存在 ⇒ 一个字都不写**（不覆盖既有库、不做迁移）。
 *
 * ## 边界
 * - **不新增写入口**：本件是函数，由既有「确认」那一步调用；落盘只走 `writeMemoryEntries`。
 * - **不派生、不校验语义**：条目的形状与文本归 `core/init/memory-seed.ts`，本件只搬。
 */
import { existsSync } from 'node:fs';
import { DEAD_ARCHIVE_NAME, MEMORY_LIBRARY_NAME, RUNTIME_MEMORY_FILE, siblingPath } from '../persist/paths.js';
/**
 * 把初始化那份记忆库搬进产品读口（**已存在 ⇒ 不写**）。
 * 来源库不存在 ⇒ 抛（`character.memory.count` 与 `memory.json` 都失去依据，不空档）。
 *
 * 〔deps-fix〕读／写盘改为**显式注入**（`io.readMemoryLibrary`／`io.writeMemoryEntries`，产品实现＝
 * `adapters/memory-store.ts` 的同名出口，由装配点 `adapters/ui-api.ts` 传）；本件不再 import 适配层。
 * 调用时序不变：`read` 一次 → `existsSync` 判在不在 → 不在才 `write` 一次。
 */
export function ensureInitProductMemory(input, io) {
    const libraryPath = siblingPath(input.snapshotPath, MEMORY_LIBRARY_NAME);
    const productPath = input.productMemoryFile ?? RUNTIME_MEMORY_FILE;
    const source = io.readMemoryLibrary(libraryPath);
    if (source === null) {
        throw new Error(`[init-memory] 初始化那份记忆库不存在（${libraryPath}）：产品读口 ${productPath} 无从落起（不空档、不造条目）；死档案同目录：${siblingPath(input.snapshotPath, DEAD_ARCHIVE_NAME)}`);
    }
    if (existsSync(productPath)) {
        return { path: productPath, libraryPath, existed: true, sourceEntries: source.entries.length, added: null, merged: null };
    }
    const write = io.writeMemoryEntries(productPath, source.entries, input.atSeconds);
    return { path: productPath, libraryPath, existed: false, sourceEntries: source.entries.length, added: Math.max(0, write.added), merged: Math.max(0, write.merged) };
}
//# sourceMappingURL=init-product-memory.js.map