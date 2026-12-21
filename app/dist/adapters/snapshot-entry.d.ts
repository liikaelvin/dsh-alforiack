import { type Snapshot, type SnapshotWrite } from '../core/snapshot.js';
import { type EntryPipelineDeps, type EntryPipelineInput, type EntryPipelineRun } from './entry-pipeline.js';
import { type SnapshotPreset } from './preset-feed.js';
import type { PipelineResult } from '../core/pipeline.js';
import type { FeelState } from '../core/act-feel.js';
import type { Timestamp } from '../types/time.js';
import { type WorldShape } from '../core/perception/world-shape.js';
import type { SectionWorld } from '../core/perception/section-world.js';
import { type TurnAtomRecord } from './turn-assembly.js';
import { type CompressModel, type CompressPromptEnv, type DueReason, type Slip } from '../core/memory/compress.js';
import { type AtomRecord, type DiaryConsolidationRun, type RecallStrengthenRun } from './memory-store.js';
/**
 * `e3`：**世界形状从断面递进 s12**——s12 要的 `worldShape`（两维＋种子＋权重）**不再要求调用方传**：
 * 断面 `world` 块的两维经 `shapeOf` 得形状（描述／天气权重／事件池都在其中，本件不另算），种子原样取。
 * **缺一维／缺种子／两维非法 ⇒ 抛错并点名**（不拿默认形状顶；非法标签由 `shapeOf` 点名）。
 */
export declare function worldShapeOfSnapshot(s: Snapshot): {
    readonly shape: WorldShape;
    readonly seed: string;
};
/**
 * `s12`／`s4`：**断面世界块 → `worldBlock`**（`core/pipeline.ts:PipelineSnapshot.worldBlock` ← `perception/section-world.ts:SectionWorld`）。
 * 四格 `section`／`seed`／`weather`／`daypart` **逐字取断面 `world` 块同名格**（不重算文本、不发明值）；`anchor`
 * （世界锚点＝**她的创生日**，epoch 秒）**只认断面 `world.anchor`**：
 * - 该格在而非法（非 ≥0 整数）⇒ **真抛点名**（不拿 `now` 顶、不猜日期）；
 * - 该格不在、断面连 `character.archive.birthday`（创生日）也没有 ⇒ **真抛点名**（口径 2「无创生日就报错」，不拿 now 顶）；
 * - 该格不在、但有 `birthday`（日期串）⇒ **不传**，把缺项逐条交回（日期→epoch 的时区／时刻口径仓内未载，属 `RULES.md` §3
 *   技术判定 ⇒ 不换算、不猜；段 4 只产 k₀ 段，`世界预设库.md` L132「k₀ 常数 0」）。
 * 注：`core/snapshot.ts` 的写回是**合并写**（`writeSnapshot` → `mergeSnapshot(file, ordered(snapshot))`，只覆盖 `ordered` 给出的键）
 * ⇒ 外部写进断面的 `world.anchor` 会在轮末**存活**（本单实测：副本断面写 anchor 后跑 `runSnapshotTurn`，盘上 `world` 仍 10 键含
 * `anchor`，见 `_tmp/p/verify3.mjs` F）。缺的不是写回通路，是**值本身**（谁写／日期串怎么换算＝裁定项）。
 */
export declare function worldBlockOfSnapshot(s: Snapshot): {
    readonly block: SectionWorld;
    readonly gaps: readonly string[];
};
/**
 * `s7`：**感情静息值只由入口给**——口径 2：`affection.resting ← character.affectionBase`（断面现成，`aff_*` 六维）。
 * 段 7 侧（`core/numeric/affection-state.ts`）已改成**按六维值直取**（六维初值＝入参、区间＝`param-ranges` 按维、
 * θ／C／r／β／k＝已批表）——**不再认任何「类」**（`preset-library.json` 的「八类」整块已删）。故本常量只描述
 * 「段 7 仍未产出」这一事实，不预设原因：缺 `affectionBase`／六维里有非有限数／上游 s5–s6 缺依据 ⇒ 都会落到这里。
 * **不拿 `emotionResting` 顶 `affectionBase`**（口径 2；两份值的维名不同，顶了只会被段 7 点名缺项）。
 */
