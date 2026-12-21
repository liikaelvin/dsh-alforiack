/**
 * 测试夹具：把插件的 `turns/<n>.json` 合成 DSH session 镜像行。
 * 生产已不再读 turns/records；这里只让旧测试能继续构造已完成的镜像输入。
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

function readTurns(runtimeDir) {
  const turnsDir = join(runtimeDir, 'turns');
  if (!existsSync(turnsDir)) return [];
  const names = readdirSync(turnsDir)
    .filter((name) => /^\d+\.json$/u.test(name))
    .sort((a, b) => Number.parseInt(a, 10) - Number.parseInt(b, 10));
  const records = [];
  for (const name of names) {
    const raw = JSON.parse(readFileSync(join(turnsDir, name), 'utf8').replace(/^\uFEFF/u, ''));
    if (!Number.isInteger(raw?.turn) || raw.turn < 0) throw new Error(`坏回合档：${name}`);
    if (raw.turn === 0) continue;
    if (typeof raw.at !== 'number' || !Number.isFinite(raw.at)) throw new Error(`坏回合档 at：${name}`);
    if (typeof raw.user !== 'string') throw new Error(`坏回合档 user：${name}`);
    if (!Array.isArray(raw.her) || raw.her.some((line) => typeof line !== 'string')) {
      throw new Error(`坏回合档 her：${name}`);
    }
    records.push({ turn: raw.turn, at: raw.at, user: raw.user, her: raw.her });
  }
  records.sort((a, b) => a.at - b.at || a.turn - b.turn);
  return records;
}

export function mirrorRowsOfTurns(runtimeDir) {
  const records = readTurns(runtimeDir);
  let seq = 0;
  const rows = [];
  for (const record of records) {
    if (typeof record.user === 'string' && record.user.trim() !== '') {
      rows.push({ seq: ++seq, who: 'you', text: record.user, at: record.at, turn: record.turn });
    }
    for (const line of Array.isArray(record.her) ? record.her : []) {
      if (typeof line !== 'string' || line.trim() === '') continue;
      rows.push({ seq: ++seq, who: 'her', text: line, at: record.at, turn: record.turn });
    }
  }
  return rows;
}
