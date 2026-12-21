/**
 * `core/support-consumers.ts` —— 〔H49·U1〕支持库的「**产出 → 消费者**」登记表 ＋ 纯判据
 *
 * ## 为什么有这个文件（U1 缺口原文）
 * `team/spec-support-graph.md` §5 U1：「`main` 里**没有**「产出→消费者」登记表（`checkAssembly` 只判
 * requires/provides 有没有人接，**不记落盘件的读者**）」＋ §6 第 1 条：「执行层拿它施工会各写一份」。
 * 所有者口径（`team/spec-main-boundary.md` §2／§3）：支持库＝main 的动作目录，「每个模块的产出落哪、谁消费」
 * 是 main **必须知道**的事；**加插件＝加支持库条目，不动执行层**。
 *
 * ⇒ 本文件就是那条「支持库条目」：**数据（登记表）＋ 判据（不读盘、不读钟、无副作用）**都在这里，
 * 装配层（`core/main.ts`）只加 import ＋ 一处调用。**不 import 任何模块／适配器实现**
 * （只 `import type` 一个联合类型，编译期要它把「加一格 kind 却漏登记」变成 `tsc` 红）。
 *
 * 唯一的 `throw` 是 {@link assertConsumers}：缺口表 → **一条** `Error` 一次带全（抛点只此一处，
 * 与 `main.ts:assertAssembly` 同手法；判据函数本身一个都不抛）。
 *
 * ## 登记什么、不登记什么（一格一判据，不设第二判据）
 * - **登记**：**落盘件**（`MainIoKind` 那一半，`core/main.ts:557` 的十格）——一个落点一条；
 * - **不登记**：`cache:<owner>`／`emit:<signal>` 的片区与信号边。那些边**仍只由** `checkAssembly` 判
 *   （`main.ts` 第 1／2 格＋`terminal` 读数）。理由：`terminal` 今天已有 4 条既存读数
 *   （`turn-segment-bodies.ts:324/330/331`、`modules/turn-chain.ts:387`），若本表再判一遍，等于**两处各判一半**
 *   并让既有装配当场拒启——那是把仓库变红来「补」一条登记，不是修问题。
 *
 * ## 判据（R1–R4；判据函数返回缺口表，抛点只有 `assertConsumers` 一处）
 * | 编号 | 判什么 | 红的样子 |
 * |---|---|---|
 * | R1 | 产出没有任何消费者 ⇒ 缺口（**装饰即报错**） | 点名产出 id ＋ 落点 ＋「谁都没接」 |
 * | R2 | 读者要读的产出不在登记表里（**悬空读**） | 点名读者 ＋ 它要的产出 id ＋ 读者锚点 |
 * | R3 | `kind` 覆盖闭合（**编译期**，见下方 `ARTIFACT_KIND_CLOSURE`）＋ 写点锚点（由 `app/scripts/h49-consumers.mjs` 逐条回读） | `tsc` 报 `缺登记` 并点名那个 kind／锚点不是写点 |
 * | R4 | `perRound: true` 的产出在**本条信号**里没有任何落盘收据 ⇒ 缺口（仅具名豁免） | 点名产出 id ＋「本条信号 seq=N 没写、也不在具名豁免里」 |
 *
 * 硬边界：**没有开关**（不读环境变量、不读配置、不接受 `strict: false`）；**不吞异常**（缺口拼成一条 `Error`
 * 一次带全，与 `main.ts:assertAssembly` 同手法）；**不新增写入口**（本文件只描述落点，不写盘）。
 */
import type { MainIoKind } from './main.js';
/** 读者的类别：`code`＝仓内代码读它；`report`＝脚本／报表读它（**必须具名到路径**，不许写「人看」）。 */
export type ArtifactReaderKind = 'code' | 'report';
/**
 * 一个读者（**仓内**能指到 `文件:行` 的读者）。
 * `reads`＝它读的产出 id（可以读多份）；指向未登记的产出 ⇒ R2 悬空读。
 */
export interface ArtifactReader {
    readonly id: string;
    readonly kind: ArtifactReaderKind;
    /** 读者所在位置：`<仓内路径>:<行>`（R3 的锚点核对逐条回读它）。 */
    readonly anchor: string;
    readonly reads: readonly string[];
}
/**
 * 一个**落盘产出**（一个落点一条；粒度是「落点」不是「kind」——`step`／`diary`／`memory` 各有多个落点）。
 */
