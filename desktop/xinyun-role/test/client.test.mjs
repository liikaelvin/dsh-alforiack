import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const testDir = dirname(fileURLToPath(import.meta.url));
const packageDir = resolve(testDir, '..');
const clientSource = readFileSync(resolve(packageDir, 'client.js'), 'utf8');
const manifest = JSON.parse(readFileSync(resolve(packageDir, 'package.json'), 'utf8'));

test('M3-UI2 客户端静态结构：包清单 dsh.client/exports、loader id、设置页注册文案、无禁用依赖', () => {
  assert.equal(manifest.exports['./client'], './client.js');
  assert.equal(manifest.dsh.client.platform, 'web');
  assert.equal(manifest.dsh.client.immediately, true);
  assert.equal(manifest.dependencies, undefined);
  assert.equal(manifest.peerDependencies, undefined);

  // 模块 loader id 等于包名；factory 从模块表只 require('react')
  assert.match(clientSource, /window\.__ModuleLoader__\.load\(\{/u);
  assert.match(clientSource, /id:\s*'alforiack'/u);
  assert.equal(manifest.name, 'alforiack');
  assert.doesNotMatch(clientSource, /require\(\s*['"]node:/u);
  assert.doesNotMatch(clientSource, /require\(\s*['"](fs|path|os|child_process|http|https|net|url|crypto)['"]\s*\)/u);
  assert.doesNotMatch(clientSource, /from\s+['"]node:/u);
  assert.doesNotMatch(clientSource, /@deepseek-ai\/dsh-client-ui-primitives/u);
  assert.doesNotMatch(clientSource, /@deepseek-ai\/dsh-client/u);
  const requireCalls = clientSource.match(/require\([^)]*\)/gu) || [];
  assert.ok(requireCalls.length > 0);
  for (const call of requireCalls) {
    assert.match(call, /^require\(\s*['"]react['"]\s*\)$/u);
  }

  // 不污染全局/DOM：无 document.body、无 innerHTML、无外部 URL fetch
  assert.doesNotMatch(clientSource, /document\.body/u);
  assert.doesNotMatch(clientSource, /document\.getElementById/u);
  assert.doesNotMatch(clientSource, /document\.head/u);
  assert.doesNotMatch(clientSource, /innerHTML/u);
  assert.doesNotMatch(clientSource, /fetch\(\s*['"]https?:/u);
  assert.match(clientSource, /API_BASE = '\/xinyun\/admin'/u);
  assert.match(clientSource, /AbortController/u);
  assert.match(clientSource, /startRequest/u);
  assert.match(clientSource, /--dsw-alias-/u);

  // 设置页注册文案与顺序（内置之后）与页面能力关键字
  assert.match(clientSource, /name:\s*'settings\.section'/u);
  assert.match(clientSource, /id:\s*'xinyun'/u);
  assert.match(clientSource, /order:\s*50/u);
  assert.match(clientSource, /label:\s*\(\)\s*=>\s*'心云档案'/u);
  for (const keyword of ['/editable', '/edit/begin', '/edit/step', '/edit/commit', '/archives/human', 'DELETE', 'ErrorBoundary']) {
    assert.ok(clientSource.includes(keyword), `client.js 应包含 ${keyword}`);
  }

  // 人类建档 UI 静态检查：不再暴露内部工程字段/输入提示，只出现人话字段与六步语义。
  for (const forbidden of ['classId', 'renderItems', 'parseRenderItems', 'parseJsonObject', 'jsonText']) {
    assert.equal(clientSource.includes(forbidden), false, `client.js 不应出现内部字段/函数：${forbidden}`);
  }
  assert.doesNotMatch(clientSource, /S[1-8]/u, 'client.js 不应出现内部轴编号');
  assert.doesNotMatch(clientSource, /JSON\s*(对象|文本|输入)/u, 'client.js 不应出现 JSON 输入提示');
  // 轴滑块：连续拖动（step 0.01）、不取整、不停 0 弹跳、允许中点 0、显示带符号小数
  assert.match(clientSource, /step:\s*0\.01/u);
  assert.doesNotMatch(clientSource, /Math\.round/u);
  assert.doesNotMatch(clientSource, /不能停在中间/u);
  assert.doesNotMatch(clientSource, /value\s*===\s*0\s*\)\s*\{/u);
  assert.doesNotMatch(clientSource, /form\.axes\[index\]\s*[!=]==\s*0/u);
  assert.match(clientSource, /toFixed\(2\)/u);
  assert.match(clientSource, /未拖/u);
  for (const label of ['角色基本信息', '世界设置', '关系位置、底色、性格', '外貌描述', '行为习惯', '初始记忆', '确认', '你怎么称呼TA', '她把你当成什么人', '你把她当成什么人', '名字（当前有效值）', '档案初始值（名字）', '用户名认知（当前有效值）']) {
    assert.ok(clientSource.includes(label), `client.js 应包含人话字段/步骤文案：${label}`);
  }
  for (const label of ['TA平时精力足不足、耐不耐累？', 'TA容不容易被身边的环境带动？', '15 根轴都要拖一下', '15 根性格轴', '/15']) {
    assert.ok(clientSource.includes(label), `client.js 表单应含 15 轴文案：${label}`);
  }
  // 现实同步可选：去掉「暂未支持」/灰色/阻断校验；自然与人文仍必填；提示联网与城市级。
  for (const forbidden of ['暂未支持', '当前设置页只支持手动世界', '当前暂未接入', '仅支持手动世界']) {
    assert.equal(clientSource.includes(forbidden), false, `client.js 不应含已移除文案：${forbidden}`);
  }
  assert.doesNotMatch(clientSource, /if\s*\(\s*form\.worldSync\s*\)\s*return/u, '不应有现实同步阻断校验');
  assert.doesNotMatch(clientSource, /disabled\s*:\s*disabled\s*\|\|\s*sync/u, '现实同步时自然/人文不应被禁用');
  assert.equal(clientSource.includes('现实同步'), true);
  assert.equal(clientSource.includes('联网'), true);
  assert.equal(clientSource.includes('城市级'), true);
  assert.match(clientSource, /自然（必填）/u);
  assert.match(clientSource, /人文（必填）/u);
});

test('M3-UI2 客户端模块可加载：factory 返回 inject=[slots] / apply，注册 settings.section 并可卸载清理', () => {
  let registration = null;
  const previousWindow = globalThis.window;
  globalThis.window = {
    __ModuleLoader__: {
      load(entry) { registration = entry; },
    },
  };
  try {
    // eslint-disable-next-line no-new-func
    new Function(clientSource)();
  } finally {
    globalThis.window = previousWindow;
  }
  assert.ok(registration !== null);
  assert.equal(registration.id, 'alforiack');
  assert.equal(typeof registration.factory, 'function');

  const required = [];
  class FakeComponent {
    constructor(props) { this.props = props; this.state = {}; }
    setState() {}
  }
  const reactStub = {
    Component: FakeComponent,
    createElement(type, props, ...children) { return { type, props, children }; },
    useState(initial) { return [typeof initial === 'function' ? initial() : initial, () => {}]; },
    useEffect() {},
    useRef(initial) { return { current: initial }; },
    useCallback(fn) { return fn; },
  };
  const exported = registration.factory((name) => {
    required.push(name);
    if (name !== 'react') throw new Error(`unexpected require: ${name}`);
    return reactStub;
  });
  assert.deepEqual(required, ['react']);
  assert.deepEqual(exported.inject, ['slots']);
  assert.equal(typeof exported.apply, 'function');

  const registered = [];
  const removed = [];
  const injectedKeys = [];
  const effectCleanups = [];
  const ctx = {
    slots: {
      inject(key, factory) {
        injectedKeys.push(key);
        const dispose = factory();
        return () => { if (typeof dispose === 'function') dispose(); };
      },
      register(meta, component) {
        registered.push({ meta, component });
        return () => { removed.push(meta.id); };
      },
    },
    effect(fn) {
      const cleanup = fn();
      if (typeof cleanup === 'function') effectCleanups.push(cleanup);
      return () => { if (typeof cleanup === 'function') cleanup(); };
    },
  };
  exported.apply(ctx);
  assert.deepEqual(injectedKeys, ['settings.section', 'shell.overlay']);
  assert.equal(registered.length, 2);
  const settingsReg = registered.find((item) => item.meta.name === 'settings.section');
  const overlayReg = registered.find((item) => item.meta.name === 'shell.overlay');
  assert.ok(settingsReg, '应保留 settings.section 注册');
  assert.equal(settingsReg.meta.id, 'xinyun');
  assert.ok(settingsReg.meta.order > 30, '设置分区应位于内置分区（10..30）之后');
  assert.equal(settingsReg.meta.label(), '心云档案');
  assert.equal(typeof settingsReg.component, 'function');
  assert.ok(overlayReg, '应新增 shell.overlay 全局浮层注册');
  assert.equal(overlayReg.meta.id, 'xinyun-idle');
  assert.equal(typeof overlayReg.meta.order, 'number');
  assert.equal(typeof overlayReg.component, 'function');
  assert.equal(effectCleanups.length, 1);

  effectCleanups[0]();
  assert.deepEqual(removed.sort(), ['xinyun', 'xinyun-idle']);
});

test('M3-UI2 客户端无 ctx.effect 时 apply 仍可注册且不抛', () => {
  let registration = null;
  const previousWindow = globalThis.window;
  globalThis.window = { __ModuleLoader__: { load(entry) { registration = entry; } } };
  try {
    // eslint-disable-next-line no-new-func
    new Function(clientSource)();
  } finally {
    globalThis.window = previousWindow;
  }
  const reactStub = {
    Component: class {},
    createElement() {},
    useState(v) { return [v, () => {}]; },
    useEffect() {},
    useRef(v) { return { current: v }; },
    useCallback(fn) { return fn; },
  };
  const exported = registration.factory(() => reactStub);
  const seen = [];
  exported.apply({
    slots: {
      inject(key, factory) {
        assert.ok(key === 'settings.section' || key === 'shell.overlay', key);
        return factory();
      },
      register(meta) { seen.push(meta); return () => {}; },
    },
  });
  assert.equal(seen.length, 2);
  assert.equal(seen[0].id, 'xinyun');
  assert.equal(seen[1].id, 'xinyun-idle');
  assert.equal(seen[1].name, 'shell.overlay');
});

test('档案页并发加载使用独立请求通道（防止 StrictMode/并发加载互相 abort 卡在加载中）', () => {
  assert.match(clientSource, /startRequest\('archives'\)/u);
  assert.match(clientSource, /startRequest\('workspace'\)/u);
  assert.match(clientSource, /abortRef = React\.useRef\(new Map\(\)\)/u);
});