export declare const AFFECTION_S7_GAP = "\u611F\u60C5\u9759\u606F\u503C\uFF08\u6BB5 7 \u7684 `affection.resting`\uFF09\uFF1A\u5DF2\u6309\u53E3\u5F84\u63A5\u65AD\u9762 `character.affectionBase`\uFF08\u516D\u7EF4 `aff_*`\uFF0C**\u65AD\u9762\u8BE5\u5B57\u6BB5\u662F\u552F\u4E00\u6765\u6E90**\uFF1B\u5165\u53E3\u4E0D\u518D\u62FF\u9884\u8BBE\u516D\u7EF4\u8986\u76D6\u5DF2\u5B58\u5728\u7684\u57FA\u7EBF\uFF0C\u4E5F\u4E0D\u62FF `emotionResting` \u9876\uFF09\uFF1B\u6BB5 7 \u4ECD\u672A\u4EA7\u51FA \u21D2 \u9010\u6761\u770B `s7` \u8BFB\u6570\u7684\u7F3A\u53E3\uFF08\u7F3A `character.affectionBase` \u7684\u54EA\u4E00\u7EF4\uFF0F\u516D\u7EF4\u91CC\u6709\u975E\u6709\u9650\u6570\uFF0F\u6216\u4E0A\u6E38 s5 \u8BC4\u4EF7\u3001s6 \u60C5\u7EEA\u672A\u4EA7\u51FA\uFF09";
/**
 * 断面 → `runPipeline` 入参：`appraisal`（六维＋`appr_importance`）＋ **`feed` 本单补的递参**
 * （`emotion`：断面 `character.emotion` 的当前值 ＋ 静息/区间/衰减率/β/k；`affection.resting`：断面 `character.affectionBase` 六维）。
 * `w3` **默认走断面**：`classId`＋`preset-gen/v2` 的 26 值＋3 待定（`preset-feed.ts`），**不再按类查 S4 表**；
 * 断面缺 `classId`（老数据）⇒ **抛错并提示重新初始化**，不默认某类。**`X1` 单：按类查 `s4-defaults.json` 的旧路已删**
 * （`--class` 显式给 `emotionClass` ⇒ **抛错点名**，不再静默换一套静息值）；静息值只有 `restingOf` 一条来路。
 * 显式直通的 `emotion`／`affection` 不被覆盖。
 * `presetRaw`＝入口**在任何写之前**读到的断面预设（`readSnapshotPreset`）；缺 classId 时这里拿不到它 ⇒ 抛。
 */
export declare function snapshotBlocks(s: Snapshot, emotionClass?: string, presetRaw?: SnapshotPreset & Partial<Pick<SnapshotPresetFromDisk, 'pendingFile' | 'pendingMismatch'>>): SnapshotBlocks;
/** 写回：`readings` 的有产值 → **内存断面**（没有的不写、不补 0）；映射不上的记 `gaps`。
 *  ⚠️ `B2`：派生块（`character.expression`／世界 `weather`／`daypart`／`section`／`gaps` 等）在这里仍进**内存断面**
 *  ——它们供本轮消费方（回合总装取 `where.weather`、`turnContextOf` 指纹）与打印；**落盘面**由 `writePayloadOf` 摘掉。 */
export declare function readingsToSnapshot(before: Snapshot, result: PipelineResult, at: Timestamp): Snapshot;
/**
 * 〔H258〕**漂移结果的持久化**：把本轮 `driftOf` 的产出写进断面 `character.restingDrift`（`core/snapshot.ts:ordered`
 * 单独搬这一行 ⇒ 真的落盘），并把漂移侧的缺口／夹住登记并进本轮 `gaps`（供读数与回合总装看见）。
 *
 * 记录里逐字写明 `basis:'init+current-drift'`：下一轮读到它只作**留痕**（知道上一轮染到哪），
 * **不拿它当下一轮的底**——再算时的底永远是初值（`entry-pipeline.ts:withRestingDrift` 的入参口径）。
 * `run.restingDrift === undefined`（没做漂移）⇒ 断面原样返回（不造空块，与改前逐字相同）。
 */
