/**
 * core/subconscious/ingest.ts —— S3 原文入库＋情景成云（纯函数、零模型、零魔数、**不落盘**）
 *
 * ## 口径出处（不新造）
 * - `team/memory-v2-structure.md` §〇-1「所有细节都收进空间」：**保存单位＝原文**，入库不摘要、不切碎、不改写；
 *   §一「计量单位＝意群」：一句话进来先切成意群（切分归 S2 的 `splitSenseGroups`，本件不重实现）。
 * - 同件 **§四「情景＝引力」**：
 *   - 成云判据 ＝ **共享情境标记 ＋ 中间无中断**；
 *   - 「情景相关性＝两个意群**共享标记的比例**（0–1 比例，天然，不用拍常数）」；
 *   - 「**中断是布尔事实**：你离开过（离线／回来）、她睡过、跨日界、长时间无人应答 ⇒ 中断即分家」
 *     —— 故中断由**调用方给布尔**，本件**不自判**（不读时钟、不知昼夜）。
 * - 批任务 S3 简报：输入＝一句话（含说话人／时刻／情境标记）＋中断布尔；动作＝①整句存 `Detail` ②切意群
 *   ③按「共享标记比例 ＞ 0 且与上一句无中断」归入情景；输出＝新增 detail／senseGroups／所属 scene id（或新建）。
 * - 数据结构与构造器全部来自 S1 `./model.ts`（本件**不复制**其校验，也不改它一行）。
 *
 * ## 纪律
 * - **不落盘**：本件不 import 任何文件系统模块；只返回结果对象（新 `Store` 也在内存里）。
 * - **纯函数**：不读系统时钟（`t` 由调用方给）、不读环境、不取随机、不调模型；同输入同输出。
 * - **计数／比例，不设阈值**：唯一的判据是「共享标记比例 **＞ 0**」——这是设计件原文的严格大于零，
 *   不是拍的阈值；比例本身以 `shared/union` 计算（见下「团队构造」）。
 * - **不静默**：S2 的 `flags`（含 `two-verbs` 自检红、`overlong`／`short-standalone`／`word-cut`）**原样带出**，
 *   入库不吞、不改、不「修好」；`selfCheckOk` 一并回传，由调用方决定怎么办。
 *
 * ## 团队构造·可调（设计件未给，本件显式标注，取值可被外部仪器复算）
 * 1. **意群 id**：`SenseGroup` 无 `id` 字段（S1 简报字段表里没有），而 `Detail.senseGroupIds` 需要字符串
 *    ⇒ 用**派生标签** `${sentenceId}#${start}`（同句内 `start` 唯一，故天然唯一）。不是新数据，可复算。
 * 2. **情景 id**：新云以**开云那句**命名 ⇒ `${sceneIdPrefix}:${sentenceId}`，前缀默认 `scene`。
 *    理由：id 必须由调用方数据决定才可复现（本件不取时钟、不取随机），而「开云第一句」是云的天然身份。
 * 3. **`f`（烂度）**：`SenseGroup.f` 必填。新入库的细节**尚未经历侵蚀** ⇒ 默认取 `0`
 *    （＝设计件 §七「可读 → 半烂 → 读不出」量程的**可读端点**，不是阈值）；调用方可经 `request.f` 覆盖。
 * 4. **情景标记的累积**：句子并入某云时，云的 `marks` 取**并集**（保首次出现序）。
 *    理由：云代表这段相处的**情境**，不是只代表开云那一句；不并集的话，同一场相处的后续句子会仅因
 *    「与开云句无交集」而被分家，与 §四「话题跳跃不切断」相悖。并集不引入数值。
 * 5. **比例口径**：`shareRatio = |新句标记 ∩ 云标记| ÷ |新句标记 ∪ 云标记|`（Jaccard，对称、无方向假设）。
 *    设计件只说「共享标记的比例」未指定分母 ⇒ 本件同时回传 `sharedMarks`（共享标记清单，与分母无关），
 *    使「比例 ＞ 0」这条判据**不依赖**该口径选择。
 * 6. **「上一句」的定义**：`store.details` 的**末条**（插入序即出现序，见 S1 `Store` 文档）；
 *    其所在云＝候选云。首句 ⇒ 无候选 ⇒ 开新云。
 *
 * ## 订正 H31（所有者裁定）：情景的断开判据**只剩两条**〔旧文一字不删，以本段为准〕
 *
 * 所有者裁定（原话）：「**情景的划分标准只有两个量**：**用户是否在线** ＋ **时间**（跨日即断）。
 * **没有"她睡了"、没有地点/活动变化**」。
 *
 * 据此，本件的断开判据从「调用方布尔 `interrupted`（离线／睡着／跨日／长时间无应答）＋ 共享标记比例为 0」
 * 收缩为下面**两条事实**，二者皆由调用方给（本件仍**不读时钟、不判昼夜**）：
 * - **① 在线翻转**：`request.onlineResumed === true`＝用户**离线之后重新上线**，本句是回来后的第一句；
 * - **② 跨日**：`request.dayBoundariesCrossed > 0`＝与上一句之间跨过的日界数（`0`＝同一天）。
 * 判据序（先到先判）：没有上一句 ⇒ 开新云；跨日 ⇒ 开新云；在线翻转 ⇒ 开新云；都不成立 ⇒ 并入上一句所在的云。
 *
 * **被删除的断开依据**（不再参与任何判定，只作读数回传）：共享情境标记比例为 0。
 * ⇒ 地点／活动／天光／在场者变了**不再断**（`marks` 照旧累积、照旧回传，但**不再是判据**）；
 * 「她睡了」「长时间无人应答」不再是本件的入参（`interrupted` 一格已删）。
 *
 * **情景 id 随之改形**（判据变了，id 必须能区分两种断开）：`<prefix>:<kind>:<sentenceId>`，
 * `kind` ∈ `open`（首云）／`online-resumed`（同一天内又一次上线）／`cross-day`（跨日开的新云）。
 * ⇒ 「同一天内的多次上线」与「跨日」在 id 上可分辨，且每个 id 仍**唯一**（`sentenceId` 在库内唯一）。
 *
 * **兼容性（如实申报，不静默）**：旧库里已有 `scene:<sentenceId>` 形态的 id（产品 `state.json` 里就有）。
 * 本件**不迁移、不重写**旧 id——旧云照旧可被并入（并入判据不看 id 形状），只有**新开**的云用新形态。
 * 形状变化对读侧的影响：`layers.ts:sceneEvidence` 只比 id 是否相等，不做形态解析，故无需改它。
 *
 * ## 订正 H83·dr（梦境云）：追加第三条断开事实 `sleptSince`〔旧文一字不删，以本段为准〕
 *
 * 梦要「生出一朵**梦境云**」（`team/spec-dream.md` L37／L43：「梦境云**与情景云等价**：同一套存储、检索、侵蚀、读出」），
 * 而梦句的上一句是**现实**云里的话 ⇒ 若不断开，梦句会被并进那朵现实云（`scenes.length` 不变），判据当场不成立。
 *
 * **用哪条事实断**：`team/memory-v2-structure.md` L44 把中断事实明列为四条（你离开过／**她睡过**／跨日界／长时间无人应答），
 * 其中「她睡过」正是梦的前置事实 ⇒ 本条**不是新机制**，是那份清单里已有、`ingest.ts` 原先没接的一条。
 * 不接受「传 `onlineResumed=true` 冒充」（那是造事实：用户并没有离线后回来）。
 *
 * - 入参 `sleptSince?: boolean`（缺省 `false`；给了非布尔 ⇒ **抛**，不猜）；
 * - 判据序（先到先判）：无上一句 ⇒ 开新云；跨日 ⇒ 开新云；**`sleptSince === true` ⇒ 开新云**；`onlineResumed` ⇒ 开新云；
 *   都不成立 ⇒ 并入上一句所在云；
 * - 情景 id 随之多一种 `kind`：`slept`（形态 `<prefix>:slept:<sentenceId>`，`sentenceId` 在库内唯一 ⇒ id 仍唯一）；
 * - **兼容**：旧库/旧调用方不传这一格 ⇒ 行为与订正前**逐字相同**（缺省 `false`，不是「她一直没睡」的事实断言）。
 * - 与 H31 的关系：H31 把**产品回合**的断开收窄为「在线＋时间」两条（所有者原话针对**现实相处**的划界）；
 *   本段只给**梦**这一条入口用（`dream.ts:dreamPass` 是唯一调用方），**不改**产品 `/turn` 的判据面。
 *
 * ## 订正 H126·si（所有者裁定「分情景收进心云」）：`scopes` 改可选，判定移驻 `scene-scope.ts`〔旧文一字不删，以本段为准〕
 *
 * 所有者裁定（run-mw6268wn-fk7x 目标）：「切意群、分情景都是心云自己的事」⇒ 写入**不再要求**调用方传情境标记：
 * - `IngestRequest.scopes` 改**可选**：不传 ⇒ 由 `scene-scope.ts` 内部推（天光＝`world/daypart.ts` 八段由 `t`
 *   现算；活动＝`text` 关键词粗判；跨日／相邻间隔 > 40 分钟由 `t` 现算）；**不调模型、不读时钟、不读环境**。
 *   传了 ⇒ 逐字照旧（H31／H83·dr 判据面不变，`decision.sceneScope` 读数为 `null`）。旧库不迁移、不改写。
 * - 断开判据**追加**两条（**仅内部推导路径**）：间隔 > `SCENE_GAP_SECONDS`；活动/天光变化。后者与 H31
 *   「没有地点/活动变化」有口径张力 ⇒ 按 PLAN §6-Q1 选项 A 保底实现，**团队构造·待所有者裁**。
 * - 判定实现与标记比较（`compareMarks`／`unionMarks`）移驻 `scene-scope.ts`（架构 D2：本件已在
 *   `check-code-health`「新超线」红单，行数不得更差）；判据面仍以本文件头各订正段为准。
 * - 既有断开判据（`dayBoundariesCrossed`／`onlineResumed`／`sleptSince`）**一条不删**、原判定序不变；
 *   内部现算的跨日是「或」的**追加**来源（两者都断，读数里分别点名）。
 *
 * ## 订正 H128（所有者裁定「分情景只按时间断」）：活动/天光降为读数〔旧文一字不删，以本段为准〕
 *
 * 依据＝`app/reports/h127-verify.md` 错 1／错 2（活动词表命中差异与天光整点把 5 分钟内的连续对话切成两朵云）：
 * - 断开判据面收回「时间」：无上一条／跨日／间隔 > `SCENE_GAP_SECONDS`／睡眠／在线翻转（判定唯一份在
 *   `scene-scope.ts:decideSceneOpen`，见其文件头「订正 H128」）；**活动/天光变化不再断开**。
 * - `SceneScopeReading.activityChanged`／`daypartChanged` 与 `marks` 照算照回传——**只作读数**，不参与判定。
 * - `SceneOpenKind`／`SceneDecisionRule` 里的 `scope-change` **保留在联合里但不再产生**（删成员属扩面改动，
 *   外部仪器按 id 复算）。
 * - `marksRole: 'inferred-breaks'` 字面量**保留**（改名会牵动联合类型与仪器断言）；〔H128〕起其语义是
 *   「内部推的标记（读数通道）」，不再含「参与断开」。
 * - 旧库读取与 `scopes` 可选化（订正 H126·si）**一字不动**。
 *
 * ## 已知接口缺口（如实申报，不在本件偷偷补）
 * `model.ts` 只提供 `storeAddScene`（拒重 id），**没有**「替换/更新某个情景」的公开操作；
 * 而并集累积（第 4 条）需要就地更新云的 `marks`／`detailIds`。本件因此在本文件内用
 * `replaceScene()` 组合出**新且冻结**的 `Store`（只读替换，原 `Store` 与原 `Scene` 对象都不动），
 * 并在返回前跑 `assertStore()` 自证形状合法。是否把该操作上收进 `model.ts`，留给 S1／下一批决定。
 */
