/**
 * adapters/ui-api-boot.ts —— **启动界面**（补演／复苏／跳过）的**唯一落点**（T7）
 *
 * ## 本件只做界面，不做判定
 * 「满 5 天 ⇒ 入睡」「补演分两段」「复苏是否冲击」是 `core/hibernate.ts`（T6）与 `core/lifecycle.ts`（T2）的判定；
 * 本件只吃它们给的**事实**（`BootFacts`：还在不在冬眠、补演走到哪一段、冬眠多久、她留下的告别），
 * 翻成**一个界面状态机**＋一页 HTML＋三条 `GET` 路由。
 *
 * ## 状态机（4 态；「跳过」是**边**，不是态）
 * ```
 *   idle ──有补演欠账──▶ catchup ──补齐──▶ revive ──▶ chat
 *     └────没有补演/复苏────▶ chat            （hibernating=false 时不经 revive）
 *   catchup ──跳过──▶ chat   ／  revive ──跳过──▶ chat
 * ```
 * - `idle`：**核心还没说"事实就绪"**（`factsReady` 不是 `true`）⇒ 只说「检查中」，不猜、不显示时长（fail-closed）。
 * - `catchup`：补演进行中（他／睡着两段）⇒ **进度**＋**入睡那句**。
 * - `revive`：补演补齐且**仍在冬眠标记下**⇒ **入睡那句＋复苏那句**（时长由核心给）。
 * - `chat`：进聊天。跳过后也是 `chat`，但**欠账照旧带出**（`skipBoot().debt`）；进 `chat` ⇒ **启动块整块退场**
 *   （`<section id="boot">` 带 `hidden`）＋聊天区去 `hidden`——服务端 `bootSectionHtml` 与页内 `paint()` **两处**都做。
 *
 * ## 成品 vs 模板
 * 世界句**只有填好的**才当成品（`filled:true`）；`filled:false`（核心没给时长）**不冒充成品**：
 * 渲染成 `data-dsh-boot-template="1"` 的模板块，旁边写明「占位未填、本件不编示例数」（服务端与页内同口径）。
 *
 * ## 数值纪律（本件**一个数都不造**）
 * - 5 天／3 天／10 分钟等阈值**不在本件**：住在 `app/data/lifecycle-params.json`（T6 建）。
 * - 冬眠时长由核心给；**没给就如实 `filled:false`**（不补 0、不改句）。
 * - 进度＝`done/total`；**段数未知 ⇒ `progress:null`**（页面写「进度未定」）。
 *
 * ## 写入口纪律
 * 三条路由**全是 `GET`**：`/boot`（页）／`/boot/state`（读数）／`/boot/skip`（跳过）。服务端写入口仍**恰 5 条**
 * （`WRITE_ACTIONS` 未动）；**跳过不写盘**——欠账不归本件清，只把「还没走的段」原样交回（T8：别拿它去清欠账）。
 * ⚠️ **未决**：跳过会改本进程内存态却是 `GET`；本件只做到「不是服务端写入口」，语义上仍是一次状态变更（见报告未决项）。
 *
 * ## 要在分派表里注册什么（T8 做，本件不碰 `core/main.ts`）
 * 1. `buildBootRoutes({ facts, onSkip, nextPollMs? })` → 挂进 `buildAllRoutes`（上述三条 `GET`）。
 * 2. `facts` 从 `core/lifecycle.ts` ＋ `core/hibernate.ts` 取（本件不读盘、不读参数文件），**必须含 `factsReady:true`**。
 * 3. 信号：本件**不消费也不产出信号**（启动界面是一页，不是信号）。
 */
