/**
 * adapters/ui-api-wired-background.ts —— `/turn` 返回之后的后台会话：
 * `turn.post` 整理那一拍 ＋ `creed.post` 信念链逐拍 ＋ `scribe.post` 抄写轮（同一 tick 并发）。
 *
 * 从 `ui-api-wired.ts` 按职责拆出：`setImmediate` 声明、后台泵读数、逐拍循环与「不 await」的入口。
 */
import type { Signal } from '../core/events.js';
import type { WiredMain } from '../core/main.js';
/**
 * 〔creed.post〕**一次后台会话最多跑几拍**（成本闸：每拍 ≤1 个桩；这条上界只防「标记里堆了几十个桩」
 * 把一次后台会话拖成没完没了 —— 剩下的原样留给下一次整理之后的会话）。
 */
export declare const CREED_POST_TICKS_PER_SESSION = 5;
/**
 * 〔scribe.post〕**起一轮抄写**（所有者 2026-11-28 口径：与时段整理**同一时间跑、并发**）：
 *
 * - **同一 tick**：本函数在 `startBackgroundPostTurn` 的 `setImmediate` 里、整理**起跑之前**调用，
 *   它**同步返回**（内部自己起 Promise）⇒ 整理那一拍一个字都不用等它（抄写慢不慢与整理无关）；
 * - **独立**：第二个插件实例（`dsh-xinyun-scribe`，19389，preset `scribe`）＝独立会话／独立闸位，
 *   不占前台那条排队、也不占前台的模型位；
 * - **失败只留一行读数**：`.catch` 全部收进日志，**不冒泡**到后台会话（整理结果不受影响）。
 *
 * 环境变量（与 worker 同风格，缺省指向 19389）：`PRODUCT_SCRIBE_URL`／`PRODUCT_SCRIBE_TOKEN`。
 */
export declare function startScribePostTick(request: {
    readonly plan: Readonly<Record<string, unknown>> | null;
    readonly roundAt: number;
    readonly log: (line: string) => void;
}): void;
export declare function startBackgroundPostTurn(request: {
    readonly main: WiredMain;
    readonly plan: Readonly<Record<string, unknown>>;
    /** 这一拍的时刻（epoch 秒；由入口的钟给，本层不读钟）。 */
    readonly roundAt: number;
    readonly log: (line: string) => void;
    /** 〔cutover〕true ⇒ 旧 `creed.post` 信念链停写（charter 模式由 `charter.memory-belief` 负责）。 */
    readonly skipCreed?: boolean;
}): Signal;
