import type { DiaryPort } from '../core/tools/model-tools.js';
/** 造一个只写的日记端口（`at`＝这一拍的时刻，`dir`＝日记目录）。 */
export declare function createDiaryPort(at: number, dir?: string): DiaryPort;
