/**
 * lib/idle-capabilities.js —— 自主行动授权的能力映射（纯函数）
 *
 * 重要：DSH 的 tools.schemas(agent) 目前只给 name/description/parameters，
 * 不带插件/MCP 来源。所以这里按可验证的命名约定 + 显式映射分组：
 *   - MCP: mcp__<server>__<tool> → mcp:<server>
 *   - 已知内置/角色工具 → 显式 capability
 *   - 第三方插件：稳定命名空间前缀（如 taskboard_*、context_lens_*）
 *   - 无法可靠归组的工具 → tool:<name>，并标记 mapped:false（不静默扩大授权）
 *
 * 授权单位是 capability，不是工具；这个模块只做映射，不读盘/不授权/不写盘。
 */
export const IDLE_CAPABILITY_SCHEMA = 'xinyun-idle-capability/v1';

const ROLE_TOOL_NAMES = new Set([
  'edit_cognition', 'memory_recall', 'cognition_read', 'diary_read',
  'lexicon_query', 'lexicon_remember', 'request_sleep',
]);

const BUILTIN_TOOLS = Object.freeze({
  working_directory: { capabilityId: 'builtin:workspace', label: '工作区与目录' },
  list_mcp_resources: { capabilityId: 'builtin:mcp-resources', label: 'MCP 资源读取' },
  list_mcp_resource_templates: { capabilityId: 'builtin:mcp-resources', label: 'MCP 资源读取' },
  read_mcp_resource: { capabilityId: 'builtin:mcp-resources', label: 'MCP 资源读取' },
});

const NAMESPACE_LABELS = Object.freeze({
  taskboard: { capabilityId: 'plugin:taskboard', label: '任务看板' },
  context_lens: { capabilityId: 'plugin:context-lens', label: '上下文透镜' },
});

const MCP_LABELS = Object.freeze({
  wincu: '电脑操控',
  agworker: 'Agent 委派',
});

// 这些前缀只说明动作，不足以稳定归组一个插件能力。
const GENERIC_PREFIXES = new Set([
  'get', 'set', 'list', 'read', 'write', 'edit', 'create', 'delete', 'remove',
  'update', 'search', 'find', 'run', 'start', 'stop', 'open', 'close', 'move',
  'click', 'wait', 'send', 'add', 'query', 'call', 'check', 'view', 'show',
  'use', 'tool', 'mcp', 'exec', 'execute',
]);

const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';

function labelFor(capabilityId, source, explicitLabels) {
  if (isNonEmptyText(explicitLabels?.[capabilityId])) return explicitLabels[capabilityId].trim();
  const known = {
    'xinyun-role': '角色自身能力',
    'mcp:wincu': '电脑操控',
    'mcp:agworker': 'Agent 委派',
    'plugin:taskboard': '任务看板',
    'plugin:context-lens': '上下文透镜',
    'builtin:workspace': '工作区与目录',
    'builtin:mcp-resources': 'MCP 资源读取',
  };
  if (known[capabilityId]) return known[capabilityId];
  if (source === 'mcp') {
    const server = capabilityId.slice('mcp:'.length);
    return MCP_LABELS[server] ?? `MCP 能力：${server}`;
  }
  if (source === 'namespace') return `插件能力：${capabilityId.slice('plugin:'.length)}`;
  return `工具：${capabilityId.slice('tool:'.length)}`;
}

/**
 * 把一个工具名映射到能力。
 * @param {string} toolName
 * @param {{override?: Record<string,string>, labels?: Record<string,string>}} [options]
 */