export interface ProducedArtifact {
    readonly id: string;
    readonly kind: MainIoKind;
    /** 落点（模板可带 `<day>`／`<turn>`；同一文件两种 schema 时两条各自登记，见未决）。 */
    readonly landing: string;
    /** **真写点**锚点（`<仓内路径>:<行>`；该行必须含 `writeText('<kind>'` 一类真写调用，由自检脚本回读核）。 */
    readonly writeAnchors: readonly string[];
    /** 写它的模块／装配口名字（字符串，不 import；为空 ⇒ 「不知道谁写」，R1 会连带点名）。 */
    readonly producers: readonly string[];
    /** 读者 id（必须能在 `ARTIFACT_READERS` 里找到；找不到 ⇒ 缺口）。**空数组＝装饰产出**。 */
    readonly consumers: readonly string[];
    /** `true`＝每条**被处理**的信号都该产生该 `kind` 的一条落盘收据（R4 按这个判）。 */
    readonly perRound: boolean;
    /** 唯一合法的「本轮缺席」情形＋判据原文；`null`＝不许缺（缺了就红）。 */
    readonly mayBeAbsent: {
        readonly when: string;
        readonly judge: string;
    } | null;
}
/**
 * **读者表**（产出 id 的反向索引；ID 唯一，`anchor` 必须真能指到读的那一句）。
 *
 * 口径：`kind: 'report'` 只给**真的会去读这份落点**的脚本／报表用（`app/scripts/soak.mjs:294` 这种），
 * 不许写「人看」——那会把「没有读者」粉饰成「有读者」。
 */
export declare const ARTIFACT_READERS: readonly ArtifactReader[];
/**
 * **产出表**：一个落盘点一条。
 * 顺序＝自检读数的打印顺序（`state` → `step` → `diary` → `turn` → `memory` → 日志 → `snapshot` → 游标）。
 */