import { assertStore, makeDetail, makeScene, storeAddDetail, storeAddScene, storeAddSenseGroup, storeAttachDetailToScene, } from './model.js';
import { splitSenseGroups } from './sense-group.js';
import { compareMarks, decideSceneOpen, resolveSceneScopes, unionMarks } from './scene-scope.js';
/** 统一抛法（同仓风格：前缀标模块，不兜底、不猜默认值）。 */
function fail(message) {
    throw new Error(`[subconscious] ${message}`);
}
/** 新云 id 的默认前缀（团队构造·可调；见文件头第 2 条）。 */
export const DEFAULT_SCENE_ID_PREFIX = 'scene';
/**
 * 意群 id 的派生规则（团队构造·可调；见文件头第 1 条）。
 * 外部仪器可用它复算 `Detail.senseGroupIds`，不必依赖本件内部。
 */
export function senseGroupIdOf(sentenceId, start) {
    return `${sentenceId}#${start}`;
}
/**
 * 情景 id 的派生规则（团队构造·可调第 2 条；〔订正 H31〕加 `kind` 以区分两种断开）。
 * 外部仪器可用它复算 `scene.id`，不必依赖本件内部。
 */
export function sceneIdOf(sentenceId, kind = 'open', prefix = DEFAULT_SCENE_ID_PREFIX) {
    return `${prefix}:${kind}:${sentenceId}`;
}
/** 〔H91·fw〕缺注入时的**点名行**（逐字，供核验方 grep）。 */
export const FORGETTING_MISSING_INJECTION = '缺注入：IngestRequest.forgetting（weight／shock／consolidationLevel）';
/** 用同 id 的新情景对象替换旧的那个，返回**新的冻结 `Store`**（原对象不动；形状走 `assertStore` 自证）。 */
function replaceScene(store, scene) {
    if (!store.scenes.some((item) => item.id === scene.id)) {
        throw new Error(`[subconscious] replaceScene 目标情景不存在：${JSON.stringify(scene.id)}`);
    }
    const scenes = store.scenes.map((item) => (item.id === scene.id ? scene : item));
    const next = Object.freeze({
        details: store.details,
        senseGroups: store.senseGroups,
        points: store.points,
        scenes: Object.freeze(scenes),
        // 〔H172·tp〕话题是 Store 的第五个集合：非规范构造点必须原样带回（否则静默抹掉话题）。
        topics: store.topics,
    });
    assertStore(next);
    return next;
}
/** 找出某条细节所在的云（设计件 §四：一条细节一次相处只属一朵云；不在任何云里 ⇒ `undefined`）。 */
function sceneOfDetail(store, detailId) {
    return store.scenes.find((scene) => scene.detailIds.includes(detailId));
}
/**
 * 把一句话入库并成云（**纯函数**：同输入同输出，不落盘、不取时钟、不读环境）。
 *
 * 步骤＝简报三步：① 整句存 `Detail`（原文不改写）② 按 S2 切意群 ③ 按〔订正 H31〕两条判据归入云。
 * 判据序（先到先判）：
 *   库里无上一句 ⇒ 开新云；`dayBoundariesCrossed > 0` 或内部现算跨日（〔H126·si〕追加来源）⇒ 开新云；
 *   `sleptSince === true` ⇒ 开新云；`onlineResumed === true`（离线后重新上线）⇒ 开新云；
 *   〔H126·si·仅内部推导路径〕间隔 > `SCENE_GAP_SECONDS` ⇒ 开新云；
 *   否则 ⇒ 并入候选云（并把标记并进云的 `marks`）。
 * **调用方给的情境标记（地点／活动／天光）变化不再断开情景**（旧判据「共享比例为 0」已删，见文件头订正 H31）；
 * 〔H128·订正〕没传 `scopes` 时活动/天光由内部推导，**同样不断开**（只进读数与 `marks`，见文件头订正 H128）。
 *
 * 自检红（`selfCheckOk === false`）**不阻断入库**——设计件 §〇-1「所有细节都收进空间，不丢弃」；
 * 红标记进 `flags` 如实回传，处置权在调用方。
 */
