import type { HandlerContext, HandlerOutput, RegisteredModule } from '../../main.js';
import type { SignalId } from '../../events.js';
import type { MemoryConfig } from '../../../types/memory.js';
/** 模块 id＝它的缓存片区名。 */
export declare const MEMORY_MODULE_ID = "memory";
/** 段 8（写）＋段 9（读）：同一片区的两个动作，按 `signal.id` 分派。 */
export declare const MEMORY_SIGNALS: readonly SignalId[];
/** 记忆：按 `signal.id` 分派到「写一条」或「检索一次」。 */
export declare function handleMemory(context: HandlerContext): Promise<HandlerOutput>;
/** 契约（`requires`／`provides` 是结构标签；阈值等值域归 A1／所有者，本件不自造）。 */
export declare const memoryModule: RegisteredModule;
/** `MemoryConfig` 的口径提醒（类型只在编译期用；值一律由装配层给）。 */
export type MemoryConfigPort = Pick<MemoryConfig, 'retrievalThreshold' | 'activationDecayExponent' | 'usageBoost'>;
