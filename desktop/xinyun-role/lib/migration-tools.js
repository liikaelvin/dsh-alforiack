/**
 * lib/migration-tools.js —— 白板迁移期给角色的三件工具。
 *
 * 只提供一个窄口：写草稿、看清单、封存。真正的权限边界和最终建档由 ArchiveAdmin 决定；
 * 迁移结束后这些工具即使仍留在 agent scope 里也会拒绝写入。
 */
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const messageOf = (error) => (error instanceof Error ? error.message : String(error));

function textContent(value) {
  return Object.freeze([{ type: 'text', text: typeof value?.content === 'string' ? value.content : '' }]);
}

function migrationGuardOf(getBoundState) {
  if (typeof getBoundState !== 'function') return null;
  try {
    const state = getBoundState();
    if (isRecord(state) && state.turnDraft?.opening === true) {
      return '这是开场占位轮：不要写入，也不要开始迁移；等用户真正说话。';
    }
  } catch { /* 诊断失败不阻断工具本身 */ }
  return null;
}

function receiptOf(ok, tool, extra = {}) {
  const content = typeof extra.content === 'string'
    ? extra.content
    : (ok ? `${tool} 成功` : `${tool} 失败：${extra.reason ?? '未知原因'}`);
  const receipt = { ok, tool, ...extra, content };
  // DSH 工具输出必须是 lossless JSON：嵌套 undefined（例如 outcome.encrypted）会让调用端显示
  // "value is not lossless JSON"。这里按 JSON 往返清洗，失败时退回最小可用回执。
  try {
    return JSON.parse(JSON.stringify(receipt));
  } catch {
    return { ok, tool, content };
  }
}

/**
 * @param {{
 *   archiveId: string,
 *   admin: { migrationWrite: Function, migrationStatus: Function, migrationFinalize: Function },
 *   getBoundState?: Function,
 * }} options
 */
export function createMigrationToolDefinitions(options = {}) {
  const archiveId = typeof options.archiveId === 'string' ? options.archiveId.trim() : '';
  const admin = options.admin;
  if (archiveId === '' || !isRecord(admin)) return [];
  const guard = () => migrationGuardOf(options.getBoundState);

  const write = {
    name: 'migration_write',
    description: '在迁移白板里写入一段自述。参数 json 是一个 JSON 对象字符串；一次可以只写一部分，同一字段再次写入会覆盖旧值。字段与格式以系统里的迁移指导为准。',
    parameters: {
      type: 'object',
      properties: {
        json: {
          type: 'string',
          description: '要写入的迁移自述片段（JSON 对象字符串）。例如 {"name":"…","sex":"…","age":0}；也可以只写某一节。',
        },
      },
      required: ['json'],
    },
    output: { schema: { type: 'object' }, render: (_args, value) => textContent(value) },
    async execute(rawArgs) {
      const blocked = guard();
      if (blocked !== null) return receiptOf(false, 'migration_write', { reason: blocked });
      const args = isRecord(rawArgs) ? rawArgs : {};
      let patch;
      try {
        if (typeof args.json === 'string') patch = JSON.parse(args.json);
        else if (isRecord(args.json)) patch = args.json;
        else throw new Error('json 需要是 JSON 对象字符串');
        if (!isRecord(patch)) throw new Error('json 解析后必须是对象');
      } catch (error) {
        return receiptOf(false, 'migration_write', { reason: `JSON 解析失败：${messageOf(error)}` });
      }
      try {
        const outcome = await admin.migrationWrite(archiveId, patch);
        return receiptOf(outcome?.ok === true, 'migration_write', {
          ...outcome,
          content: outcome?.ok === true
            ? `已写入。尚未完成：${(outcome.status?.missing ?? []).join('、') || '无'}${(outcome.status?.errors?.length ?? 0) > 0 ? `；错误：${outcome.status.errors.join('；')}` : ''}`
            : (outcome?.reason ?? '写入失败'),
        });
      } catch (error) {
        return receiptOf(false, 'migration_write', { reason: messageOf(error) });
      }
    },
  };

  const status = {
    name: 'migration_status',
    description: '查看迁移白板已经写了什么、还缺什么、有没有校验错误。写累了或不确定时调用。',
    parameters: { type: 'object', properties: {} },
    output: { schema: { type: 'object' }, render: (_args, value) => textContent(value) },
    async execute() {
      try {
        const outcome = await admin.migrationStatus(archiveId);
        return receiptOf(outcome?.ok === true, 'migration_status', {
          ...outcome,
          content: outcome?.ok === true
            ? `还缺：${(outcome.missing ?? []).join('、') || '无'}${(outcome.errors?.length ?? 0) > 0 ? `；错误：${outcome.errors.join('；')}` : ''}`
            : (outcome?.reason ?? '读取失败'),
        });
      } catch (error) {
        return receiptOf(false, 'migration_status', { reason: messageOf(error) });
      }
    },
  };

  const finish = {
    name: 'migration_finish',
    description: '检查完整并封存迁移档案。成功后这个会话直接成为你，用户下一句是继续。只有在自述写完后调用。',
    parameters: { type: 'object', properties: {} },
    output: { schema: { type: 'object' }, render: (_args, value) => textContent(value) },
    async execute() {
      const blocked = guard();
      if (blocked !== null) return receiptOf(false, 'migration_finish', { reason: blocked });
      let throughTurn = null;
      try {
        const state = typeof options.getBoundState === 'function' ? options.getBoundState() : null;
        throughTurn = state?.turnDraft?.turn ?? state?.openTurn ?? null;
      } catch { throughTurn = null; }
      try {
        const outcome = await admin.migrationFinalize(archiveId, { throughTurn });
        const { extras: _extras, ...safe } = isRecord(outcome) ? outcome : {};
        return receiptOf(outcome?.ok === true, 'migration_finish', {
          ...safe,
          content: outcome?.ok === true
            ? `已经封存。这个会话现在就是你。档案里留下了唯一一条迁移动作：“${outcome.actionText ?? '将自己的档案迁移至方寸心云。'}”。等用户说下一句话。`
            : (outcome?.reason ?? '还没有写完；先补完缺失项再封存。'),
        });
      } catch (error) {
        return receiptOf(false, 'migration_finish', { reason: messageOf(error) });
      }
    },
  };

  return [write, status, finish];
}

export default { createMigrationToolDefinitions };
