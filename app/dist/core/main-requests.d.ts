import type { MainRuntime } from './main-runtime.js';
import type { MainRequest, RequestPumpReport } from './main-request-types.js';
import type { RequestQueueTicket } from './request-queue.js';
/**
 * 〔B-31〕**入队一个请求**（`{roundAt, signals}`）：只排队、不执行，回交一张票。
 * 进门先验两样（都在入队之前，**不占号、不占位**）：`roundAt` 是有限数、每条信号的 `id` 在清单里。
 * 队列满 ⇒ `RequestQueueFullError`（red，点名容量／队里条数／被拒的是哪一条），**不静默丢**。
 */
export declare function submitRequest(rt: MainRuntime, request: MainRequest): RequestQueueTicket;
/**
 * 〔B-31〕**抽干请求队列**：按 `roundAt` 升序（同刻按到达序，稳定）**串行**跑，一次只跑一个请求；
 * 已有一次抽干在跑 ⇒ 本调用**加入**它（不并发跑第二轮）。读数：`receipts`／`late`／`full`／水位。
 */
export declare function pumpRequests(rt: MainRuntime): Promise<RequestPumpReport>;
