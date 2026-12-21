import { type ExpectationLookup, type ExpectationRow } from '../core/idle/expectation-tool.js';
import { type SelfActBehaviorConfig } from '../core/idle/behaviors.js';
import { type IntentSnapshot, type SelfActConfig, type SelfActLegsReading } from '../core/self-act.js';
import type { ProactiveAxes } from '../core/proactive-rate.js';
import type { RateMemory } from '../core/proactive-rate.js';
import type { IdleReviewBlock } from '../core/idle/materials.js';
import { type DiaryRun, type DiarySource } from '../core/memory/diary-write.js';
import { type LastTurnReading } from '../core/turn-context.js';
import { type TurnWriteReceipt } from '../core/trace-store.js';
/** 产品落点（与 `adapters/turn-assembly.ts:RUNTIME_TURNS_DIR`／`core/memory/diary-write.ts:RUNTIME_DIARY_DIR` 同值；本件只作常量，不当缺省）。 */
export declare const IDLE_TURNS_DIR = "app/runtime/turns";
export declare const IDLE_DIARY_DIR = "app/runtime/diary";
export declare const IDLE_MEMORY_FILE = "app/runtime/memory.json";
export declare const IDLE_COGNITION_FILE = "app/runtime/cognition.json";
export declare const IDLE_EXPECTATION_FILE = "app/runtime/expectations.json";
/** 账本读入回执：`present=false` ⇔ 缺件（不许编：回执走 `missingLedgerLookup`）。 */
export interface IdleLedgerRead {
    readonly present: boolean;
    readonly rows: readonly ExpectationRow[];
    readonly path: string;
}
/** 读期待账本（`readExpectationStore` 是既有读口：坏形状抛，不静默丢）。 */
export declare function readIdleLedger(file?: string): IdleLedgerRead;
/** 「查期待」的一次实跑（缺件 ⇒ `还没有在等什么`；有账本 ⇒ 按到期升序）。 */
export declare function lookupIdleExpectations(input: {
    readonly nowMs: number;
    readonly file?: string;
    readonly includeMissed?: boolean;
}): ExpectationLookup & {
    readonly ledgerPresent: boolean;
    readonly path: string;
};
/** 回顾一块材料的读入面（全部路径可注入；缺文件 ⇒ 该块写「没读到」，不编内容）。 */
export interface IdleReviewSources {
    readonly cognitionFile?: string;
    readonly memoryFile?: string;
    readonly diaryDir?: string;
    /** 心云取最近几条（缺省 5；呈现用，不是产品参数）。 */
    readonly memoryRecent?: number;
    /** 日记取多少字（缺省 400；呈现用）。 */
    readonly diaryChars?: number;
}
/** 回顾材料：认知层／心云／日记（spec §三「已存在：查认知层／查心云／查日记／查说法」中的前三样，说法本批未接）。 */
export declare function readIdleReviewBlocks(sources?: IdleReviewSources): readonly IdleReviewBlock[];
/** 材料里那段「查期待」工具声明（与 `core/idle/materials.ts` 用的是同一份字面）。 */
export declare function idleExpectationToolLine(): string;
/** 写一条空闲消息要什么（断面只取四样：情绪水平、派生量、世界天气／时段、当时时刻）。 */
export interface IdleSnapshotSlice {
    readonly emotion: Readonly<Record<string, number>>;
    readonly derived: Readonly<Record<string, number>>;
    readonly weather: string | null;
    readonly daypart: string | null;
}
/** 从断面切片造一份**空闲回合**的轮档对象（形状＝既有 `TurnContext.toJSON()`，另加一格 `origin`）。 */
export declare function idleTurnRecordOf(input: {
    readonly message: string;
    readonly atEpochSeconds: number;
    readonly slice: IdleSnapshotSlice;
}): Record<string, unknown>;
/** 一条写盘回执（`turn` 从落点文件名读，不自算）。 */
export interface IdleMessageWritten {
    readonly message: string;
    readonly turn: number;
    readonly path: string;
    readonly origin: string;
    readonly receipt: TurnWriteReceipt;
}
/**
 * **真写盘**：她的每一句话写成一份轮档 `<turnsDir>/<turn>.json`（`origin:'idle'`）。
 * 走既有写口 `writeTurnFile`（schema 校验／轮号算法／拒绝覆写历史都在那边），本件不自己 `writeFileSync`。
 */
