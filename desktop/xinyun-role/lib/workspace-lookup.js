/**
 * lib/workspace-lookup.js —— 跨 DSH 0.3 / 0.4 按目录认领 workspace 的只读查询
 *
 * DSH 0.3 的 Workspace 带 `path`；0.4 起 `Workspace.path` 被移除，目录归默认环境：
 *   registry.resolveByPath(path) → Workspace（新主查询口）
 *   registry.environments.mainDirectory(workspace.defaultEnvironmentId) → 目录
 * 两者都只读、不创建、不迁移。找不到返回 null；具体宿主查询抛错交由调用方按原策略处理。
 */
import { resolve } from 'node:path';

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';

function pathKey(value) {
  const resolved = resolve(value);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/** 读取一个 Workspace 的目录；兼容 0.3 的 path 与 0.4 的默认环境。 */
export function workspaceDirectoryOf(registry, workspace) {
  if (!isRecord(workspace)) return null;
  const direct = workspace.path ?? workspace.rootPath ?? workspace.workspacePath ?? workspace.cwd;
  if (isNonEmptyText(direct)) return direct;
  const environmentId = workspace.defaultEnvironmentId;
  const environments = isRecord(registry) ? registry.environments : null;
  if (isNonEmptyText(environmentId) && isRecord(environments) && typeof environments.mainDirectory === 'function') {
    try {
      const directory = environments.mainDirectory(environmentId);
      if (isNonEmptyText(directory)) return directory;
    } catch { /* 继续用其它兼容形状；调用方最终会得到找不到 */ }
  }
  return null;
}

/** 按目录认领已有 workspace；DSH 0.3 / 0.4 的查询口与列表形状均兼容。 */
export async function findWorkspaceByPath(registry, workspacePath) {
  if (!isRecord(registry) || !isNonEmptyText(workspacePath)) return null;
  const target = pathKey(workspacePath);
  for (const name of ['resolveByPath', 'findByPath', 'getByPath', 'findWorkspaceByPath']) {
    if (typeof registry[name] !== 'function') continue;
    try {
      const found = await registry[name](workspacePath);
      if (found) return found;
    } catch { /* 目录不存在等宿主拒绝时继续只读查询，不为查找建目录 */ }
  }
  for (const name of ['list', 'listWorkspaces', 'getAll', 'getWorkspaces']) {
    if (typeof registry[name] !== 'function') continue;
    try {
      const value = await registry[name]();
      const listed = Array.isArray(value)
        ? value
        : (Array.isArray(value?.workspaces) ? value.workspaces : (Array.isArray(value?.items) ? value.items : []));
      for (const item of listed) {
        const directory = workspaceDirectoryOf(registry, item);
        if (isNonEmptyText(directory) && pathKey(directory) === target) return item;
      }
      return null;
    } catch { /* 继续试下一个列表口 */ }
  }
  if (Array.isArray(registry.workspaces)) {
    for (const item of registry.workspaces) {
      const directory = workspaceDirectoryOf(registry, item);
      if (isNonEmptyText(directory) && pathKey(directory) === target) return item;
    }
  }
  return null;
}

export default { workspaceDirectoryOf, findWorkspaceByPath };
