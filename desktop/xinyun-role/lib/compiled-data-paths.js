/**
 * lib/compiled-data-paths.js —— 让已编译核心按产品 dataDir 读取数据件（不依赖进程 cwd）
 *
 * 原软件 `app/dist/**` 里若干模块在装载期或函数体内直接 `readFileSync('app/data/...')`。
 * 插件可能运行在任意工作目录（DSH 进程 cwd 不等于产品根）；这里用 Node 的同步模块装载钩子：
 *  - resolve：给已编译模块 URL 加稳定查询标记，绕开进程里先前失败装载留下的 ESM 错误缓存
 *    （热重载 / 旧版本 human-init 曾按 cwd 装载 preset-gen 失败时尤其关键）；
 *  - load：只把已编译模块源码里的 `'app/data/` 字面量锚定到插件相对定位（或显式配置）的
 *    `product/app/data/`。
 * 不改算法、不改数值、不复制实现；仅替换数据件路径前缀，不 chdir。
 */
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

const DEFAULT_DATA_DIR = fileURLToPath(new URL('../../../app/data/', import.meta.url)).replace(/\\/gu, '/');
const DATA_HOOK_PARAM = 'xinyun-data-paths';
const DATA_HOOK_VALUE = '1';
/** 〔creed 提示词取料〕显式 dataDir 锚点：compiled `core/prompt/prompt-files.js` 找不到 cwd 相对路径时回落到它。 */
const DATA_DIR_ANCHOR_KEY = Symbol.for('xinyun.role.compiledDataDir');

let anchorDir = DEFAULT_DATA_DIR.replace(/\/?$/u, '/');
let hooksInstalled = false;

function publishAnchor() {
  try { globalThis[DATA_DIR_ANCHOR_KEY] = anchorDir; } catch { /* 全局不可写时保持原样 */ }
}

function normalizeDataDir(dataDir) {
  return String(dataDir).replace(/\\/gu, '/').replace(/\/?$/u, '/');
}

function isCompiledUrl(url) {
  return typeof url === 'string'
    && url.startsWith('file:')
    && (url.includes('/app/dist/core/') || url.includes('/app/dist/adapters/'));
}

/**
 * 只给 compiled `prompt-files.js` 增加显式 dataDir 仓根候选；不改 records/pack 路径。
 */
function applyCompiledSourcePatches(url, source) {
  if (typeof url !== 'string' || !isCompiledUrl(url)) return { source, changed: false };
  const lower = url.toLowerCase();
  let next = source;
  // 〔creed 绑定提示词〕原 `prompt-files.js` 只从 cwd 上溯 ≤4 层找 `prompts/*.md`；插件进程 cwd 不固定，
  // 这里只在候选表末尾追加一个显式 dataDir 的仓根锚点（`<dataDir>/../..`，与 memory-v2 读整理提示词同构），
  // 不改原候选顺序/层数；cwd 里也找不到时才命中，调用方 chdir 空目录也能解析到显式 dataDir 的提示词。
  if (lower.includes('/core/prompt/prompt-files.js')) {
    const candidateNeedle = '    return Object.freeze(candidates);\n}';
    if (next.includes(candidateNeedle) && !next.includes('xinyun.role.compiledDataDir')) {
      next = next.replace(candidateNeedle, [
        '    {',
        '        const anchor = globalThis[Symbol.for(\'xinyun.role.compiledDataDir\')];',
        '        if (typeof anchor === \'string\' && anchor !== \'\') {',
        '            const fallback = join(join(anchor, \'..\', \'..\'), relative);',
        '            if (!candidates.includes(fallback)) candidates.push(fallback);',
        '        }',
        '    }',
        '    return Object.freeze(candidates);',
        '}',
      ].join('\n'));
    }
  }
  return { source: next, changed: next !== source };
}

/**
 * 安装（幂等）数据路径钩子；显式传入 dataDir 时更新锚点（插件配置优先，缺省为模块相对的 DEFAULT_DATA_DIR）。
 * 无参调用只做安装/确保，不把已配置的锚点重置回默认。
 */
export function ensureCompiledDataPaths(dataDir) {
  if (typeof dataDir === 'string' && dataDir.trim() !== '') {
    anchorDir = normalizeDataDir(dataDir.trim());
    publishAnchor();
  }
  if (hooksInstalled) return;
  if (typeof registerHooks !== 'function') return;
  try {
    registerHooks({
      resolve(specifier, context, nextResolve) {
        const result = nextResolve(specifier, context);
        const url = result?.url;
        if (!isCompiledUrl(url)) return result;
        try {
          const parsed = new URL(url);
          if (parsed.searchParams.get(DATA_HOOK_PARAM) === DATA_HOOK_VALUE) return result;
          parsed.searchParams.set(DATA_HOOK_PARAM, DATA_HOOK_VALUE);
          // Windows 大小写不敏感：文件名 stem 改大写使 URL 字符串不同于先前失败缓存（query 对 require(esm) 仍会命中旧缓存）。
          // 必须保留扩展名 `.js` 的小写形式；Node 的 ESM 格式识别对 `.JS` 会报 ERR_UNKNOWN_FILE_EXTENSION。
          if (process.platform === 'win32') {
            const parts = parsed.pathname.split('/');
            const file = parts.pop();
            if (file !== '') {
              const dot = file.lastIndexOf('.');
              const stem = dot > 0 ? file.slice(0, dot) : file;
              const ext = dot > 0 ? file.slice(dot) : '';
              parts.push(stem.toUpperCase() + ext);
            }
            parsed.pathname = parts.join('/');
          }
          return { ...result, url: parsed.href };
        } catch {
          return result;
        }
      },
      load(url, context, nextLoad) {
        const result = nextLoad(url, context);
        if (!isCompiledUrl(url) || result.source === undefined) return result;
        let source = typeof result.source === 'string'
          ? result.source
          : Buffer.from(result.source).toString('utf8');
        let changed = false;
        if (source.includes("'app/data/")) {
          source = source.replaceAll("'app/data/", `'${anchorDir}`);
          changed = true;
        }
        // Windows：node:path 的 join(base, absolute) 会把绝对路径拼在 cwd 后面（非法路径）；
        // 已编译数据件加载器里「从 cwd 向上找相对路径」的 join(base, relative) 改为 resolve(base, relative)，
        // 既保留原相对路径搜索语义，也让锚定后的绝对数据件路径在 Windows/POSIX 都可用。
        if (source.includes('join(base, relative)')) {
          source = source.replaceAll('join(base, relative)', 'resolve(base, relative)');
          if (/import\s*\{[^}]*\bjoin\b[^}]*\}\s*from\s*'node:path'/u.test(source)) {
            source = source.replace(
              /(import\s*\{)([^}]*)(\}\s*from\s*'node:path')/u,
              (match, head, names, tail) => (/\bresolve\b/u.test(names) ? match : `${head}${names}, resolve${tail}`),
            );
          } else if (!/import\s*\{[^}]*\bresolve\b[^}]*\}\s*from\s*'node:path'/u.test(source)) {
            source = `import { resolve } from 'node:path';\n${source}`;
          }
          changed = true;
        }
        const packed = applyCompiledSourcePatches(url, source);
        if (packed.changed) {
          source = packed.source;
          changed = true;
        }
        if (!changed) return result;
        return { ...result, source };
      },
    });
    hooksInstalled = true;
  } catch {
    // 宿主不支持 registerHooks 时保持原样；缺数据件会在调用原函数时可见抛错。
  }
}

publishAnchor();
ensureCompiledDataPaths(DEFAULT_DATA_DIR);

export { DEFAULT_DATA_DIR };