export declare const PRODUCED_ARTIFACTS: readonly [{
    readonly id: "settlement-state";
    readonly kind: "state";
    readonly landing: "app/runtime/settlement/state.json（`<root>/state.json`，root＝注入的账本根）";
    readonly writeAnchors: readonly ["app/src/core/modules/due-settlement.ts:723"];
    readonly producers: readonly ["createMain.io.writeState", "due-settlement.settle"];
    readonly consumers: readonly ["due-settlement-read-state"];
    readonly perRound: false;
    readonly mayBeAbsent: null;
}, {
    readonly id: "settlement-steps";
    readonly kind: "step";
    readonly landing: "app/runtime/settlement/steps.jsonl（`<root>/steps.jsonl`，追加语义）";
    readonly writeAnchors: readonly ["app/src/core/modules/due-settlement.ts:751"];
    readonly producers: readonly ["createMain.io.appendStep", "due-settlement.appendStep"];
    readonly consumers: readonly ["soak-read-settlement-steps"];
    readonly perRound: false;
    readonly mayBeAbsent: null;
}, {
    readonly id: "settlement-diary-ledger";
    readonly kind: "diary";
    readonly landing: "app/runtime/settlement/diary/<day>.json（`<root>/diary/<day>.json`）";
    readonly writeAnchors: readonly ["app/src/core/modules/due-settlement.ts:773"];
    readonly producers: readonly ["createMain.io.writeDiaryLedger", "due-settlement.diaryLedger"];
    readonly consumers: readonly ["soak-read-settlement-diary"];
    readonly perRound: false;
    readonly mayBeAbsent: null;
}, {
    readonly id: "diary-text";
    readonly kind: "diary";
    readonly landing: "app/runtime/diary/<day>.md（`<diaryDir>/<day>.md`）";
    readonly writeAnchors: readonly ["app/src/core/modules/due-settlement.ts:822"];
    readonly producers: readonly ["createMain.io.writeDiaryText", "due-settlement.diaryText"];
    readonly consumers: readonly ["h49-selfcheck-read-diary-text"];
    readonly perRound: false;
    readonly mayBeAbsent: null;
}, {
    readonly id: "turns";
    readonly kind: "turn";
    readonly landing: "app/runtime/turns/<turn>.json（`<turnsDir>/<turn>.json`）";
    readonly writeAnchors: readonly ["app/src/core/main-io-build.ts:151"];
    readonly producers: readonly ["createMain.io.writeTurn", "adapters/trace-store.installTurnLanding"];
    readonly consumers: readonly ["memory-store-max-turn", "slip-rebuild-from-turns", "debug-records-turn-files"];
    readonly perRound: false;
    readonly mayBeAbsent: null;
}, {
    readonly id: "memory-library";
    readonly kind: "memory";
    readonly landing: "app/runtime/memory.json（产品记忆库）";
    readonly writeAnchors: readonly ["app/src/core/modules/due-settlement.ts:835"];
    readonly producers: readonly ["due-settlement.memoryWrite"];
    readonly consumers: readonly ["read-rate-memory", "due-settlement-read-memory"];
    readonly perRound: false;
    readonly mayBeAbsent: null;
}, {
    readonly id: "subconscious-state";
    readonly kind: "memory";
    readonly landing: "app/runtime/subconscious/state.json（潜意识层状态文件）";
    readonly writeAnchors: readonly ["app/src/adapters/ui-api-wired-signal-bridge.ts:102"];
    readonly producers: readonly ["subconscious/state-file.writeMemoryState（经 MainIo.writeText）"];
    readonly consumers: readonly ["due-settlement-read-subconscious"];
    readonly perRound: false;
    readonly mayBeAbsent: null;
}, {
    readonly id: "subconscious-wire-log";
    readonly kind: "wire-log";
    readonly landing: "app/runtime/subconscious/wire.log（一行一笔，追加语义）";
    readonly writeAnchors: readonly ["app/src/adapters/ui-api-wired-signal-bridge.ts:103"];
    readonly producers: readonly ["subconscious/turn-write.appendWireLog（经 MainIo.writeText）"];
    readonly consumers: readonly ["h49-selfcheck-read-wire-log"];
    readonly perRound: false;
    readonly mayBeAbsent: null;
}, {
    readonly id: "subconscious-shadow-log";
    readonly kind: "shadow-log";
    readonly landing: "app/runtime/subconscious/wire.log（与 `subconscious-wire-log` 同一文件，schema 不同）";
    readonly writeAnchors: readonly ["app/src/adapters/ui-api-wired-signal-bridge.ts:104"];
    readonly producers: readonly ["subconscious/shadow-read.appendShadowLog（经 MainIo.writeText）"];
    readonly consumers: readonly ["h49-selfcheck-read-shadow-log"];
    readonly perRound: false;
    readonly mayBeAbsent: null;
}, {
    readonly id: "snapshot";
    readonly kind: "snapshot";
    readonly landing: "app/runtime/snapshot.json（断面）";
    readonly writeAnchors: readonly ["app/src/adapters/ui-api-turn-handler.ts:313", "app/src/adapters/ui-api-wired-bridge-modules.ts:58"];
    readonly producers: readonly ["adapters/ui-api-wired.snapshotWrite", "adapters/ui-api.writeSnapshot（/turn 那一轮）"];
    readonly consumers: readonly ["heartbeat-read-snapshot", "snapshot-read-entry"];
    readonly perRound: false;
    readonly mayBeAbsent: null;
}, {
    readonly id: "signals-cursor";
    readonly kind: "cursor";
    readonly landing: "app/runtime/signals/cursor.json（`<cursorFile>`，跨进程锁）";
    readonly writeAnchors: readonly ["app/src/core/main-pump.ts:125"];
    readonly producers: readonly ["createMain.advanceCursor"];
    readonly consumers: readonly ["main-boot-read-cursor"];
    readonly perRound: true;
    readonly mayBeAbsent: {
        readonly when: "盘上游标已越过本条信号（别的进程已前移）；本条不重写游标";
        readonly judge: "core/main.ts:advanceCursor 的 `onDisk.seq > signal.trace.seq` 分支：采纳盘上的游标、不重写";
    };
}, {
    readonly id: "cursor-at-rollback";
    readonly kind: "cursor-rollback";
    readonly landing: "app/runtime/signals/cursor-at-rollback.jsonl（`<游标同目录>/cursor-at-rollback.jsonl`）";
    readonly writeAnchors: readonly ["app/src/core/main-pump.ts:120"];
    readonly producers: readonly ["createMain.advanceCursor（at 倒流时的证据行）"];
    readonly consumers: readonly ["h49-selfcheck-read-rollback-evidence"];
    readonly perRound: false;
    readonly mayBeAbsent: null;
}];
type RegisteredKind = (typeof PRODUCED_ARTIFACTS)[number]['kind'];
type MissingKinds = Exclude<MainIoKind, RegisteredKind>;
/** 闭合读数（值恒 `{}`；漏登记时它的**类型**变成 `{ 缺登记: <那个 kind> }`，于是本行 tsc 红）。 */
export declare const ARTIFACT_KIND_CLOSURE: MissingKinds extends never ? Record<never, true> : {
    readonly 缺登记: MissingKinds;
};
export type ConsumerGapKind = 'no-consumer' | 'dangling-read' | 'unknown-consumer' | 'unjustified-exemption' | 'round-missing';
/** 一条缺口（点名到产出 id／读者 id，别只说「有缺口」）。 */
export interface ConsumerGap {
    readonly kind: ConsumerGapKind;
    /** 被点名的产出 id（`round-missing`／`no-consumer` 一定有；`dangling-read` 是**缺的那个** id）。 */
    readonly artifactId: string;
    /** 被点名的读者 id（`dangling-read`／`unknown-consumer` 有）。 */
    readonly readerId: string | null;
    readonly detail: string;
}
/** 自检读数（`app/scripts/h49-consumers.mjs` 逐条打印它）。 */
export interface ConsumerReport {
    readonly artifacts: readonly {
        readonly id: string;
        readonly kind: MainIoKind;
        readonly landing: string;
        readonly consumers: readonly string[];
        readonly perRound: boolean;
    }[];
    readonly readers: readonly {
        readonly id: string;
        readonly kind: ArtifactReaderKind;
        readonly anchor: string;
        readonly reads: readonly string[];
    }[];
    /** 非空 ⇒ 拒启（`assertConsumers` 抛）／自检脚本 `exit 1`。 */
    readonly gaps: readonly ConsumerGap[];
}
/**
 * **登记表完整性判据**（R1／R2／R3 的读侧半边）。纯函数。
 *
 * - R1：产出 `consumers` 为空 ⇒ `no-consumer`（点名 id／落点／谁写它）；
 * - R2：读者的 `reads` 指向未登记的产出 ⇒ `dangling-read`（点名读者＋锚点＋缺的产出 id）；
 * - R6（附带）：产出 `consumers` 里的 id 不在读者表里，或读者的 `reads` 里没有这条产出 ⇒ `unknown-consumer`。
 */
