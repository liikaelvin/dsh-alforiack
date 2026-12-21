/**
 * `ui-api-config.ts` —— **UI 接口面的配置与动作清单**（从 `ui-api.ts` 按职责拆出）。
 *
 * 只放"入口拿什么、服务端认哪些动作"的声明与常量；路由装配在 `ui-api-routes-*.ts`。
 */
/**
 * **服务端"静态读动作"清单**（`task-131` 消歧：**它与"服务端 GET 路由集"不是同一个集合**）。
 *
 * ⚠️ **同名不同物，读的人注意**：
 * - **本常量**＝**手写的静态清单**（`/health` 与"她自己的东西"之前那 9 条；**不含**后加的
 *   `GET /self/diary`／`GET /self/memory`／`GET /self/relation`／**`GET /pair/qr`**）；
 * - **服务端真正的 GET 路由集** ＝ 运行时由 `buildUiRoutes`／`buildSelfRoutes`／`buildPairRoutes`
 *   装配出来的那些（**权威以路由表为准**；本清单只是**旧快照**，仅供"写入口/读入口"的对照）。
 * ⇒ **判"服务端有没有某条 GET"时，一律查路由表，不要查本常量**（`task-130` 复核因此一度误判）。
 */
export const READ_ACTIONS = [
    'GET /health',
    'GET /present/self',
    'GET /plugins',
    'GET /state/self',
    'GET /init/type',
    'GET /init/conversion',
    'GET /init/compose',
    'GET /init/irreversible-notice',
    'GET /init/radar',
];
/**
 * 〔H39·FA〕**`/turn` 的旧链旁路登记**（`h39-A.md:21` 要求「须登记」）。
 *
 * 事实：`POST /turn` 的 `runTurnRound` 里，`body.legacyTurn === true` 时仍会跑旧链 `runTurn`，
 * 结果经 `replySource='legacy:runTurn'` 回交。它**不是**第三条触发器入口：请求仍从 main 的那一条派发进来
 * （`triggers.extra` 的 `turn` 模块），也不新增写入口（`WRITE_ACTIONS` 一字未动）。
 * 但它**绕开了**新链的读数（`runPipeline` 的六片区 produced／id），所以这一条必须在代码里有名字，
 * 不能只活在注释里。开关参数就是请求体里的这个键；没有默认值（不给＝走新链）。
 */
export const LEGACY_TURN_BYPASS = {
    /** 请求体里触发旧链的键（`true` 才跑旧链；其余一律走新链）。 */
    param: 'legacyTurn',
    /** 旁路发生在哪一层：`/turn` 的 main 派发之内（不是独立入口）。 */
    scope: 'inside-main-dispatch',
    /** 响应里回交的口径键（供核验方认出这一轮是旧链出的）。 */
    readout: 'replySource=legacy:runTurn',
};
/** **落到哪**（机检 ④ 的证据表：路径 ＋ 行号 ＋ 该行应含的符号）。 */
export const LANDS_ON = [
    { endpoint: 'GET /present/self', file: 'app/src/core/shell/presentation.ts', line: 24, symbol: 'presentExpression' },
    { endpoint: 'GET /present/self', file: 'app/src/core/shell/presentation.ts', line: 33, symbol: 'presentedLabels' },
    { endpoint: 'GET /present/self', file: 'app/src/core/shell/trace.ts', line: 70, symbol: 'traceReadings' },
    { endpoint: 'GET /plugins', file: 'app/src/core/plugin/host.ts', line: 180, symbol: 'listMounted' },
    { endpoint: 'GET /plugins', file: 'app/src/core/plugin/host.ts', line: 132, symbol: 'MountedPlugin' },
    { endpoint: 'GET /state/self', file: 'app/src/adapters/file-inputs.ts', line: 143, symbol: 'readStateFile' },
    // `B`：`/init/type` 的**降级实现**落到哪（不再判类型，改为从数据件选型）。
    // `B`：`/init/conversion` 的**降级实现**（只给结论、硬标未实现）。
    // `B`：`/init/compose` 的**真实现**（把已编译结果组成「她将成为谁」的摘要）。
    // `B`：`/init/state`（确认后的只读快照）。
    { endpoint: 'GET /init/state', file: 'app/src/adapters/init-state.ts', line: 155, symbol: 'buildInitStateRoute' },
    // `B`：`/init/radar` 的**位置来源**（当前草稿的真实值；无草稿 ⇒ null ＋ reason）。
    // `task-177`：世界两维的**读回落到哪**——会话优先、其次**既有 `statePath`**（重启后仍读得回）。
    { endpoint: 'GET /init/world', file: 'app/src/adapters/ui-api-world.ts', line: 45, symbol: 'resolveWorldRead(config.session, config.statePath)' },
];
//# sourceMappingURL=ui-api-config.js.map