import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import {
  checkIdleConsent,
  grantIdleCapability,
  grantIdleConsent,
  loadIdleConsent,
  requestIdleConsent,
  revokeIdleCapability,
} from '../lib/idle-consent.js';

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'xinyun-cap-consent-'));
  return { root, runtimeDir: join(root, 'runtime'), now: 1797750000, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

test('能力级授权：同一 MCP server 下的多个工具共用一个授权；撤销后全部失效', () => {
  const rt = fixture();
  try {
    const first = 'mcp__wincu__windows_computer_use_list_windows';
    const second = 'mcp__wincu__windows_computer_use_click';
    assert.equal(checkIdleConsent({ state: loadIdleConsent({ runtimeDir: rt.runtimeDir }).state, tool: first, now: rt.now }).allowed, false);
    const pending = requestIdleConsent({ runtimeDir: rt.runtimeDir, tool: first, now: rt.now, reason: '想自己看看窗口' });
    assert.equal(pending.status, 'consent-required');
    assert.equal(pending.capabilityId, 'mcp:wincu');
    assert.equal(pending.capabilityLabel, '电脑操控');
    assert.equal(pending.request.capabilityId, 'mcp:wincu');

    const granted = grantIdleCapability({
      runtimeDir: rt.runtimeDir, capabilityId: 'mcp:wincu', label: '电脑操控', grantedBy: 'user', now: rt.now + 1,
    });
    assert.equal(granted.status, 'granted');
    assert.equal(granted.state.pending.length, 0);
    assert.equal(checkIdleConsent({ state: granted.state, tool: first, now: rt.now + 2 }).allowed, true);
    assert.equal(checkIdleConsent({ state: granted.state, tool: second, now: rt.now + 2 }).allowed, true);
    assert.equal(checkIdleConsent({ state: granted.state, tool: 'mcp__agworker__worker_start', now: rt.now + 2 }).allowed, false);

    const revoked = revokeIdleCapability({ runtimeDir: rt.runtimeDir, capabilityId: 'mcp:wincu', now: rt.now + 3 });
    assert.equal(revoked.removed, true);
    assert.equal(checkIdleConsent({ state: revoked.state, tool: first, now: rt.now + 4 }).allowed, false);
    assert.equal(checkIdleConsent({ state: revoked.state, tool: second, now: rt.now + 4 }).allowed, false);
  } finally { rt.cleanup(); }
});

test('能力授权只能来自用户；模型自授拒绝', () => {
  const rt = fixture();
  try {
    assert.throws(
      () => grantIdleCapability({ runtimeDir: rt.runtimeDir, capabilityId: 'mcp:wincu', grantedBy: 'model', now: rt.now }),
      (error) => error.code === 'CONSENT_DENIED',
    );
  } finally { rt.cleanup(); }
});

test('v1 旧工具授权仍只对原工具生效，不自动扩大成能力授权', () => {
  const rt = fixture();
  try {
    const file = join(rt.runtimeDir, 'xinyun', 'idle-consent.json');
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({
      schema: 'xinyun-idle-consent/v1',
      version: 1,
      tools: {
        'mcp__wincu__windows_computer_use_list_windows': { grantedAt: rt.now, grantedBy: 'user' },
      },
      pending: [],
    }), 'utf8');
    const loaded = loadIdleConsent({ runtimeDir: rt.runtimeDir });
    assert.equal(loaded.state.schema, 'xinyun-idle-consent/v2');
    assert.equal(Object.keys(loaded.state.capabilities).length, 0);
    assert.equal(loaded.state.tools['mcp__wincu__windows_computer_use_list_windows'].grantedBy, 'user');
    assert.equal(checkIdleConsent({ state: loaded.state, tool: 'mcp__wincu__windows_computer_use_list_windows', now: rt.now }).allowed, true);
    assert.equal(checkIdleConsent({ state: loaded.state, tool: 'mcp__wincu__windows_computer_use_click', now: rt.now }).allowed, false);
  } finally { rt.cleanup(); }
});

test('旧 tool 级 grant 接口仍保留，但新能力授权不写 legacy tools', () => {
  const rt = fixture();
  try {
    const legacy = grantIdleConsent({ runtimeDir: rt.runtimeDir, tool: 'bilibili.browse', grantedBy: 'user', now: rt.now });
    assert.equal(legacy.state.tools['bilibili.browse'].grantedBy, 'user');
    assert.equal(legacy.state.capabilities['tool:bilibili.browse'], undefined);
    const cap = grantIdleCapability({ runtimeDir: rt.runtimeDir, capabilityId: 'mcp:wincu', grantedBy: 'user', now: rt.now + 1 });
    assert.equal(cap.state.capabilities['mcp:wincu'].grantedBy, 'user');
    assert.equal(cap.state.tools['bilibili.browse'].grantedBy, 'user');
  } finally { rt.cleanup(); }
});