export declare function checkConsumers(input: {
    readonly artifacts: readonly ProducedArtifact[];
    readonly readers: readonly ArtifactReader[];
}): ConsumerReport;
/**
 * **本轮（一条信号）落盘判据**（R4）。纯函数。
 *
 * 判据：`perRound: true` 的产出，在**本条信号**的落盘收据里必须有一条同 `kind` 的收据；
 * 否则只有两种情况不算缺口：①它的 `mayBeAbsent` 有具名判据，**且**调用方按那条判据给出了具名豁免；
 * ②没有 —— 那就红（点名产出 id 与 seq）。
 *
 * 反过来的**负控制面**：给了豁免却没有 `mayBeAbsent`（`unjustified-exemption`）也红 ⇒ 豁免不是万能挡箭牌。
 */
export declare function checkRoundReceipts(input: {
    readonly seq: number;
    readonly receipts: readonly {
        readonly kind: MainIoKind;
        readonly seq: number | null;
    }[];
    /** 由运行态事实给出的具名豁免（产出 id；只准给 `mayBeAbsent !== null` 的那些）。 */
    readonly exemptions: readonly string[];
    readonly artifacts?: readonly ProducedArtifact[];
}): readonly ConsumerGap[];
/** 缺口表 → **一条** `Error`（一次带全，不只报第一条；与 `main.ts:assertAssembly` 同手法）。 */
export declare function assertConsumers(gaps: readonly ConsumerGap[], where: string): void;
export {};