export function capabilityOfToolName(toolName, options = {}) {
  if (!isNonEmptyText(toolName)) throw new Error('capabilityOfToolName 需要非空工具名');
  const name = toolName.trim();
  const overrideId = options.override && Object.prototype.hasOwnProperty.call(options.override, name)
    ? options.override[name]
    : null;
  if (isNonEmptyText(overrideId)) {
    return {
      schema: IDLE_CAPABILITY_SCHEMA,
      tool: name,
      capabilityId: overrideId.trim(),
      label: labelFor(overrideId.trim(), 'explicit', options.labels),
      source: 'explicit',
      mapped: true,
    };
  }

  if (name.startsWith('mcp__')) {
    const parts = name.split('__');
    if (parts.length >= 3 && parts[0] === 'mcp' && isNonEmptyText(parts[1])) {
      const capabilityId = `mcp:${parts[1]}`;
      return {
        schema: IDLE_CAPABILITY_SCHEMA,
        tool: name,
        capabilityId,
        label: labelFor(capabilityId, 'mcp', options.labels),
        source: 'mcp',
        mapped: true,
      };
    }
  }

  if (ROLE_TOOL_NAMES.has(name)) {
    return {
      schema: IDLE_CAPABILITY_SCHEMA,
      tool: name,
      capabilityId: 'xinyun-role',
      label: labelFor('xinyun-role', 'role', options.labels),
      source: 'role',
      mapped: true,
    };
  }

  if (BUILTIN_TOOLS[name]) {
    const entry = BUILTIN_TOOLS[name];
    return {
      schema: IDLE_CAPABILITY_SCHEMA,
      tool: name,
      capabilityId: entry.capabilityId,
      label: labelFor(entry.capabilityId, 'builtin', options.labels),
      source: 'builtin',
      mapped: true,
    };
  }

  const knownNamespace = Object.keys(NAMESPACE_LABELS)
    .filter((prefix) => name.startsWith(`${prefix}_`))
    .sort((a, b) => b.length - a.length)[0];
  if (knownNamespace) {
    const known = NAMESPACE_LABELS[knownNamespace];
    return {
      schema: IDLE_CAPABILITY_SCHEMA,
      tool: name,
      capabilityId: known.capabilityId,
      label: labelFor(known.capabilityId, 'namespace', options.labels),
      source: 'namespace',
      mapped: true,
    };
  }

  const namespace = name.includes('_') ? name.slice(0, name.indexOf('_')) : '';
  if (namespace !== '' && namespace.length >= 3 && !GENERIC_PREFIXES.has(namespace.toLowerCase())) {
    const capabilityId = `plugin:${namespace}`;
    return {
      schema: IDLE_CAPABILITY_SCHEMA,
      tool: name,
      capabilityId,
      label: labelFor(capabilityId, 'namespace', options.labels),
      source: 'namespace',
      mapped: true,
    };
  }

  // 不能可靠归组的第三方工具：保留独立能力，明确标记未映射，不静默并组。
  const capabilityId = `tool:${name}`;
  return {
    schema: IDLE_CAPABILITY_SCHEMA,
    tool: name,
    capabilityId,
    label: labelFor(capabilityId, 'unmapped', options.labels),
    source: 'unmapped',
    mapped: false,
  };
}

/** 给候选数组补上能力字段（不修改入参）。 */
export function annotateToolCandidates(candidates, options = {}) {
  if (!Array.isArray(candidates)) throw new Error('annotateToolCandidates 需要数组');
  return candidates.map((candidate) => {
    if (candidate === null || typeof candidate !== 'object' || Array.isArray(candidate)) return candidate;
    const name = typeof candidate.name === 'string'
      ? candidate.name
      : (typeof candidate.id === 'string' ? candidate.id : '');
    if (!isNonEmptyText(name)) return { ...candidate };
    const capability = capabilityOfToolName(name, options);
    return {
      ...candidate,
      capabilityId: capability.capabilityId,
      capabilityLabel: capability.label,
      capabilitySource: capability.source,
      capabilityMapped: capability.mapped,
    };
  });
}

/** 把候选按能力聚合；每个能力内保留候选顺序。 */
export function groupToolCandidates(candidates, options = {}) {
  const annotated = annotateToolCandidates(candidates, options);
  const groups = new Map();
  for (const candidate of annotated) {
    if (!candidate || typeof candidate !== 'object' || typeof candidate.capabilityId !== 'string') continue;
    const entry = groups.get(candidate.capabilityId) ?? {
      capabilityId: candidate.capabilityId,
      label: candidate.capabilityLabel,
      source: candidate.capabilitySource ?? 'unmapped',
      mapped: candidate.capabilityMapped === true,
      tools: [],
    };
    entry.tools.push(candidate);
    groups.set(candidate.capabilityId, entry);
  }
  return [...groups.values()];
}

export default {
  IDLE_CAPABILITY_SCHEMA,
  capabilityOfToolName,
  annotateToolCandidates,
  groupToolCandidates,
};
