import { type Main } from './main-types.js';
import type { MainDeps } from './main-deps.js';
/** 造 main：只拿到「钟」与「缓存端口」两样能力，别的一概不给（模块不许自己读盘／读写）。 */
export declare function createMain(deps: MainDeps): Main;