import type { ServiceRoute } from './local-service.js';
/** 页面路由（原样发回 HTML；`raw:true`）。 */
export declare const BOOT_PATH = "/boot";
/** 读数路由（只读；页面轮转它推进度）。 */
export declare const BOOT_STATE_PATH = "/boot/state";
/** 跳过（**`GET`**：不是服务端写入口；**不写盘**）。 */
export declare const BOOT_SKIP_PATH = "/boot/skip";
/** 页面标记（机检用：启动块上有它）。 */
export declare const BOOT_MARKER = "data-dsh-boot-screen=\"1\"";
/** 四条态的名字（**逐字**；机检核这四串都在）。 */
export declare const BOOT_PHASES: readonly ["idle", "catchup", "revive", "chat"];
export type BootPhase = (typeof BOOT_PHASES)[number];
/** **入睡那句**（固定文本，口径所载；界面照抄，不一字改）。 */
export declare const WORLD_LINE_HIBERNATE = "\u4E16\u754C\u68C0\u6D4B\u5230\u7528\u6237\u5DF2\u8FDE\u7EED 5 \u5929\u672A\u8FDE\u63A5\uFF0C\u8FDE\u63A5\u5224\u5B9A\u4E3A\u4E2D\u65AD\u3002\u7CFB\u7EDF\u5373\u5C06\u6267\u884C\u5F3A\u5236\u51AC\u7720\u3002\u5165\u7761\u4E4B\u524D\uFF0C\u4F60\u53EF\u4EE5\u9009\u62E9\u7559\u4E0B\u51E0\u53E5\u8BDD\u4F5C\u4E3A\u544A\u522B\u3002";
/** **复苏那句**（固定文本，口径所载）；`{年}`／`{天}` 由核心给的时长替换，没给则原样留占位（本件不编时长）。 */
export declare const WORLD_LINE_REVIVE = "\u4E16\u754C\u68C0\u6D4B\u5230\u7528\u6237\u8FDE\u63A5\u5DF2\u6062\u590D\u3002\u672C\u6B21\u51AC\u7720\u65F6\u957F\uFF1A{\u5E74} \u5E74 {\u5929} \u5929\u3002\u7CFB\u7EDF\u786E\u8BA4\u6267\u884C\u590D\u82CF\u7A0B\u5E8F\u3002\u4F60\u53EF\u4EE5\u7741\u5F00\u773C\u4E86\u3002";
/** 一句世界提示的渲染结果。 */
export interface BootWorldLine {
    /** `hibernate`＝入睡那句；`revive`＝复苏那句。 */
    readonly id: 'hibernate' | 'revive';
    /** 实际显示文本（复苏那句替换过时长；**没给时长 ⇒ 仍是占位原文**）。 */
    readonly text: string;
    /** 占位是否都已替换（入睡那句恒 `true`）。 */
    readonly filled: boolean;
}
/** 补演的一段（他／睡着）。**段数与标签由核心给**，本件不造。 */
export interface BootStep {
    readonly id: string;
    readonly label: string;
    readonly done: boolean;
}
/** **核心注入的事实**（本件不产生、不读盘、不补默认值；每个字段缺省都有明白含义）。 */
export interface BootFacts {
    /** **事实就绪**：核心读完盘／回溯完了才置 `true`；不是 `true` ⇒ 页面停在 `idle`（fail-closed，不冒充已进聊天）。 */
    readonly factsReady?: boolean;
    /** 断面 `hibernating` 标记（T6 落）。`false`／缺 ⇒ 不显示复苏段（**不等于"没睡过"**，只表示当前没有冬眠标记）。 */
    readonly hibernating?: boolean;
    /** 冬眠时长（复苏那句要）。**缺 ⇒ 复苏那句 `filled:false`**（本件不换算、不补 0）。 */
    readonly hibernatedFor?: {
        readonly years: number;
        readonly days: number;
    };
    /** 补演分段（他／睡着）。**缺 ⇒ 补演未定**（`progress:null`），页面不编段。 */
    readonly catchUp?: {
        readonly steps: readonly BootStep[];
        readonly gapDays?: number;
    };
    /** 她入睡时留下的告别（核心给；缺 ⇒ 页面不显示告别区）。 */
    readonly farewell?: string;
    /** 复苏是否冲击（**由当时数值自然判定**，结论由核心给；本件只显示）。 */
    readonly revivalShock?: string;
    /** 已跳过的痕迹（核心记；**非空 ⇒ 直接进聊天**，重启后不重复显示启动界面）。 */
    readonly skippedAt?: string | null;
}
/** 界面态（页面／读数只认这些字段）。 */
export interface BootState {
    readonly phase: BootPhase;
    readonly steps: readonly BootStep[];
    readonly doneCount: number;
    /** 段数（核心给的）。`0`＝核心没给分段。 */
    readonly totalCount: number;
    /** `done/total`（0..1）；**`null` ＝ 进度未定**（没有分段，不写 0%）。 */
    readonly progress: number | null;
    /** 超出补演上限的天数（核心给；缺 ⇒ `null`）。 */
    readonly gapDays: number | null;
    readonly worldLines: readonly BootWorldLine[];
    readonly farewell: string | null;
    readonly revivalShock: string | null;
    /** 是否给「跳过」按钮（`chat`／`idle` 态不给）。`note`＝这一态怎么来的（诊断用，页面也显示）。 */
    readonly skipOffered: boolean;
    readonly note: string;
}
/** 跳过的结果：**新态 ＋ 原样交回的欠账**（本件不清欠账）。 */
export interface BootSkipResult {
    readonly state: BootState;
    /** 还没走的段（id）；**跳过之后照旧在这里**。`catchUpComplete:false` ＝"跳过时还欠着"。 */
    readonly debt: {
        readonly steps: readonly string[];
        readonly gapDays: number | null;
        readonly catchUpComplete: boolean;
    };
}
/** 复苏那句按时长替换；没给时长 ⇒ 原样留占位（`filled:false`）。 */
export declare function reviveLineText(duration?: {
    readonly years: number;
    readonly days: number;
}): BootWorldLine;
/** 入睡那句（恒 `filled:true`：无占位）。 */
export declare const hibernateLine: () => BootWorldLine;
/**
 * **事实 → 界面态**（纯函数；不读盘、不读钟、不造数）。
 * 优先级：`skippedAt` 有值 ⇒ `chat`；`factsReady` 不是 `true` ⇒ `idle`；否则看补演补齐没有，再看有没有冬眠标记。
 */
