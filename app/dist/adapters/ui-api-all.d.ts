/**
 * adapters/ui-api-all.ts —— **唯一权威"服务组合"**（`task-159`）
 *
 * ## 为什么要有这个文件
 * `task-159` 撞出一个**产品级组合缺陷**：**各启动器挂载的路由集不一致** ⇒
 * 同一份客户端在不同"服务组合"下会 **404**（实测：`/self/diary` 在漏挂 self 组的服务上返回
 * `404 未暴露的路径`），而当时的机检**只读声明、不发真实请求**，看不出来。
 * ⇒ 从此**起服务一律用本文件的 `buildAllRoutes`**，**不再各自拼盘子**。
 *
 * ## 五组（缺一不可是口径，不是建议）
 * | 组 | 构造器 | 说明 |
 * |---|---|---|
 * | ui | `buildUiRoutes` | 只读呈现与初始化状态申报（`/present/self`、`/plugins`、`/init/*`…） |
 * | write | `buildWriteRoutes` | 初始化四步 ＋ 对话一轮（**服务端写入口恰 5 条**） |
 * | self | `buildSelfRoutes` | 她自己的东西（`/self/diary`、`/self/memory`、`/self/relation`） |
 *
 * **免鉴权集恰为** `['GET /pair/qr', 'GET /mobile']`（Lead 已批准；**再加第三条必须走裁定**）。
 * **不改任何既有接口语义**：本文件只做**组合**。
 *
 * ## `p2`（R-031：改前 → 改后；**产品入口接 main**）
 * - **改前**：组合里**没有**生命周期事件的落点 ⇒ `app.open`／`app.close`／`tick` 在服务上**无一入口**。
 * - **改后**：多挂一组 `buildSignalRoutes`（三条 `GET`：`/app/open`／`/app/close`／`/tick`（外部路由名，沿用旧契约；
 *   〔H39·FA〕语义是「心跳档一拍」，代码内一律叫 `beat`）），只把请求翻成**信号**
 *   交给 `core/main.ts` 的 `pump()`。**是 `GET`、不加写入口**（`WRITE_ACTIONS` 一字未动）、**免鉴权集不变**
 *   （两条仍是 `['GET /pair/qr', 'GET /mobile']`；这三条要鉴权）。
 * - **五组读数不变**：`ui8/write5/self3/pair1/mobile1` 不含这一组，`ROUTE_GROUPS` 仍是五组。
 */
import { type UiWriteApiConfig, type SelfViewConfig } from './ui-api.js';
import { type BootFacts } from './ui-api-boot.js';
import type { ServiceRoute } from './local-service.js';
/** 组合所需的全部配置（＝五组配置的并集 ＋ 两条只读事件口）。
 *  `w-hb` **补**一个**可选**字段 `persona`：心跳那一路「真开口」要人设原文。**`X4` 起不再是断点**：
 *  不给 ⇒ `buildAllRoutes` 用 `personaProviderOf(snapshotPath ?? SNAPSHOT_FILE)` 从断面档案现算
 *  （`derive/live-persona.ts`）；现算不出来 ⇒ 心跳回显式注记「缺档案 persona ⇒ 不开口（不代人设）」。 */
