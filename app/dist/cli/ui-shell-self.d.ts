/**
 * cli/ui-shell-self.ts —— PC 端壳的**「她自己的东西」呈现配置**（自 `cli/ui-shell.ts` 按职责分出；纯函数，无副作用）
 *
 * 拆分口径（`fix-lines`，400 行红线）：`task-122` 那三件**只读**呈现（日记／长期记忆／关系阶段）的
 * **配置与文案**搬出来；壳只把**已经读到的留档**（`stage5-run-a.json`）与时刻传进来。
 * 返回对象与拆分前**逐键相同**。⚠️ 「关系阶段判不了」的理由**照原样**：`Q-011`／`G-012`（**本文件不新增结论**）。
 */
import type { SelfViewConfig } from '../adapters/ui-api.js';
/** `stage5-run-a.json` 里本件用到的两个键（其余键本件不读）。 */ export interface Stage5Record {
    readonly diary?: readonly unknown[];
    readonly memoryConfig?: Record<string, unknown>;
}
/**
 * 三件只读呈现的配置（**呈现面写入口＝0**）。
 *
 * `X3`（总表 `M3`，改前 → 改后）：
 * - **改前**：`memoryLibrary: [] as never` ＋ `memorySourceNote` 自称「本机无记忆库留档」——
 *   读口因此恒 `count=0`，而同一副本 `app/runtime/memory.json` 的 `entries[]` 有 3 条 ⇒ 页面永远空白且不报错。
 * - **改后**：`memoryLibrary` 取 `readMemoryEntriesForSelfView(memoryPath).entries`（真库）；
 *   `memorySourceNote` 由同一次读数生成（含进读口条数与旧形状映射口径）；读不到的条数记进 `memoryViewGaps`。
 * - **不变**：日记仍取 `stage5.diary`（它的来源没变）；关系阶段仍如实「判不了」（`Q-011`／`G-012`）。
 */
export declare function buildSelfConfig(stage5: Stage5Record, nowEpochSeconds: number, memoryPath?: string): SelfViewConfig;