export declare function bootStateOf(facts: BootFacts): BootState;
/**
 * **跳过**：任何态 ⇒ `chat`；**欠账原样带回**（`debt`）。
 * **本函数不写盘、不改核心状态**：调用方若拿 `debt` 去清欠账，那是调用方的错（本件只交不判）。
 */
export declare function skipBoot(facts: BootFacts): BootSkipResult;
/** 事实的**坏输入当场抛**（不静默当空：缺依据要看得见）。 */
export declare function assertBootFacts(facts: BootFacts): void;
/** 静态块的可选项：`idSuffix` 在同一页放多个快照时**消歧 id**（运行期页不传）。 */
export interface BootSectionOptions {
    readonly idSuffix?: string;
}
/** 一段态的**初始静态块**（无脚本也看得见：两句话、进度、分段、跳过按钮）；`chat` 态启动块带 `hidden`。 */
export declare const bootSectionHtml: (state: BootState, options?: BootSectionOptions) => string;
/**
 * **启动页**（`GET /boot`，`raw:true`）：页内**不写任何时长／阈值**——进度按 `done/total`，
 * 句子由 `BootState` 给；轮转间隔按读数里的 `nextPollMs`（本件不给毫秒常数，口径里没有这个数）。
 */
export declare function bootPageHtml(state: BootState): string;
/** 本地服务路由形状（**只引类型**；真值在 `local-service.ts`，本件不重复定义）。 */
export type { ServiceRoute } from './local-service.js';
/** 路由配置：**事实由调用方给**（本件不读盘、不读参数文件）。 */
export interface BootRouteConfig {
    /** 当前事实（每次请求取一次；T8 从 `core/lifecycle.ts`／`core/hibernate.ts` 取）。 */
    readonly facts: () => BootFacts;
    /** 跳过之后的一次性通知。**接成落盘写就是新写入口**（红线）⇒ 只能走既有保存路径或只活在内存。 */
    readonly onSkip?: (result: BootSkipResult) => void;
    /** 页面轮转的下一拍（毫秒）；**缺 ⇒ 读数里 `nextPollMs:null`**（页面不排下一拍，本件不造毫秒数）。 */
    readonly nextPollMs?: () => number | null;
}
/** **三条 `GET`**：`/boot`（页）｜`/boot/state`（读数）｜`/boot/skip`（跳过）；跳过只在**本进程内存**生效，不落盘、不碰欠账。 */
export declare function buildBootRoutes(config: BootRouteConfig): readonly ServiceRoute[];
