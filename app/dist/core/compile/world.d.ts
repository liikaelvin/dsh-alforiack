/**
 * core/compile/world.ts —— **世界·场景（S1b）**：两维枚举 ＋「强制必选」校验（`task-164`）
 *
 * ## 规格出处（都在 `team/` 内，可引；资产行号＝团队规格已转引的）
 * - `team/spec-world-params.md` **§1**：8 个类型名（**逐字**；引 `世界标签库.md` §一 L16／L46／L75／L103、
 *   §二 L151／L187／L211／L236）；**§2**：参数表 **+2**（`env_nature`／`env_civ`）；**§3**：**16 是组合数、
 *   不是参数数**；**§4**：**强制必选、无默认值** —— 所有者原话「**这是强制。用户必须挑**」（`task-88` 裁）。
 * - `team/spec-init-parallel.md` **§1**：**S1b 世界／场景（单列）**，形态同 S1＝**选类型 ＋ 加描述**；
 *   **§0b**「凡用户可自定义一律『选类型＋加描述』」。
 * - `team/spec-ui.md` **§3 C7**（**冻结件 `T-236`**）：初始化四步＝**写档案 → 编译 → 看雷达图 → 同意／重来**。
 *
 * ## 口径（三条，别读成别的）
 * 1. **类型名逐字照抄，不自拟、不改名**（R-012／OBS-011）；枚举值与依据**是文档给的**。
 * 2. **两个 id ＝ `env_nature`／`env_civ`** —— 属**团队构造 · 文档未载**（id 由
 *    `team/spec-world-params.md` §2·附 定；资产未给该 id）。
 * 3. **无默认值**：缺任一维 ⇒ **拒绝**（不兜底、不随机、不填第一个）。**"必选"＝"用户必须选"**，
 *    不是"系统兜底"（`spec-world-params.md` §4）。
 *
 * ⚠️ **本文件不做**：不产出世界参数的**数值**（那属 `Q-011`／无出厂表）；不把世界接进任何计算链
 *    （`spec-world-params.md` §1 注：世界与那 29 项**只就"不共用字段"这一层并列**；要参与别的计算**须另裁**）。
 */
/** **自然环境 4 类**（**逐字**；`世界标签库.md` §一 L10–L132，见 §1.1 L16／§1.2 L46／§1.3 L75／§1.4 L103）。 */
export declare const WORLD_NATURE_TYPES: readonly string[];
/** **人文环境 4 类**（**逐字**；`世界标签库.md` §二 L133–L261，见 §2.1 L151／§2.2 L187／§2.3 L211／§2.4 L236）。 */
export declare const WORLD_CIV_TYPES: readonly string[];
/**
 * 自然环境 4 类的**机器标识符**(资产 `nature_id`;`世界标签库.md` L20／L50／L79／L107,
 * **顺序与 `WORLD_NATURE_TYPES` 一一对应**＝表内行序)。
 * ⚠️ 与上面的**中文名并存、互不替换**:`name` 是给人看的(`世界预设库.md` L57
 * 「`nature_id` / `name` | 标识符 + 给用户看的名字」);本文件 L13 禁把中文名改成 slug。
 */
export declare const WORLD_NATURE_IDS: readonly string[];
/**
 * 人文环境 4 类的**机器标识符**(资产 `dwell_id`;`世界标签库.md` L155／L191／L215／L240,
 * **顺序与 `WORLD_CIV_TYPES` 一一对应**＝表内行序;字段形态见 `世界预设库.md` L83)。
 */
export declare const WORLD_CIV_IDS: readonly string[];
/** 自然环境那一维的参数 id（**团队构造 · 文档未载**；`spec-world-params.md` §2·附）。 */
export declare const WORLD_PARAM_ID_NATURE = "env_nature";
/** 人文环境那一维的参数 id（**团队构造 · 文档未载**；同上）。 */
export declare const WORLD_PARAM_ID_CIV = "env_civ";
/** 世界两维的参数 id（**参数表新增的那 2 项**；用于把"由档案推演的 29 项"与它们分开）。 */
export declare const WORLD_PARAM_IDS: readonly string[];
/** 它们在参数表里的**新组名**（`spec-world-params.md` §2）。 */
export declare const WORLD_GROUP = "\u4E16\u754C";
/** **组合数**（4 × 4 ＝ 16；`spec-world-params.md` §3 —— **16 是组合数，不是参数数、不是选项数**）。 */
export declare const WORLD_COMBO_COUNT = 16;
/** 所有者原话（照登；`task-88` 裁：**强制、无默认值**）。 */
export declare const WORLD_REQUIRED_BY_OWNER = "\u8FD9\u662F\u5F3A\u5236\u3002\u7528\u6237\u5FC5\u987B\u6311";
/** 「描述」的定位（**不是类型、也不是参数**；不占参数表、不占选项）。 */
export declare const WORLD_DESCRIPTION_NOTE = "\u4E16\u754C\u63CF\u8FF0\uFF1D\u6563\u6587\u8865\u5145\uFF08\u53EF\u9009\uFF1B\u5E76\u5165\u6863\u6848\u6563\u6587\u533A\u5757\uFF0C\u4E0D\u4EA7\u751F\u65B0\u53C2\u6570\uFF09";
/** 两维的键名（校验用）。 */
export type WorldDimension = 'nature' | 'civ';
/** 一次**世界选择**（用户输入；`null` ＝ 还没选 —— **没有默认值**）。 */
export interface WorldSelection {
    readonly nature: string | null;
    readonly civ: string | null;
    /** 可选描述（散文；空串＝没写）。 */
    readonly description: string;
    /**
     * 〔R77〕**与现实同步？**（建档页那一个开关；`team/DECISIONS-xinyun.md` §41 的两种模式）。
     * `true`／缺省 ⇒ 位置与天气来自现实；`false` ⇒ 天气走种子＋马尔可夫链、不报地名。
     * 与 `nature`／`civ` 不同：这一格**没有默认值、也不校验枚举**（就一个布尔）。
     */
    readonly sync?: boolean;
}
/**
 * 〔R77〕**自然／人文两维的废止状态**（`team/DECISIONS-xinyun.md` §41：「世界简化到：存在性剥离」）。
 *
 * 两维的**数据键位不删**（`app/data/parameters.json` 的 `env_nature`／`env_civ` 仍带 `status:'废止'`），
 * 但它们**不再进表达层与提示词**：`core/world/context-brief.ts` 的 `section` 只剩天气／时段，
 * 建档页也不再给这两个下拉。
 */