export declare function withRestingDriftRecord(after: Snapshot, run: EntryPipelineRun): Snapshot;
/**
 * **写盘面**：入参是内存断面（含视图补回的派生块），返回**只留输入与状态**的同一份。
 * 逐条删 `DERIVED_SNAPSHOT_BLOCKS`；`gaps` 也删（`writeSnapshot` 的 `ordered` 恒带该键，`undefined` 由 JSON 序列化丢弃，
 * 故盘上不出现 `gaps` 键）。**不写盘、不合并、不补值** —— 写仍只走 `core/snapshot.ts:writeSnapshot`。
 */
export declare function writePayloadOf(s: Snapshot): Snapshot;
/**
 * **盘上剪派生**（`R2`）：`writeSnapshot` 是**合并写**（`core/snapshot.ts:mergeSnapshot` 只覆盖 patch 里给出的键，
 * `undefined` 直接跳过）⇒ 只把派生键从**待写面**摘掉（`writePayloadOf`）**删不掉盘上早先落下的旧键**：
 * 旧派生块会原样存活，下一轮再被读到／再被改写（`turn≥1` 的断面上一轮落过就永远落着）。
 * 本函数按**同一份清单**（`DERIVED_SNAPSHOT_BLOCKS`）把盘上现存的这些路径删掉，并把因此变空的父块一并删掉
 * （只删 `character.*`／`world.*` 这两层里的空块；顶层键不删）。原子写（`.tmp` → `rename`）＋写后回读逐字校验，
 * 与 `core/snapshot.ts:writeAtomic` 同口径（本件不新增写入口，只是把**同一份断面**的派生键清干净）。
 * 返回被剪掉的路径（写入证据；没剪就返回空数组，不写盘）。
 */
export declare function pruneDerivedOnDisk(file: string): readonly string[];
/**
 * **读侧消费口**：原始断面对象 →（视图现算补回）→ 内存断面。派生块在文件里不存在（瘦身）时由
 * `core/derive/snapshot-view.ts:applySnapshotView` 按 `classId`＋世界四项＋`at`＋状态算回；文件里若仍带着老派生块
 * （老断面／别的写入口留下的），视图值**覆盖**它们（同一份清单、同一套算式）。`gaps` 取视图的（派生，不入盘）。
 */
export declare function withSnapshotView(s: Snapshot, raw: Record<string, unknown>): Snapshot;
/**
 * `f2`：断面预设身份 **＋ 盘上那份待裁名的留痕**（`pendingFile`／`pendingMismatch`）。
 * 待裁名（`pending`）**永远取数据件现算**（`presetOf(classId).pending` ← `app/data/preset-axis.json`）；
 * 盘上 `preset.pending` 是数据件的**抄录**（`core/derive/slim.ts:INPUT_STATE_PATHS` 原话「数据件抄录」）⇒
 * 抄录陈旧只留痕、不报错，与 `adapters/init-state.ts`／`init-status.ts` 同一口径。
 */
export interface SnapshotPresetFromDisk extends SnapshotPreset {
    /** 盘上那份抄录（原样，不修、不补、不并）。 */
    readonly pendingFile: readonly string[];
    /** 盘上抄录 ≠ 数据件现算时为两侧原值；相等（或老断面路径）为 `null`。 */
    readonly pendingMismatch: {
        readonly file: readonly string[];
        readonly expected: readonly string[];
    } | null;
}
/**
 * `w3`／`B2`：断面预设**身份＋值**。老断面（盘上有 `preset.values`）→ 既有口径 `readSnapshotPreset`（校验 26／3）；
 * 瘦身后（盘上只有 `preset.version`／`preset.pending`）→ 值由 `deriveSnapshotView(inputsOfSnapshot(raw)).preset.values`
 * **现算**，身份（`classId`／`version`）仍读盘、**待裁名改由数据件现算**（`pendingJudged`）。缺 `classId` ⇒ 同一句报错（带 `preset-classId-missing` 码）。
 */
