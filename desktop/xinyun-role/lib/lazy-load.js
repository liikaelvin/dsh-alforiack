/**
 * lib/lazy-load.js —— 同步延迟加载已编译核心模块（仅首次真正使用时才 import/require）
 *
 * 目的：插件 import 期只加载本插件轻量骨架与类型/常量，不加载 prompt 核心、编译链、
 * 分词/词表等重模块（也不读任何数据件）。这些模块多数只在已存在的同步 API 内被调用
 * （如 validateSpeech、validateArchive、advanceSnapshotState、recallMemories），
 * 无法改成 async 而不破坏现有同步签名，因此用 Node 的 ESM `require()` 做首次调用时的
 * 同步缓存加载（Node >= 22.12 默认支持 require(esm)）。
 *
 * 说明：
 *  - 相对路径以本文件所在目录（lib/）为基准；
 *  - 失败不缓存（下次可重试），错误原样抛出，不静默吞掉；
 *  - 只读代码模块，不读档案/数据件，也不写盘；资源清理由调用方生命周期负责。
 */
import { createRequire } from 'node:module';
import { ensureCompiledDataPaths } from './compiled-data-paths.js';

const requireFromLib = createRequire(import.meta.url);
const syncCache = new Map();

export function loadSync(specifier) {
  if (typeof specifier !== 'string' || specifier === '') {
    throw new TypeError('loadSync 需要非空模块标识符');
  }
  if (syncCache.has(specifier)) return syncCache.get(specifier);
  // 双保险：require 任何模块前确保已编译核心的数据路径钩子已就位（即使某个入口忘了先 import）。
  ensureCompiledDataPaths();
  const loaded = requireFromLib(specifier);
  syncCache.set(specifier, loaded);
  return loaded;
}

/** 仅测试/诊断使用：读取当前已缓存模块数量（不触发加载）。 */
export function syncLoadedCount() {
  return syncCache.size;
}
