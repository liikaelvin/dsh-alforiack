import test from 'node:test';
import assert from 'node:assert/strict';

import {
  capabilityOfToolName,
  annotateToolCandidates,
  groupToolCandidates,
} from '../lib/idle-capabilities.js';

test('MCP 工具按 server 归为一个能力', () => {
  const a = capabilityOfToolName('mcp__wincu__windows_computer_use_list_windows');
  const b = capabilityOfToolName('mcp__wincu__windows_computer_use_click');
  assert.equal(a.capabilityId, 'mcp:wincu');
  assert.equal(b.capabilityId, 'mcp:wincu');
  assert.equal(a.source, 'mcp');
  assert.equal(a.label, '电脑操控');
  assert.equal(a.mapped, true);
});

test('第三方插件命名空间工具成组，不是逐工具授权', () => {
  const list = [
    capabilityOfToolName('taskboard_list'),
    capabilityOfToolName('taskboard_create'),
    capabilityOfToolName('taskboard_move'),
  ];
  assert.deepEqual(list.map((x) => x.capabilityId), ['plugin:taskboard', 'plugin:taskboard', 'plugin:taskboard']);
  assert.equal(list[0].label, '任务看板');
  const lens = capabilityOfToolName('context_lens_log');
  assert.equal(lens.capabilityId, 'plugin:context-lens');
});

test('角色自身七个工具归一个能力', () => {
  for (const name of ['edit_cognition', 'memory_recall', 'cognition_read', 'diary_read', 'lexicon_query', 'lexicon_remember', 'request_sleep']) {
    const result = capabilityOfToolName(name);
    assert.equal(result.capabilityId, 'xinyun-role', name);
    assert.equal(result.label, '角色自身能力');
  }
});

test('内置工具与未知/通用前缀不静默并组', () => {
  assert.equal(capabilityOfToolName('working_directory').capabilityId, 'builtin:workspace');
  const listA = capabilityOfToolName('list_windows_x');
  const listB = capabilityOfToolName('list_other_x');
  assert.equal(listA.capabilityId, 'tool:list_windows_x');
  assert.equal(listB.capabilityId, 'tool:list_other_x');
  assert.equal(listA.mapped, false);
  assert.notEqual(listA.capabilityId, listB.capabilityId);
});

test('未知非通用前缀可以按命名空间暂时成组；显式映射覆盖它', () => {
  const a = capabilityOfToolName('someplugin_do');
  const b = capabilityOfToolName('someplugin_read');
  assert.equal(a.capabilityId, 'plugin:someplugin');
  assert.equal(b.capabilityId, 'plugin:someplugin');
  const overridden = capabilityOfToolName('someplugin_do', {
    override: { someplugin_do: 'mcp:wincu' },
    labels: { 'mcp:wincu': '我的电脑能力' },
  });
  assert.equal(overridden.capabilityId, 'mcp:wincu');
  assert.equal(overridden.label, '我的电脑能力');
  assert.equal(overridden.source, 'explicit');
});

test('groupToolCandidates 聚合候选并保留工具顺序', () => {
  const candidates = [
    { id: 'mcp__wincu__windows_computer_use_list_windows', available: true },
    { id: 'mcp__wincu__windows_computer_use_click', available: true },
    { id: 'taskboard_list', available: true },
    { id: 'working_directory', available: true },
  ];
  const annotated = annotateToolCandidates(candidates);
  assert.equal(annotated[0].capabilityId, 'mcp:wincu');
  assert.equal(annotated[2].capabilityLabel, '任务看板');
  const groups = groupToolCandidates(candidates);
  assert.equal(groups.length, 3);
  assert.equal(groups[0].capabilityId, 'mcp:wincu');
  assert.deepEqual(groups[0].tools.map((x) => x.id), [
    'mcp__wincu__windows_computer_use_list_windows',
    'mcp__wincu__windows_computer_use_click',
  ]);
});
