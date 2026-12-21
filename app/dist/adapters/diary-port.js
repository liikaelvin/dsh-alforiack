/**
 * adapters/diary-port.ts —— **她的日记本**（只写；读走记忆检索／涌现）
 *
 * 所有者 2026-12-05：「日记本的存在直接当作系统常驻提示词，角色自主管理。」
 *
 * ⇒ 提示词里只宣告「日记本一直在，你自己管」；她真要写的时候走这里。
 * 落点是既有的日记目录（`app/runtime/diary/<YYYY-MM-DD>.md`，与日切生成的日记同一个目录）。
 */
import { appendFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
const pad = (n) => (n < 10 ? `0${String(n)}` : String(n));
/** 上海时区下的日键/时刻（`at` 是 epoch 秒，由调用方给）。 */
function shanghaiPartsOf(at) {
    const date = new Date((at + 8 * 3600) * 1000);
    const day = `${String(date.getUTCFullYear())}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
    const clock = `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
    return { day, clock };
}
/** 造一个只写的日记端口（`at`＝这一拍的时刻，`dir`＝日记目录）。 */
export function createDiaryPort(at, dir = 'app/runtime/diary') {
    return {
        write: (text) => {
            const trimmed = text.trim();
            if (trimmed === '')
                return { ok: false, reason: '日记内容不能是空串' };
            const { day, clock } = shanghaiPartsOf(at);
            const file = join(dir, `${day}.md`);
            try {
                mkdirSync(dir, { recursive: true });
                const exists = existsSync(file);
                if (!exists)
                    appendFileSync(file, `# ${day}\n`, 'utf8');
                const body = `${exists ? '' : '\n'}## ${clock}\n${trimmed}\n`;
                appendFileSync(file, body, 'utf8');
                return { ok: true, file };
            }
            catch (error) {
                return { ok: false, reason: `写日记失败：${error instanceof Error ? error.message : String(error)}` };
            }
        },
    };
}
//# sourceMappingURL=diary-port.js.map