export declare function presetOfSnapshot(file: string): SnapshotPresetFromDisk;
/** 入口侧依赖：`snapshotFile` 缺省＝§一 的单一文件（只给自跑／测试换路径）。
 *  `turnFiles`（`f2`）：回合总装的两个落点覆盖（缺省＝真实运行目录；只给自跑换路径）。 */
export interface SnapshotTurnDeps extends EntryPipelineDeps {
    readonly snapshotFile?: string;
    readonly turnFiles?: {
        readonly memoryFile?: string;
        readonly turnsDir?: string;
    };
    /** `w1`：**写侧总装**的可注入面（路径／压缩模型／读侧交回的名次结果／时刻／宿主给的 deadline）。缺省＝真实运行目录。 */
    readonly writeSide?: WriteSideDeps;
    /**
     * 〔R77〕**这一轮的世界行**（`core/perception/world-line.ts:worldLineOf` 的 `text`）。
     *
     * 为什么要有这个口：断面里存的 `world.section` 是**初始化那一刻**算出来的（改前还带「自然＝…｜人文＝…」），
     * 而 R77 起世界行必须**每轮按现实重算**（位置／天气／时段：同步＝现实天气＋城市；不同步＝马尔可夫链＋不报地名）。
     * 给了 ⇒ 覆盖断面的 `world.section` 再进 s4／s12／提示词第七段；不给（缺省）⇒ 与改前逐字相同。
     * 返回 `null` ⇒ 这一轮不改写（调用方拿不到线时），不拿假值顶。
     */
    readonly worldLine?: () => string | null;
}
/** `snapshotBlocks` 的回交：段输入 ＋ 递参缺项 ＋（断面路才有）读到的预设身份 `{classId, version, pending}`。 */
export interface SnapshotBlocks {
    readonly blocks: Partial<EntryPipelineInput>;
    readonly gaps: readonly string[];
    readonly preset?: {
        readonly classId: string;
        readonly version: string;
        readonly pending: readonly string[];
    };
}
/** 一次「读→跑→写回」的全部证据（改了哪、写回什么）＋ `feedGaps`（递参缺项，逐条明示）＋ `preset`（这轮的值从断面哪段来）
 *  ＋ `twoValuesOnDisk`（`H2`：两份值的维数读数；`B2` 起不变块不落盘，读数为**视图现算**、落盘面只有当前值；旧开关路没有这几件）。 */
export interface SnapshotTurnRun extends EntryPipelineRun {
    readonly before: Snapshot;
    readonly after: Snapshot;
    readonly write: SnapshotWrite;
    readonly feedGaps: readonly string[];
    readonly preset?: SnapshotBlocks['preset'];
    readonly twoValuesOnDisk?: readonly string[];
    readonly turnAtom?: TurnAtomRecord;
    readonly writeSide?: WriteSideRun;
    /** `R2`：本轮写后从盘上**剪掉**的派生路径（`DERIVED_SNAPSHOT_BLOCKS` 命中项；空数组＝盘上本来就干净）。 */
    readonly derivedPruned?: readonly string[];
}
/**
 * **〔R02〕感受层（`core/act-feel.ts`）的状态来源＝断面现成的两片**：
 * - `levels` ← `character.emotion`（情绪维 `emo_*`；回合开始时读到的是**上一轮末写回**的水平值）；
 * - `affection` ← `character.affection`（感情维 `aff_*`，同上）。
 *
 * 本件**只搬值、不改值**：缺哪维就缺着交出去，由 `core/act-feel.ts:missingStateOf` 点名、
 * 该段不发生（`s5.feelNotRun`），**不按 0 顶、不默认中性**（`core/pipeline.ts:1129-1132`）。
 * 为什么单独开口：`runSnapshotTurn` 与 `_tmp/r02` 的读数件必须走**同一份**组装（不各写一遍）。
 */
