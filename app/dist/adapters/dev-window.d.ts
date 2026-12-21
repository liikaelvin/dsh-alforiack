/**
 * adapters/dev-window.ts —— **开发者模式 · 观察窗**（R48：三条只读 `/dev` 路由 ＋ 测试时钟）
 *
 * ## 它是什么（契约 `team/spec-dev-window.md` §一～§三、§七）
 * 产品黑箱的**只读观察窗**：把产品**自己已经写盘**的轮档（`app/runtime/turns/<turn>.json`）、
 * 当前断面（`app/runtime/snapshot.json`）与库文件条目数**摆开**，**不触发任何计算、不重算、不插桩**。
 * 另有**测试时钟**：只在 `PRODUCT_DEV=1` 时挂在 `cli/serve.ts` 的钟上，位置是装配点（`ports/clock.ts` 的端口），
 * 产品 core 不感知"这是测试时间"——它只收到一个 `now`（契约 §七 ③）。
 *
 * ## 铁律（照契约 §一、§二逐条）
 * 1. **只读**：本文件的处理器只 `readFileSync／readdirSync／statSync`；**不 import `core/**` 任何东西**
 *    （只 import `node:fs`／`node:path`／两个**类型**），不发第二遍请求，不写盘、不改状态；
 * 2. **失效不影响产品**：任何异常都在本路由里抛给服务层（HTTP 500 ＋ `{code, reason}`），
 *    产品侧不 catch、不感知、无日志（`adapters/local-service.ts` 的错误路径本来就不打日志）；
 * 3. **默认关**：`PRODUCT_DEV` 未设／非 `1` ⇒ `cli/serve.ts` **一条 `/dev` 路由都不挂** ⇒ 一律 404
 *    （不是 403，不解释原因）；
 * 4. **失败可见**：坏文件 ⇒ 该条路由 500 带原因；缺失文件 ⇒ 该格如实写 `exists:false`（不发明值）。
 *
 * ## 测试时钟怎么"注入而不长出 dev 分支"
 * - `createTestClock(realNow)` 造一只**普通 `ClockSource`**（产品只认这个端口）＋一个 `timeSource()` **能力探针**；
 * - `cli/serve.ts` 在装配处把 `clock` 换成它（`now = realNow + offset`）——产品 core 里**没有**任何 `if (isDev)`；
 * - 留痕靠 `adapters/turn-time-stamp.ts` 的 `stampTimeSource(payload, clock)`（**产品中性件**，不在本文件里）：
 *   **只有**钟带 `timeSource()` 这一能力时才往轮档加 `timeSource`／`offsetSeconds`／`atReal` 三格；
 *   产品默认钟**没有**这个能力 ⇒ 轮档**一字不改**（"不设 PRODUCT_DEV 时逐字相同"就是靠这一格实现的）。
 *   ⇒ 产品侧（`adapters/ui-api-wired.ts`）只 import 那个中性件，**不 import 本文件**：删掉观察窗三个文件，
 *     产品照样编译、照样跑（契约 §二「面：代码」）。
 *
 * ## 不算什么
 * 不做"编辑内部状态"、不做"重放上一轮"、不做聚合仪表盘（契约 §五）。
 */
import type { ServiceRoute } from './local-service.js';
import type { TestClock, TimeSourceCapable, TimeSourceReading } from './turn-time-stamp.js';
/** 时钟口径读数（页面右上角与 `/dev/clock` 同形；与留痕件同一个形状）。 */
export type DevTimeReading = TimeSourceReading;
/** 带 `timeSource()` 能力的钟（本文件造的测试钟满足它；产品默认钟不满足 ⇒ 轮档不加格）。 */
export type TestClockPort = TimeSourceCapable;
export type { TestClock };
/**
 * 造一只测试钟：`now()` ＝ `realNow() + offset`（偏移 0 ⇒ 与真实墙钟逐字同值）。
 * **不缓存**：每次读都现取（与 `cli/serve.ts` 的既有真实钟同一纪律）。
 */
export declare function createTestClock(realNow: () => number): TestClock;
/** `/dev/turn/:n` 的路径前缀（`matches` 用它认路；服务层的路由表是逐字匹配，见 `local-service.ts` 的 `matches`）。 */
export declare const DEV_TURN_PREFIX = "/dev/turn/";
/** 观察窗要读的四样东西（全部由装配点给路径；本件不自定位、不读配置）。 */
export interface DevWindowConfig {
    /** 轮档目录（产品落点：`adapters/ui-api-wired.ts:PRODUCT_TURNS_DIR`）。 */
    readonly turnsDir: string;
    /** 当前断面文件（产品落点：`core/snapshot.ts:SNAPSHOT_FILE`）。 */
    readonly snapshotFile: string;
    /** 库文件清单（名字 ＋ 路径；只报条目数，不搬内容）。 */
    readonly libraryFiles: readonly {
        readonly name: string;
        readonly path: string;
    }[];
    readonly clock: TestClock;
}
/**
 * 造 `/dev` 的五条路由（三条只读 ＋ 时钟两读一写口径）。
 * **调用点唯一**：`cli/serve.ts` 在 `PRODUCT_DEV=1` 时才把本表接在 `buildAllRoutes` 之后。
 */
export declare function buildDevRoutes(config: DevWindowConfig): readonly ServiceRoute[];
