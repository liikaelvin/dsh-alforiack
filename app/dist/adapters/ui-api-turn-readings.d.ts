/**
 * `ui-api-turn-readings.ts` —— **回合产物的 `readings` 块**（从 `runTurnRound` 的 return 里整段搬出）。
 *
 * 键名、取值与 IIFE 的次序一字未改；只为单文件 ≤400 行。
 */
import type { TurnRoundState7 } from './ui-api-turn-finish.js';
/** 回合产物里的 `readings` 块（按段拆在下面几个 `readings*Of`；键名与次序一字未改）。 */
export declare function turnRoundReadings(roundState: TurnRoundState7): Readonly<Record<string, unknown>>;