export type AllRoutesConfig = UiWriteApiConfig & SelfViewConfig & {
    readonly persona?: () => string;
    /**
     * `B`：启动界面的**事实**来源（可选）。不给 ⇒ 读既有 `hibernate` 缓存片区
     * （`<cacheRoot ?? app/runtime/cache>/hibernate.json`，写者是 `core/hibernate.ts`）。
     * 给了就**整份照用**（自测／换数据源；本件不合并两份事实）。
     */
    readonly bootFacts?: () => BootFacts;
    /**
     * 〔R37〕建档案页那两个落点的**显式覆盖**（都可选）：
     * - 不给 ⇒ 记忆库＝产品读口 `app/runtime/memory.json`（`turn-assembly.ts:RUNTIME_MEMORY_FILE`）、
     *   认知层＝`app/runtime/cognition.json`；
     * - 门禁／自测指到 `_tmp/**` ⇒ 不碰真实运行态。
     */
    readonly memoryPath?: string;
    readonly cognitionPath?: string;
    /**
     * 〔R69〕认知层**副状态**落点（工作窗口＋便签；缺省＝`app/runtime/cognition-side.json`）。
     * 不给 ⇒ 走 `adapters/cognition-side-store.ts:cognitionSideFile()` 的缺省；给 ⇒ 让自测／门禁不碰真实运行态。
     */
    readonly sidePath?: string;
    /**
     * 〔H74〕**现实同步**是否接上（缺省＝不接）。
     * - 不给／`false` ⇒ `/app/open`／`/tick` 响应**逐字不变**（`app/scripts/check-routes.mjs` 自搓配置、
     *   不给这一格 ⇒ 门禁**不触网**）；
     * - `true` ⇒ 挂 `createWeatherRealityReadout({clock, cacheRoot, statePath})`（产品入口＝`cli/ui-shell.ts`）。
     * 这是**开关**不是数值：15 分钟与端点都在 `adapters/weather-reality.ts`（所有者裁定），本层不另定。
     */
    readonly weatherRealityEnabled?: boolean;
    /**
     * 〔H76〕**用户开关**：是否同步现实天气（缺省＝开，口径在 `adapters/ui-api-wx.ts` 的
     * `readWeatherSyncSetting`／`WEATHER_SYNC_DEFAULT`）。
     * - `false` ⇒ 读数块**照出**，但 `source='推算'`、IP／天气端点**零请求**（全走本地马尔可夫／种子）；
     * - 缺省／`true` ⇒ 现行为。
     * **与 {@link AllRoutesConfig.weatherRealityEnabled} 是两级门**：前者管「块挂不挂」，本格管「挂上后触不触网」。
     * 本层只转发，不做判定（判定只在 `ui-api-wx.ts` 一处）。
     * 〔R78〕同一格现已声明在 `UiApiConfig.weatherSync`（`/turn` 的抓取那一步也要看见它）；这里保留是为了
     * 不动 H76 的文档与调用方写法，类型逐字相同。
     */
    readonly weatherSync?: boolean;
    /**
     * 〔R24〕**OpenAI 兼容端点**的挂载配置（可选；不给 ⇒ 两条 `/v1/*` 路由**不挂**，既有组合逐字不变）。
     * - `modelId`：对外的模型 id（DSH provider 的 `models[].id`）；
     * - `deadlineSeconds`：**宿主给的**每轮预算（绝对截止时刻＝读钟＋它；产品侧不发明步长）；
     * - `ownedBy`：OpenAI `owned_by`（可选）。
     * 内部说话仍是**同一条链**：`turnForOpenAi`（＝`POST /turn` 的 `turnHandler`），本组合不新造逻辑。
     */
    readonly openAi?: {
        readonly modelId: string;
        readonly deadlineSeconds: number;
        readonly ownedBy?: string;
    };
};
/**
 * `X4`（总表 `M4`）：**默认 persona 取用口**——按断面 `character.archive`（六字段是输入／状态，瘦身后仍落盘）
 * 现算一次人设原文，算式只有 `core/derive/live-persona.ts:personaOfArchive` 一处（与 `/turn` 同一个出口）。
 *
 * - 现算不出来（断面缺／档案不是认得的形状）⇒ 返回 `''`：心跳那一路的既有**显式**注记
 *   「有穿越但缺档案 persona ⇒ 不开口（不代人设）」照旧生效。**不新增 500、不编人设**。
 * - 只在真开口那一刻被调（`adapters/ui-api-heartbeat.ts:beatDeps`）；不写盘、不缓存派生串。
 */
export declare function personaProviderOf(snapshotFile?: string): () => string;
/** **唯一权威组合**：五组一次性挂齐（顺序固定，便于读数比对）。 */
export declare function buildAllRoutes(config: AllRoutesConfig): readonly ServiceRoute[];
/** 五组的**组名**（机检读数用；`DF-013` 逐组断言解析数 >0）。 */
export declare const ROUTE_GROUPS: readonly string[];
/**
 * 〔H39·FA·A①〕**main 之外的第二执行器清单**（〔H42·V4〕**已清空**）。
 *
 * 判据原文（`h39-A.md` A①）：触发器只有两类（外部／定时），且**都走 main 同一入口**；「有没有第三条不经过
 * main 的入口」是判据。
 *
 * 历史（H39）：`GET /heartbeat` 曾是唯一一条——不 `createSignalBridge`／不 `enqueue`／不 `pump`／整跳无 `seq`，
 * `settleAtEntry`（写断面 `character.proactive.settle`）＋`writeSnapshot`（断面落盘）＋开口那一次模型调用
 * 全在入口里做，因此这条数组里登记着 `'GET /heartbeat'`。**登记不等于收归**（`h39-V.md:19`）。
 *
 * 现在（H42·V4）：处理搬进 main 的模块层 `core/modules/heartbeat-beat.ts`（`s14.time` 的监听者，
 * 端口由 `createWiredMain({ timeStep })` 注入），`GET /heartbeat` 只负责可见性闸 ＋ 把请求翻成信号
 * （`enqueue`→`pump()`），整拍有 `seq`、断面经 `main.io.writeText('snapshot', …)` 落盘。
 * ⇒ 本清单**为空**；「已并入 main」这件事的可核读数是模块 id `heartbeat-beat` 与 `/heartbeat` 响应里的
 * `signal.path='wired-main:pump'` ＋ `signal.seq`（不是这条数组）。
 *
 * 其余两条候选仍不在此列，理由逐条（H42·V4 核过）：`GET /proactive` 是只读刷新（不写盘、无定时器）；
 * `body.legacyTurn` 是同一条 main 派发进来的旁路（`adapters/ui-api.ts` 的 `LEGACY_TURN_BYPASS`）。
 */
export declare const SECOND_EXECUTOR_ROUTES: readonly [];