export declare const WORLD_SHAPE_RETIRED_STATUS: "\u5E9F\u6B62";
/**
 * 〔R77〕建档页只剩一个开关（是／否）时，落盘用的**废止占位两维**。
 *
 * 为什么还要给值：状态文件里的 `world` 块仍要被 `shapeOf(两维)` 解析（潮汐／月相／事件池的内部机械还挂在
 * `core/perception/world-shape.ts` 上）⇒ 缺两维会当场抛、`/turn` 直接失败。这一对值**只是内部占位**：
 * 不进 `section`、不进提示词、不进任何输出（判据见 `_tmp/r77/neg.md` ⑥/⑦：提示词里 grep 这两维的用例＝0）。
 * **未了项**：把这台机械一并拆掉属另一单（登记在 `app/reports/REVIEW-R77-world-strip.md` §未了项）。
 */
export declare const RETIRED_WORLD_SHAPE: {
    readonly nature: "内陆平原";
    readonly civ: "城市";
};
/** 校验结论（**拒绝必须可见**：调用方把 `message` 显出来）。 */
export interface WorldValidation {
    readonly ok: boolean;
    /** 还缺的维（按 nature → civ 顺序）。 */
    readonly missing: readonly WorldDimension[];
    /** 拒绝码（`ok` 时为 `null`）。 */
    readonly code: string | null;
    /** 给人看的一句（`ok` 时为 `null`）。 */
    readonly message: string | null;
}
/** 该 id 是不是世界两维之一（**参数表里"非由档案推演"的那 2 项**）。 */
export declare function isWorldParamId(id: string): boolean;
/** 某一维的候选类型名（**逐字**）。 */
export declare function worldTypesOf(dimension: WorldDimension): readonly string[];
/** 某一维的**机器标识符**表（资产 `nature_id`／`dwell_id`；顺序同 {@link worldTypesOf}）。 */
export declare function worldIdsOf(dimension: WorldDimension): readonly string[];
/**
 * 某维第 `index` 个类别的**机器标识符**（下标越界 ⇒ 抛错,不返回 `undefined`、不兜底）。
 * 与 `worldTypesOf(dimension)[index]` ＝ 同一类别的 `id` 与 `name`（**并存，互不替换**）。
 */
export declare function worldIdOf(dimension: WorldDimension, index: number): string;
/** 一维的中文名（拒绝语里用）。 */
export declare function worldDimensionLabel(dimension: WorldDimension): string;
/**
 * **两维强制必选校验**（`spec-world-params.md` §4：**无默认值**）。
 * - 取值必须**逐字落在该维的 4 类里**；给别的值 ⇒ 也算"没选"（**不自造取值**）。
 * - 缺任一维 ⇒ `ok=false` ＋ **可见拒绝语**（`message`）＋ 拒绝码；`message` 是**明文**（无 Markdown 记号）。
 */
export declare function validateWorld(selection: WorldSelection): WorldValidation;
/** **16 种组合**（4 × 4；顺序＝自然维外层、人文维内层 —— **只是枚举，不是默认值**）。 */
export declare function worldCombos(): readonly string[];
/**
 * ⚠️ **天气 7 × 昼夜 8 ＝ 56 组合不落本件**（`世界系统.md` L500）：按**世界系统的归类**落
 * `core/world/segment.ts` 的 `worldAtmosphereCombos()`（同属「两维枚举」形状）。
 * 本件引它必须 import `core/world/**`，而 `check-invariants-world.mjs` 的 **INV-034／035**
 * 要求「除感知层与托管侧（cli／adapters）外无人 import `core/world`」⇒ 本件不越这条线。
 */
/** 世界两维的**机器可读标记**（机检用；两页都必须带上，缺一即 FAIL）。 */
export declare const WORLD_SECTION_MARKER = "data-dsh-world-section=\"1\"";
export declare const WORLD_REQUIRED_MARKER = "data-dsh-world-required=\"1\"";
/** 初始化**四步**（**照抄 `team/spec-ui.md` §3 C7 的冻结文本**，不改一个字）。 */
export declare const INIT_STEP_LABELS: readonly string[];
/** 四步的锚（机检按**出现顺序**核：写档案 < 编译 < 看雷达图 < 同意）。 */
export declare function initStepMarker(step: 1 | 2 | 3 | 4): string;