export declare function writeIdleMessages(input: {
    readonly messages: readonly string[];
    readonly turnsDir: string;
    readonly atEpochSeconds: number;
    readonly slice: IdleSnapshotSlice;
}): readonly IdleMessageWritten[];
/** 用**既有读口**把刚写的轮档读回来（证明「可与真实对话同一读取器读出」）。 */
export declare function readIdleTurns(turnsDir: string): {
    readonly count: number;
    readonly files: readonly {
        readonly turn: number;
        readonly path: string;
    }[];
    readonly last: LastTurnReading;
};
/** 回顾到的东西都没有时，喂给日记写口的那一条来源（**描述事实**，不是编的记忆）。 */
export declare const IDLE_DIARY_SOURCE_WHEN_EMPTY = "\uFF08\u8FD9\u6B21\u7A7A\u95F2\u5FAA\u73AF\u91CC\u6CA1\u6709\u60F3\u8D77\u5177\u4F53\u7684\u4E8B\uFF0C\u53EA\u662F\u5199\u4E86\u65E5\u8BB0\uFF09";
/** 一次空闲日记的产物：日记写口回执 ＋ 落点 ＋ 〔B-24〕动作留痕（`写了日记。`）的回执。 */
export interface IdleDiaryWritten {
    readonly run: DiaryRun;
    readonly diaryDir: string;
    readonly memoryFile: string;
    /** 〔B-24〕动作留痕回执；`null`＝这一篇没写成（没发生过的日记不留痕）。 */
    readonly actionTrace: {
        readonly id: string;
        readonly text: string;
        readonly landed: 'added' | 'exists';
    } | null;
}
/**
 * **日记走既有写口**：`core/memory/diary-write.ts:writeDiary`（形状判据／`<day>.md`／记忆库一条 `kind='diary'`／
 * 巩固全在那边）。她这次写的正文作为**模型口**喂进去——既不另开一条写链，也不绕过「3–5 句／第一人称」判据。
 *
 * 〔B-24／`DECISIONS #66` ②〕**写日记 ⇒ 同时落一条动作留痕 `写了日记。`**：那条留痕由**日记写口自己**落
 * （`core/memory/diary-write.ts` 的 `memoryDocumentAfter` 一次写两行：日记条目 ＋ 动作记录；只记「她写了日记」，
 * **不带日记正文**）——所以这里**不重复写**，只做一次「它在不在盘上」的回读（`appendAbsenceAction` 按 id 幂等：
 * 已在 ⇒ `landed:'exists'`，一格不改）。
 */
export declare function writeIdleDiary(input: {
    readonly dayKey: string;
    readonly text: string;
    readonly fresh: readonly DiarySource[];
    readonly memoryFile: string;
    readonly diaryDir: string;
    readonly dayEndSeconds: number;
}): Promise<IdleDiaryWritten>;
/** 日记库条数（`entries[]` 长度；缺文件 ⇒ 0）；判据「日记库多 1 条」读它。 */
export declare function diaryLibraryCount(memoryFile: string): number;
/**
 * **已废止**〔B-33〕：空闲触发秒数（旧 ∶「空闲 1800 秒起一次循环」）。
 * `team/DECISIONS-xinyun.md` #70③ 逐字「空闲阈值　**不要固定间隔**（改由状态腿决定）」
 * ⇒ 自主行动的时机改由 `core/self-act.ts:selfActLegsOf`（两条腿）判，**装配不再读本常量**。
 * 常量留着只为留档（读数件要能对上旧账）；`idleTriggerSecondsOf` 同理，产品链上已无调用者。
 */
export interface IdleTriggerSeconds {
    readonly value: number;
    readonly source: string;
    readonly gap: string | null;
}
export declare const IDLE_TRIGGER_SECONDS: IdleTriggerSeconds;
/** 行为条件的数据件（`app/data/self-act-config.json`；日记「下午或晚上」「每天最多一篇」的数值）。 */
export declare const SELF_ACT_CONFIG_FILE = "app/data/self-act-config.json";
/** 读行为条件（缺文件／坏形状 ⇒ 由 `parseSelfActBehaviorConfig` 抛，带字段路径；不补默认值）。 */
export declare function readSelfActBehaviorConfig(file?: string): SelfActBehaviorConfig;
/**
 * **今天已经写过几篇日记**（当地日键）。
 *
 * 判据＝日记库当天那份文件在不在（`core/memory/diary-write.ts:diaryPath`：一天一个 `<dayKey>.md`）。
 * 在 ⇒ 1 篇；不在 ⇒ 0 篇。**数不出来就抛**（不按 0 顶——按 0 顶会让「每天最多一篇」静默失效）。
 */
export declare function diariesTodayOf(input: {
    readonly at: number;
    readonly config: SelfActBehaviorConfig;
    readonly diaryDir: string;
}): number;
/**
 * 记忆库 → 时间腿的输入（`RateMemory`：`id` ＋ 初始激活值 ＋ 上次提及时刻）。
 *
 * 只有**两格都是有限数**的条目才进时间腿（缺一格的演化占位是「料」，不是「淡化了的记忆」；
 * 这与 `adapters/proactive-refresh.ts:readRateMemory` 同一口径，本件不另立）。
 */
export declare function rateMemoryOf(memoryFile: string): readonly RateMemory[];
/**
 * **时机**端口：给「此刻」，回两条腿的读数（`core/self-act.ts:selfActLegsOf`）。
 * 断面／记忆／配置**每次都现取**（判定是纯函数，取数在装配侧）。
 */
export declare function selfActGateOf(sources: {
    readonly snapshot: () => IntentSnapshot;
    readonly memory: () => readonly RateMemory[];
    readonly config: SelfActConfig;
    /** 〔B-39〕四根人格轴（现取；缺 ⇒ 抛，不按 0.5 顶）。 */
    readonly axes: () => ProactiveAxes;
}): (at: number) => SelfActLegsReading;
/** 〔B-24〕本件对痕迹面板的贡献：**只有一句动作留痕**（`写了日记。`），**没有一个字**来自日记正文。 */
export declare const IDLE_TRACE_NOTE = "\u65E5\u8BB0\u6B63\u6587\u4E0D\u4EA7\u75D5\u8FF9\u6761\u76EE\uFF08#63\uFF09\uFF1B\u5199\u6210\u4E4B\u540E\u53EA\u843D\u4E00\u6761\u52A8\u4F5C\u7559\u75D5\u300C\u5199\u4E86\u65E5\u8BB0\u3002\u300D\uFF08#66 \u2461\uFF0Ccore/absence/action.ts\uFF09";
/** 工具 id 二次导出（读数件里核「查期待」用的是同一个 id）。 */
export declare const IDLE_EXPECTATION_TOOL_ID = "expectation";
