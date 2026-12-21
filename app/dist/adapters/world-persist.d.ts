/**
 * adapters/world-persist.ts —— **世界两维的落盘承载（写入侧）**（`task-177`）
 *
 * ## 谁调它（**只有一个调用点**）
 * **`POST /init/confirm`**（既有写入口之一）——**不新增写入口**：
 * `WRITE_ACTIONS` 仍恰 5 条（初始化 ×4 ＋ 一轮对话）；**本文件只是被既有路由调用的适配层函数**，
 * 不是路由、不是端点。
 *
 * ## 怎么落（**只加一个键，其余字节不动**）
 * 在**既有** `statePath` 的 JSON **文本**里**就地插入／就地替换**那个顶层键 `world`：
 * - **不新建状态文件**（同一个文件）；
 * - **其余字节逐字不动**——**不是**"读进来重新序列化"：那会把单行的
 *   `{ "min": 0.2, "max": 0.4 }` 展开成多行，等于顺手重排了别人的文件；
 * - BOM 与末尾换行**照原样**（有则有、无则无）；
 * - **重复确认**时**就地替换**旧的那一块（2 空格行锚点 `^  "world": `）⇒ 不改键序、不叠加。
 * - ⚠️ **如实申报的边界**：就地插入要求状态文件是**2 空格缩进的 JSON 对象**（本仓
 *   `app/selfcheck/fixtures/state-a.json` 等就是这形状）。形状不吻合（找不到结尾 `}`、
 *   或该键不是 2 空格锚点）⇒ **退回**"重新序列化"（2 空格 ＋ 末尾换行）：
 *   **不丢数据**（键值仍全在），代价只是那一份文件被按标准缩进重排（读数里如实标 `reformatted`）。
 *
 * ## 什么算"合法"（**与写档案同一条门**）
 * 复用 `core/compile/world.ts` 的 `validateWorld`：两维**必须逐字**落在各维 4 类里；
 * 缺一维／取值不在枚举内 ⇒ **抛错（可见拒绝）**，调用方（`/init/confirm`）照原样透出 500 ＋ 原因。
 *
 * ## 边界（**不自我免罪**）
 * - **不参与任何计算**：状态文件不进 `compileChain` 的输入 ⇒ 多这个键**不改产物指纹**
 *   （由 `app/selfcheck/check-init-world.mjs` 判据 (i) 实跑核：三次编译指纹逐字相同）。
 * - 本文件**只被确认那一刻调用**（`/init/restart`／`/init/archive` 都不写盘）。
 */
import { type WorldSelection } from '../core/compile/world.js';
import type { WorldShape } from '../core/perception/world-shape.js';
import type { ResolvedWorldSeed } from '../core/init/world-seed.js';
/** 落进状态文件 `world` 块的**世界形状**：两维＋种子＋seedSource＋描述＋权重（`shapeOf` 逐字给）。 */
export interface PersistedWorldShapeBlock {
    readonly nature: string;
    readonly civ: string;
    readonly seed: string;
    readonly seedSource: 'user' | 'random';
    readonly description: string;
    readonly weatherWeights: WorldShape['weatherWeights'];
    /** 〔R77〕建档页那个「与现实同步 是／否」的落点（`team/DECISIONS-xinyun.md` §41 的两种模式）。 */
    readonly sync: boolean;
}
/** 一次落盘的结论（**给调用者当证据**：落没落、落到哪个文件的哪个键、回读是否逐字相等）。 */
export interface PersistedWorldWrite {
    /** 落盘目标（＝既有 `statePath`；**不是新文件**）。 */
    readonly path: string;
    /** 落进去的那个顶层键（恒为 `world`）。 */
    readonly key: string;
    /** 落进去的值（照写；两维＋种子＋seedSource＋描述＋权重）。 */
    readonly world: PersistedWorldShapeBlock;
    /** 回读校验：从**写完的文件**里再读一次，两维是否与落进去的**逐字相等**。 */
    readonly readBackVerifies: boolean;
    /** 这次是**就地替换**（文件里本来就有这个键）／**就地插入**（新加一个键）／**退回重排**。 */
    readonly spliceKind: 'replaced' | 'inserted' | 'reformatted';
}
/** 已有 `world` 值的**字符跨度**（找不到 ⇒ `null`）——替换与"格式对照"两边共用同一处定位。 */
export declare function worldValueSpan(text: string): {
    readonly open: number;
    readonly end: number;
} | null;
/**
 * 把**世界形状**并进既有状态文件（**新增／替换一个顶层键 `world`**）。
 * - 取值非法 ⇒ **抛**（可见拒绝；调用方不会把非法值写进盘）。
 * - 文件读不到／不是 JSON 对象 ⇒ **抛**（**不新建**一个只有 `world` 的文件——那会截断既有状态）。
 * - 成功 ⇒ 返回落盘结论（含**回读校验**：写完立刻从盘上读回比对）。
 * - 〔H52〕`seed` **必填，且必须是已解析的种子**（`ResolvedWorldSeed`）。本件原来的 `seed ?? ''` 兜底**已删**：
 *   空串曾让写侧落 `seed:''`、读侧（`diary-vault.ts:129`）判「缺种子」当场抛，同一次初始化里出现两个种子
 *   （断面是随机非空值、状态文件是空串）⇒ `/turn` 500。现在「空 ⇒ 或随机」只由
 *   `core/init/world-seed.ts:resolveWorldSeedFromText` 判一次，本件只**消费**结果、不再自带兜底。
 */
export declare function persistWorldToStateFile(statePath: string, world: WorldSelection, seed: ResolvedWorldSeed): PersistedWorldWrite;