export declare function feelStateOfSnapshot(s: Snapshot): FeelState;
/** 入口唯一实跑点：回合开始读断面 → 断面打底（含本单递参）、调用方显式段覆盖 → `runPipeline` → 写回断面。 */
export declare function runSnapshotTurn(deps: SnapshotTurnDeps, input: EntryPipelineInput): Promise<SnapshotTurnRun>;
/**
 * **缺省说明**（〔R23〕起**不再是真实端点**）：本机懒代理的**历史字面量**，只留作读代码时的对照。
 * 真实端点在运行时由 `adapters/model/dsh-config.ts` 取（env `DSH_LLM_BASE_URL` → DSH profile 的
 * `local-dsh.baseURL` → **抛 `dsh-model-config-missing`**）；本常量**任何调用点都不再使用**，也不许拿来兜底。
 */
export declare const LOCAL_MEMORY_MODEL_ENDPOINT = "http://127.0.0.1:8089/v1/chat/completions";
/** 写侧总装的可注入面（缺省＝真实运行目录；模型／名次结果／时刻只在自跑与读侧接线时给）。 */
export interface WriteSideDeps {
    readonly memoryFile?: string;
    readonly turnsDir?: string;
    readonly refreshConfigFile?: string;
    /** 压缩用的模型口（`core/memory/compress.ts` 的 `CompressModel`）；缺省＝懒代理本地模型（须 `deadline`）。 */
    readonly compressModel?: CompressModel;
    /** **U2**：压缩这一处的统一调用层接线（`llm`＋模型名＋毫秒源＋记录写口＋截止）；不给 ⇒ 默认由
     *  `localCompressModel` 拿到的本地端口按 `promptEnvOf` 造（模型名只从 `DSH_LOCAL_MODEL_GGUF` 来，不自造）。 */
    readonly prompts?: CompressPromptEnv;
    /** 宿主给的**绝对**截止时刻（epoch 秒）；缺 ⇒ 产品路**不压**（不发明预算），小抄留池。 */
    readonly deadline?: number;
    /** 读侧（检索）本轮取进材料的名次结果 id：轮末据此加固并写回（同轮同条只记一次）。 */
    readonly recallTaken?: readonly string[];
    /** 本轮时刻（缺省＝断面 `at`；两者都缺 ⇒ 抛，不猜时刻）。 */
    readonly now?: number;
}
/** 一次写侧总装的读数（哪一步做了什么、删了几条小抄、写回了哪几格）。 */
export interface WriteSideRun {
    readonly memoryPath: string;
    readonly atomIds: readonly string[];
    readonly atomsTotal: number;
    readonly compress: {
        readonly due: boolean;
        readonly reason: DueReason;
        readonly silentFor: number;
        readonly ok: boolean;
        readonly entryIds: readonly string[];
        readonly deletedAtomIds: readonly string[];
        readonly gaps: readonly string[];
    } | null;
    readonly consolidation: DiaryConsolidationRun | null;
    readonly recall: RecallStrengthenRun | null;
    readonly gaps: readonly string[];
}
/** 小抄（`atoms[]` 的一条）→ B4 的 `Slip`：**逐格搬运**，缺格给 `null`（不补值、不猜）。 */
export declare function slipOfAtom(atom: AtomRecord): Slip;
/** 写侧总装（轮末一次）：② 压缩到期即压并删小抄 ③ 跨日巩固 ④ 读后加固写回。**失败真抛**（写不下就报错）。 */
export declare function applyWriteSide(after: Snapshot, atom: TurnAtomRecord, deps?: WriteSideDeps): Promise<WriteSideRun>;
