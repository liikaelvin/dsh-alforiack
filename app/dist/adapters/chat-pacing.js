/**
 * adapters/chat-pacing.ts —— 〔R99〕连发节奏参数的**唯一装载口**（读 `app/data/chat-pacing.json`）
 *
 * ## 口径
 * - 一条消息的等待时长（前端逐条呈现用）：
 *   `clamp(baseMs + 字数 × perCharMs, minMs, maxMs)`，字数＝该条正文的**码点数**；
 * - 数值**不在代码里写死**：全在数据件里（该件标注「团队构造·待确认」——参数归所有者确认，本件不猜）；
 * - 缺件／坏件／字段不是非负数 ⇒ **抛并点名**（不兜底一组自造的数，也不悄悄用 0）；
 * - `/turn` 响应带 `pacing`（这份参数原样交前端），前端按同一公式算每条的停留时长。
 */
import { readFileSync } from 'node:fs';
/** 数据件（相对工作区根；与其它数据件同一读取口径）。 */
export const CHAT_PACING_FILE = 'app/data/chat-pacing.json';
const isBag = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const finiteNonNegative = (bag, key, file) => {
    const value = bag[key];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
        throw new Error(`[chat-pacing] ${file} 的 ${key} 必须是非负数（实读：${JSON.stringify(value)}）`);
    }
    return value;
};
let cached = null;
/** 读参数件（缺件／坏件／坏字段 ⇒ 抛并点名；同一进程读一次）。 */
export function loadChatPacing(file = CHAT_PACING_FILE) {
    if (file === CHAT_PACING_FILE && cached !== null)
        return cached;
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    if (!isBag(parsed))
        throw new Error(`[chat-pacing] ${file} 不是一个对象`);
    const status = typeof parsed['status'] === 'string' ? parsed['status'] : '';
    const pacing = Object.freeze({
        baseMs: finiteNonNegative(parsed, 'baseMs', file),
        perCharMs: finiteNonNegative(parsed, 'perCharMs', file),
        minMs: finiteNonNegative(parsed, 'minMs', file),
        maxMs: finiteNonNegative(parsed, 'maxMs', file),
        status,
    });
    if (pacing.minMs > pacing.maxMs) {
        throw new Error(`[chat-pacing] ${file} 的 minMs(${String(pacing.minMs)}) 大于 maxMs(${String(pacing.maxMs)})`);
    }
    if (file === CHAT_PACING_FILE)
        cached = pacing;
    return pacing;
}
/** 一条消息的等待时长（前端同一公式的服务端复算口；自验用）。字数＝码点数。 */
export function typingDelayMs(chars, pacing = loadChatPacing()) {
    const count = Number.isFinite(chars) && chars > 0 ? Math.floor(chars) : 0;
    const raw = pacing.baseMs + count * pacing.perCharMs;
    return Math.max(pacing.minMs, Math.min(pacing.maxMs, raw));
}
//# sourceMappingURL=chat-pacing.js.map