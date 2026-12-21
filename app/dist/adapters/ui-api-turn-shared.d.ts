/**
 * `ui-api-turn-shared.ts` —— **回合的公共小件**：工具块＋剧本行、本时段轮数、连发回放。
 */
import type { TurnBundleData } from './ui-api-turn-types.js';
/**
 * 〔memory-v2·R7〕**工具块 ＋ 一行剧本**：谁要发工具块，就在这里发。
 *
 * 为什么包一层：`turn-progress.ts:emitToolBlock` 的文件头逐字写着「只读：本件不写盘」，
 * 那一条纪律不动；而所有者 2026-11-30 要求（`docs/memory-v2.md` §9.3 硬需求 2）
 * 「`memory.tidy`／`worker.dispatch`／`handoff`／写日记／检索命中，都要在当轮剧本里留一行
 * （带工具标识），不能只当页面动画」。
 * ⇒ 发块与落行在这一个出口配平：**发块的地方必然留行**，不需要每个调用点各记一次。
 *
 * 纪律：
 * - 只在 `started` 落行（一次调用一行；`done`／`failed` 是同一件事的收尾，不重复记）；
 * - 落行失败**不影响发块**（页面照旧）；失败原因写进 `log`，不抛给这一轮。
 */
export declare function emitToolBlockAndRecord(input: {
    readonly tool: string;
    readonly status: 'started' | 'done' | 'failed';
    readonly result?: string;
    readonly atEpochSeconds: number;
    readonly log?: (message: string) => void;
}): void;
/**
 * 〔每轮时间快照〕**本时段已聊轮数 ＋ 1**（`buildTurnReminder` 的 `turnIndex`；本件只数、不造）。
 *
 * 口径＝**既有读聊天记录的那一处**（`chat-log-wire.ts:readChatLines`，与提示词日志块同一个取料口）：
 * 与 `atSeconds` 落在**同一个时段键**（`daypartKeyOf`）里的那些 `who:'user'` 行＝他这一时段说过几轮。
 * 本轮那一条**还没写**（写口在出话之后）⇒ ＋1 就是本轮自己。
 *
 * 读不出（抛）⇒ 返回 `null`（⇒ 时间行只写日期／星期／时段，不写轮次；不拿 0／1 顶一句假的「本时段第 1 轮」）。
 */
export declare function daypartTurnIndexOf(atSeconds: number, input?: {
    readonly chatFile?: string;
}): number | null;
/**
 * 〔R99〕**重发回放**：缓存条目里带了 `messages` 就原样回放；R99 之前落的旧条目没有这一格
 * ⇒ 按同一规则（`core/multi-message.ts:splitMessages`）从 `reply.text` 拆一次，**不另造条数**。
 */
export declare function replayMessagesOf(previous: TurnBundleData): readonly string[];
/**
 * 〔提示词分层·可观测〕进程实例指纹（模块加载时生成一次）。
 * 用途：响应/文件里带上它，就能判断「这句话是不是同一个进程答的」——
 * 旧服务进程一直占着端口时，新 dist 根本没被加载，读数当然不出现。
 */
export declare const UI_API_INSTANCE: string;
