#!/usr/bin/env node
/**
 * tool/package-standalone.mjs —— 把 alforiack（方寸心云 / Alforiack）打包成自包含的独立插件 tarball。
 *
 * 为什么需要它：插件的 lib/*.js 以相对路径 `../../../app/dist/**` / `../../../app/data/**`
 * 引用仓库根目录的编译核心与数据（app/dist、app/data）。这些文件在仓库布局下可用，
 * 但 npm pack 只打包插件目录本身，装到别处后相对路径会断。本脚本把编译产物 vendor 进包内
 * 并把前缀改写成包内路径，得到一个可独立安装的 .tgz。
 *
 * 产物：<plugin>/release/alforiack-<version>.tgz
 * 用法：node tool/package-standalone.mjs [version]   （version 默认 1.0.3）
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const toolDir = dirname(fileURLToPath(import.meta.url));
const pluginDir = resolve(toolDir, '..');
const productDir = resolve(pluginDir, '..', '..');
const appDist = resolve(productDir, 'app', 'dist');
const appData = resolve(productDir, 'app', 'data');

const VERSION = process.argv[2] && /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(process.argv[2])
  ? process.argv[2]
  : '1.0.3';

const staging = resolve(pluginDir, '.build', 'standalone');
const releaseDir = resolve(pluginDir, 'release');

function fail(message) {
  console.error(`[package-standalone] ${message}`);
  process.exitCode = 1;
  throw new Error(message);
}

function walkFiles(root, current = root, acc = []) {
  for (const entry of readdirSync(current, { withFileTypes: true })) {
    const full = join(current, entry.name);
    if (entry.isDirectory()) walkFiles(root, full, acc);
    else acc.push(full);
  }
  return acc;
}

function rewriteFile(file, replacements) {
  const original = readFileSync(file, 'utf8');
  let next = original;
  for (const [from, to] of replacements) {
    next = next.split(from).join(to);
  }
  if (next !== original) writeFileSync(file, next, 'utf8');
}

// 定位 npm CLI（避免受 PowerShell 执行策略影响，直接跑 npm-cli.js）。
function resolveNpmCli() {
  if (typeof process.env.npm_execpath === 'string' && existsSync(process.env.npm_execpath)) {
    return process.env.npm_execpath;
  }
  const candidate = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  if (existsSync(candidate)) return candidate;
  const fallback = join(dirname(process.execPath), 'npm-cli.js');
  if (existsSync(fallback)) return fallback;
  return null;
}

function buildStandalone() {
  if (!existsSync(appDist)) fail(`缺 app/dist：${appDist}`);
  if (!existsSync(appData)) fail(`缺 app/data：${appData}`);
  const srcPkg = JSON.parse(readFileSync(join(pluginDir, 'package.json'), 'utf8'));

  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });
  mkdirSync(releaseDir, { recursive: true });

  // 1) 运行时代码：入口 / client / patch / README / lib。
  for (const name of ['index.js', 'client.js', 'cordis.patch.yml']) {
    cpSync(join(pluginDir, name), join(staging, name));
  }
  const readme = join(pluginDir, 'README.md');
  if (existsSync(readme)) cpSync(readme, join(staging, 'README.md'));
  for (const name of ['LICENSE', 'NOTICE']) {
    const licenseFile = join(productDir, name);
    if (!existsSync(licenseFile)) fail(`缺 ${name}：${licenseFile}`);
    cpSync(licenseFile, join(staging, name));
  }
  const localeDir = join(pluginDir, 'locale');
  if (existsSync(localeDir)) cpSync(localeDir, join(staging, 'locale'), { recursive: true });
  const promptsDir = join(productDir, 'prompts');
  if (existsSync(promptsDir)) cpSync(promptsDir, join(staging, 'prompts'), { recursive: true });
  cpSync(join(pluginDir, 'lib'), join(staging, 'lib'), { recursive: true });

  // 2) vendor 编译核心与数据件。
  cpSync(appDist, join(staging, 'app', 'dist'), { recursive: true });
  cpSync(appData, join(staging, 'app', 'data'), { recursive: true });

  // 2b) 运行时依赖 flexsearch 随包携带（编译核心 TOKEN-INDEX 引用它）。
  const flexsearchDir = join(productDir, 'node_modules', 'flexsearch');
  if (!existsSync(flexsearchDir)) fail(`缺 node_modules/flexsearch：${flexsearchDir}`);
  cpSync(flexsearchDir, join(staging, 'node_modules', 'flexsearch'), { recursive: true });
  const flexsearchPkg = JSON.parse(readFileSync(join(flexsearchDir, 'package.json'), 'utf8'));

  // 3) 改写相对路径：lib/*.js 的 ../../../app/dist|data → ../app/dist|data；index.js 的 ../../app/data → ./app/data。
  const libDir = join(staging, 'lib');
  for (const file of walkFiles(libDir).filter((f) => f.endsWith('.js'))) {
    rewriteFile(file, [
      ["'../../../app/dist/", "'../app/dist/"],
      ['"../../../app/dist/', '"../app/dist/'],
      ['`../../../app/dist/', '`../app/dist/'],
      ["'../../../app/data/", "'../app/data/"],
      ['"../../../app/data/', '"../app/data/'],
      ['`../../../app/data/', '`../app/data/'],
    ]);
  }
  rewriteFile(join(staging, 'index.js'), [
    ["'../../app/data/", "'./app/data/"],
    ['"../../app/data/', '"./app/data/'],
    ['`../../app/data/', '`./app/data/'],
  ]);

  // 4) 独立 package.json：去掉 private/scripts，写版本与 files。
  const standalonePkg = {
    name: srcPkg.name,
    version: VERSION,
    description: srcPkg.description,
    license: srcPkg.license,
    type: 'module',
    main: './index.js',
    exports: srcPkg.exports,
    files: ['index.js', 'client.js', 'cordis.patch.yml', 'lib', 'app/dist', 'app/data', 'prompts', 'locale', 'README.md', 'LICENSE', 'NOTICE'],
    dependencies: { flexsearch: flexsearchPkg.version },
    bundledDependencies: ['flexsearch'],
    ...(srcPkg.engines === undefined ? {} : { engines: srcPkg.engines }),
    dsh: srcPkg.dsh,
  };
  writeFileSync(join(staging, 'package.json'), `${JSON.stringify(standalonePkg, null, 2)}\n`, 'utf8');

  // 5) npm pack。
  const npmCli = resolveNpmCli();
  if (npmCli === null) fail('找不到 npm CLI（npm-cli.js）；请确认 node 安装带 npm');
  execFileSync(process.execPath, [npmCli, 'pack', '--pack-destination', releaseDir], {
    cwd: staging,
    stdio: ['ignore', 'ignore', 'inherit'],
  });

  const tarball = join(releaseDir, `${srcPkg.name}-${VERSION}.tgz`);
  if (!existsSync(tarball)) fail(`npm pack 没有产出预期文件：${tarball}`);

  const bytes = statSync(tarball).size;
  const fileCount = walkFiles(staging).length;
  return {
    tarball,
    bytes,
    fileCount,
    version: VERSION,
    staging,
  };
}

const summary = buildStandalone();
console.log(JSON.stringify(summary, null, 2));

