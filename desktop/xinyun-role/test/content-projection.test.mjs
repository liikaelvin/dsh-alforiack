import test from 'node:test';
import assert from 'node:assert/strict';

import { userContentTextOf } from '../lib/content-projection.js';
import { mirrorSessionRows } from '../lib/session-mirror.js';

const imageBlock = (overrides = {}) => ({
  type: 'image',
  attachment: {
    attachmentId: `sha256:${'a'.repeat(64)}`,
    mediaType: 'image/png',
    bytes: 1234,
    width: 800,
    height: 600,
    name: 'cat.png',
    ...overrides,
  },
});

const fileBlock = (overrides = {}) => ({
  type: 'file',
  attachment: {
    attachmentId: `sha256:${'b'.repeat(64)}`,
    bytes: 4321,
    name: 'report.pdf',
    mediaType: 'application/pdf',
    ...overrides,
  },
});

test('多模态投影：文本原样、图片/文件块变成稳定占位', () => {
  assert.equal(userContentTextOf('看这个'), '看这个');
  assert.equal(
    userContentTextOf([{ type: 'text', text: '看这个' }, imageBlock()]),
    '看这个\n[图片：cat.png（image/png，800×600） #att-aaaaaaaa]',
  );
  assert.equal(userContentTextOf([imageBlock()]), '[图片：cat.png（image/png，800×600） #att-aaaaaaaa]');
  assert.equal(userContentTextOf([fileBlock()]), '[文件：report.pdf（4321 字节，application/pdf） #att-bbbbbbbb]');
  assert.equal(userContentTextOf([imageBlock({ name: undefined })]), '[图片：图片（image/png，800×600） #att-aaaaaaaa]');
  assert.equal(userContentTextOf([fileBlock({ mediaType: undefined })]), '[文件：report.pdf（4321 字节） #att-bbbbbbbb]');
  assert.equal(
    userContentTextOf([imageBlock()], { paths: new Map([['aaaaaaaa', 'C:\\xinyun\\attachments\\files\\aaaaaaaa.png']]) }),
    '[图片：cat.png（image/png，800×600） #att-aaaaaaaa，绝对路径：C:\\xinyun\\attachments\\files\\aaaaaaaa.png]',
  );
});

test('镜像：只发图片的用户消息不会被跳过，折叠历史保留占位', () => {
  const events = [
    { type: 'turn/start', data: { turn: 1 } },
    {
      type: 'user/message',
      time: 1790000000,
      data: { role: 'user', source: { kind: 'user' }, content: [imageBlock()] },
    },
    {
      type: 'assistant/message',
      time: 1790000005,
      data: { message: { role: 'assistant', content: [{ type: 'text', text: '我看到了' }] } },
    },
  ];
  const mirrored = mirrorSessionRows(events);
  assert.equal(mirrored.rows.length, 2);
  assert.equal(mirrored.rows[0].who, 'you');
  assert.equal(mirrored.rows[0].text, '[图片：cat.png（image/png，800×600） #att-aaaaaaaa]');
  assert.equal(mirrored.rows[1].who, 'her');
  assert.equal(mirrored.rows[1].text, '我看到了');
});