export function ingestSentence(store, request) {
    assertStore(store);
    // 〔订正 H31〕两条断开判据的入参校验：非布尔／非非负整数 ⇒ 抛（不猜、不夹、不默认）。
    if (typeof request.onlineResumed !== 'boolean') {
        fail(`入库.onlineResumed 须为布尔（判据①：用户离线后重新上线）：${JSON.stringify(request.onlineResumed)}`);
    }
    if (typeof request.dayBoundariesCrossed !== 'number' || !Number.isInteger(request.dayBoundariesCrossed)) {
        fail(`入库.dayBoundariesCrossed 须为整数（判据②：跨过的日界数）：${JSON.stringify(request.dayBoundariesCrossed)}`);
    }
    if (request.dayBoundariesCrossed < 0) {
        fail(`入库.dayBoundariesCrossed 须为非负整数（判据②：跨过的日界数）：${request.dayBoundariesCrossed}`);
    }
    // 〔订正 H83·dr〕判据③「她睡过」：给了就必须是布尔（缺省 false 是旧调用方的行为，不是「她一直没睡」的断言）。
    if (request.sleptSince !== undefined && typeof request.sleptSince !== 'boolean') {
        fail(`入库.sleptSince 须为布尔（判据③：她睡过 ⇒ 梦境云开新云，H83·dr）：${JSON.stringify(request.sleptSince)}`);
    }
    // 〔H126·si〕上一句提前取（内部推导要用它的 text／t；仍是 `store.details` 末条，与「上一句」的既有定义同一条）。
    const previousDetail = store.details.length === 0 ? undefined : store.details[store.details.length - 1];
    // 〔H126·si〕没传 `scopes` ⇒ 内部推（`scene-scope.ts`：天光＋活动＋间隔；不调模型、不读时钟）；
    // 传了 ⇒ `sceneScope === null`，旧路径逐字不变（H31／H83·dr 判据面原样）。
    const { scopes, sceneScope } = resolveSceneScopes(request.scopes, request.text, request.t, previousDetail === undefined ? null : { text: previousDetail.text, t: previousDetail.t });
    // ① 切意群（S2；切分器不造身份字段，`sentenceId`／`t`／`f`／`scopes` 由本件给）
    const split = splitSenseGroups({
        text: request.text,
        sentenceId: request.sentenceId,
        t: request.t,
        f: request.f ?? 0,
        scopes,
        ...(request.lexicon === undefined ? {} : { lexicon: request.lexicon }),
    });
    // ② 整句存为 Detail（原文即保存单位；意群 id 是派生标签，可复算）
    // 〔H91·fw〕遗忘载荷**随调用方注入**：给了就带（`makeDetail` 走 `assertForgettingFieldsOf` 校验），
    // 缺就不带（不造值、不留占位）。缺注入的读数在 `forgettingReading` 里点名（不静默）。
    const senseGroupIds = split.groups.map((group) => senseGroupIdOf(group.sentenceId, group.start));
    const detail = makeDetail({
        id: request.sentenceId,
        text: request.text,
        t: request.t,
        speaker: request.speaker,
        senseGroupIds,
        // 〔H107·tm〕来源格：调用方给了就带（`makeDetail` 只判非空串），缺就不带。
        ...(request.source === undefined ? {} : { source: request.source }),
        ...(request.forgetting === undefined ? {} : { forgetting: request.forgetting }),
    });
    const forgettingReading = Object.freeze({
        injected: request.forgetting !== undefined,
        missing: request.forgetting === undefined ? FORGETTING_MISSING_INJECTION : null,
    });
    // ③ 归属判定：候选＝上一句所在的云；判定实现移驻 `scene-scope.ts`（〔H126·si〕架构 D2；判据面见文件头各订正段）。
    const candidate = previousDetail === undefined ? undefined : sceneOfDetail(store, previousDetail.id);
    const candidateMarks = candidate === undefined ? [] : candidate.marks;
    const { shared, unionCount } = compareMarks(scopes, candidateMarks);
    const shareRatio = unionCount === 0 ? 0 : shared.length / unionCount;
    const { rule, openKind } = decideSceneOpen({
        hasPrevious: candidate !== undefined,
        dayBoundariesCrossed: request.dayBoundariesCrossed,
        onlineResumed: request.onlineResumed,
        sleptSince: request.sleptSince === true,
        sceneScope,
    });
    const sceneCreated = rule !== 'join-scene';
    const sceneId = sceneCreated
        ? sceneIdOf(request.sentenceId, openKind, request.sceneIdPrefix ?? DEFAULT_SCENE_ID_PREFIX)
        : candidate.id;
    const decision = Object.freeze({
        rule,
        candidateSceneId: candidate === undefined ? null : candidate.id,
        sharedMarks: shared,
        unionMarkCount: unionCount,
        shareRatio,
        shareRatioDefinition: 'shared/union',
        marksRole: sceneScope === null ? 'reading-only' : 'inferred-breaks',
        onlineResumed: request.onlineResumed,
        dayBoundariesCrossed: request.dayBoundariesCrossed,
        sceneScope,
    });
    // ④ 装配新 Store：细节 → 意群 → 云（新建或并入）→ 细节入云
    let next = storeAddDetail(store, detail);
    for (const group of split.groups)
        next = storeAddSenseGroup(next, group);
    if (sceneCreated) {
        next = storeAddScene(next, makeScene({ id: sceneId, opensAt: request.t, marks: scopes, detailIds: [] }));
    }
    else {
        const current = candidate;
        next = replaceScene(next, makeScene({
            id: current.id,
            opensAt: current.opensAt,
            marks: unionMarks(current.marks, scopes),
            detailIds: current.detailIds,
        }));
    }
    next = storeAttachDetailToScene(next, sceneId, detail.id);
    const scene = next.scenes.find((item) => item.id === sceneId);
    return Object.freeze({
        store: next,
        detail,
        senseGroups: split.groups,
        senseGroupIds: Object.freeze([...senseGroupIds]),
        scene,
        sceneId,
        sceneCreated,
        decision,
        selfCheckOk: split.selfCheckOk,
        flags: split.flags,
        forgettingReading,
    });
}
//# sourceMappingURL=ingest.js.map