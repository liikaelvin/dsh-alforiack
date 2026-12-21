import type { MainRuntime } from './main-runtime.js';
import type { PumpOptions, PumpReport } from './main-types.js';
/**
 * 泵入口（前台／后台共用）：`main`＝主队列＋游标＋重放判据；`background`＝后台队列、不跳过游标、不推游标。
 */
export declare function runPump(rt: MainRuntime, target: 'main' | 'background', options: PumpOptions): Promise<PumpReport>;
/** 后台泵：一次一个（同一 main 上串行；前一次没跑完 ⇒ 本次排队等它），且前台泵在跑时先让路。 */
export declare function pumpBackgroundOf(rt: MainRuntime, options: PumpOptions): Promise<PumpReport>;
