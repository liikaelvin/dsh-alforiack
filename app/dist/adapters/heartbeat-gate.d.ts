/**
 * adapters/heartbeat-gate.ts —— **心跳的可见性闸**（`w-hb` · 纯函数 · 不读钟／不读文件／不碰定时器）
 *
 * 口径：本批硬口径「**心跳只在页面可见时跳；不可见即停；恢复可见立即结算一次**」
 * ＋`core/heartbeat.ts` 的「可见性由**调用方**控制，本件不判」⇒ 判可见这件事落在这里。
 * 间隔一律走 `core/heartbeat.ts`：一拍的目标间隔＝`nextIntervalMs(唤醒, 率, 配置)`（`stepHeartbeat` 内部就是它），
 * 升档立即／降档冷却由 `stepHeartbeat` 承担，本件不另设数值。
 *
 * 调用方（页面）只回答两件事：**此刻可见吗**（`visible`）与**这一个是"进入/恢复可见"还是"定时到点"**（`trigger`）。
 * 返回 `beat:false` ⇒ 这一拍**不结算**（不可见即停），也不排下一拍；返回 `armed:true` 才按 `intervalMs` 定时。
 */
import { type HeartbeatConfig, type HeartbeatState } from '../core/heartbeat.js';
/** 这一拍是怎么来的：`enter`＝页面刚可见（含首帧／恢复可见）⇒ 立即结算一次；`fire`＝定时到点。 */
export type HeartbeatTrigger = 'enter' | 'fire';
/** 闸的状态（跨拍保留：上次可见性 ＋ `core/heartbeat.ts` 的间隔状态，含降档冷却锚点）。 */
export interface HeartbeatGateState {
    readonly visible: boolean;
    readonly heartbeat: HeartbeatState | null;
}
/** 入参：不可见时**不喂**唤醒／率／时刻（不给假数，闸根本不用它们）。 */
export type HeartbeatInput = {
    readonly visible: false;
    readonly trigger: HeartbeatTrigger;
} | {
    readonly visible: true;
    readonly trigger: HeartbeatTrigger;
    readonly arousal: number;
    readonly rate: number;
    readonly now: number;
};
/** 一拍的裁定：跳不跳、排不排、排多久、为什么。 */
export interface HeartbeatStep {
    readonly state: HeartbeatGateState;
    readonly beat: boolean;
    readonly armed: boolean;
    readonly intervalMs: number | null;
    readonly targetMs: number | null;
    readonly changed: boolean;
    readonly reason: string;
}
/** **一拍**：可见才跳；进入／恢复可见立即跳一次；不可见即停（不结算、不排下一拍）。 */
export declare function heartbeatStep(previous: HeartbeatGateState | null, input: HeartbeatInput, config: HeartbeatConfig): HeartbeatStep;
