/**
 * core/init/memory-library-io.ts —— **记忆库读写口的注入形状**（只有类型，无 I/O、无常量）
 *
 * 〔deps-fix〕`core/init/{init-product-memory,init-snapshot-complete,snapshot-selfcheck}.ts` 原来直接
 * import `adapters/memory-store.ts` 的 `readMemoryLibrary`／`writeMemoryEntries`（core→adapters 反向依赖）。
 * 按「读盘／写盘变显式入参、由装配点传入」处置：三个 core 函数各收一个 io 对象，类型在**本件**声明。
 * 装配点＝`adapters/ui-api.ts`（唯一调用方，产品实现＝`adapters/memory-store.ts` 的同名导出）。
 *
 * 为什么类型放 core：接口只用 core 的 `MemorySeedEntry` 形状；适配层实现（`MemoryLibraryFile` 等）
 * 结构上满足这些类型 ⇒ 不需要把适配层类型搬进 core，也不产生第二份实现。
 */
export {};
//# sourceMappingURL=memory-library-io.js.map