import type { EvolutionParams } from './evolution.js';
import type { RecallHit } from './recall.js';
import type { SynonymTable } from './token-index.js';
/** §9.13／M-13「全文 ≤1200 字」。 */ export declare const INJECTION_MAX_CHARS = 1200;
/** §9.10／M-10「按名次取名次 ≤5」。 */ export declare const RANK_LIMIT = 5;
/** 零命中固定句（不编内容）／冲突信条附注行（§7「另有相反的一面（暂定）」）。 */ export declare const ZERO_HIT_LINE = "\uFF08\u6CA1\u6709\u60F3\u8D77\u76F8\u5173\u7684\u4E8B\uFF09", CONFLICT_NOTE = "\uFF08\u53E6\u6709\u76F8\u53CD\u7684\u4E00\u9762\uFF0C\u6682\u5B9A\uFF09";
/** 三个段头（渲染形态，团队构造）。 */ export declare const SEGMENT_TITLES: {
    readonly recent: "【最近】";
    readonly hits: "【命中】";
    readonly creeds: "【信条】";
};
/** 信条上限的唯一事实源（§6「上限 9」）。 */ export declare const CREED_CAP_FILE = "app/data/evolution-params.json";
/** E3 的一条名次结果：`rank` 从 1 起（并列同名次、跳跃式）；`fuzz`＝该条当前模糊度（0–1）。 */ export interface RankedMemory {
    readonly id: string;
    readonly rank: number;
    readonly text: string;
    readonly fuzz: number;
}
/** 一条信条（顺序＝入参顺序；本轮不重排）。 */ export interface CreedText {
    readonly id: string;
    readonly text: string;
}
/** 矛盾状态里本件只读三格。 */ export interface CreedConflictRef {
    readonly resolved: boolean;
    readonly active: {
        readonly id: string;
    };
    readonly standby: {
        readonly id: string;
    };
}
/** 一条未压缩小抄（结构对齐 `compress.ts` 的 `Slip`，本件只读三格）。 */ export interface RecentSlip {
    readonly id: string | null;
    readonly when: number | null;
    readonly what: string | null;
}
/** 一条背景记忆（原触发词路径命中者）：`fuzz` **恒 0**（裁定 `decayRate: 0` ＝永不模糊）⇒ 渲染不过 `garble`。 */
export interface BackgroundItem {
    readonly id: string;
    readonly text: string;
}
/** 一次注入的输入；`slips`＝**还没压缩成回忆的小抄池**；`background`＝触发词命中的世界背景记忆（并入【命中】同段）。 */
export interface BuildMemoryMaterialInput {
    readonly ranked?: readonly RankedMemory[];
    readonly creeds?: readonly CreedText[];
    readonly conflicts?: readonly CreedConflictRef[];
    readonly slips?: readonly RecentSlip[];
    readonly now: number;
    readonly maxChars?: number;
    readonly creedCapFile?: string;
    /** 世界背景记忆（并入【命中】同段，**不另起一段**）；缺／空 ⇒ 段内无背景行。 */
    readonly background?: readonly BackgroundItem[];
    /** 库空／库不可用时的**如实标注**（顶替 `ZERO_HIT_LINE` 作命中段正文；有命中项时不出现）。 */
    readonly emptyNote?: string;
    /**
     * **〔H90·rw〕潜意识层的涌现材料**（`core/subconscious/emergent-material.ts` 的 `text`；对话侧材料）。
     * - **不并入 `hits`**：它不是检索命中、没有 id／名次（不占 `RANK_LIMIT`）、不过 `garble`；
     * - **不计入 `chars`／不参与 `maxChars` 截断**（`§9.13` 的 1200 字口径一字未改）⇒ 拿掉它，材料正文逐字相同；
     * - 缺 ⇒ `MemoryMaterial.emergent === null`（＝本轮没有这段材料，**不是**「本轮无涌现」）。
     */
    readonly emergent?: string;
    /**
     * **〔H94·cw2〕认知层当「解释模板」的那段材料**（`core/cognition/material.ts:buildCognitionMaterial` 的 `text`）：
     * 当前引用的**条目原文**（已经读穿记忆取字，认知侧不留副本）。
     * - **不并入 `hits`**：不是检索命中、没有 id／名次（不占 `RANK_LIMIT`）、不过 `garble`；
     * - **不计入 `chars`／不参与 `maxChars` 截断**（1200 字口径一字未改）⇒ 拿掉它，材料正文逐字相同；
     * - 给了就必须是**非空串**（空串＝静默，与「不给就不出现」相反 ⇒ 拒收）；
     *   缺 ⇒ `MemoryMaterial.cognition === null`（＝本轮没有这段材料，**不写「（无认知）」占位**）。
     */
    readonly cognition?: string;
}
/** 三段材料（段文本分开给；`text`＝三段拼接体）。`recentIds` 是小抄 id，`hitIds`／`ranks` 按名次对齐。 */ export interface MemoryMaterial {
    readonly recent: string;
    readonly hits: string;
    readonly creeds: string;
    readonly text: string;
    readonly recentIds: readonly string[];
    readonly hitIds: readonly string[];
    readonly ranks: readonly number[];
    readonly creedIds: readonly string[];
    readonly suppressedIds: readonly string[];
    readonly droppedIds: readonly string[];
    readonly zeroHit: boolean;
    readonly chars: number;
    readonly maxChars: number;
    readonly now: number;
    /** 背景记忆 id（已并入【命中】同段；无则空）。 */
    readonly backgroundIds: readonly string[];
    /** 库空／库不可用的如实标注（null＝没用上；此时命中段走 `ZERO_HIT_LINE`）。 */
    readonly emptyNote: string | null;
    /**
     * **〔H90·rw〕涌现材料**（原样搬运，见 `BuildMemoryMaterialInput.emergent`）：`null`＝本轮没有这段材料。
     * 不进 `text`／`chars`／`droppedIds`／`zeroHit`（口径逐条见入参注释）。
     */
    readonly emergent: string | null;
    /**
     * **〔H94·cw2〕认知材料**（原样搬运，见 `BuildMemoryMaterialInput.cognition`）：`null`＝本轮没有这段材料。
     * 不进 `text`／`chars`／`droppedIds`／`zeroHit`（口径逐条见入参注释）。
     */
    readonly cognition: string | null;
}
/**
 * 构建三段注入材料（纯函数）。
 * 拒收（**必须能真报错**）：`maxChars` 非正整数、`now` 非有限非负数、名次非「从 1 起的整数」、模糊度不在 [0,1]、
 * 条目缺 id／缺文本、三段裁空仍超上限 ⇒ 一律点名抛错。
 */
export declare function buildMemoryMaterial(input: BuildMemoryMaterialInput): MemoryMaterial;
/** 记忆库里一条**长期记忆**（结构对齐 `memory.json` 的 `entries[]`；本件只读列出的格，缺即如实列名）。
 *  `useCount` 是 `memory-library/v1` 的既有格（`core/init/memory-seed.ts` 的种子恒写 `0`）：
 *  H54 起用作 `recallCount`（「想起过几次」）的来路之一——见 `seedCellsOf`。 */
export interface LibraryEntryView {
    readonly id: string;
    readonly text: string;
    readonly weight?: number;
    readonly at?: number;
    readonly lastAt?: number;
    readonly arousal?: number;
    readonly activation?: number;
    readonly recallCount?: number;
    readonly useCount?: number;
    readonly feeling?: readonly string[];
    readonly tier?: 'long' | 'creed';
    readonly archived?: boolean;
    readonly tokens?: readonly string[];
    readonly kind?: string;
}
/** 一次读侧装配的输入（**纯函数**：不写盘／不调模型／不碰 `app/runtime/*`）。 */
export interface MaterialAssemblyInput {
    /** 用户这一轮说的话（检索的唯一依据）。 */
    readonly sentence: string;
    /** 当前 unix 秒（M-05 模糊度／时间路的「现在」）。 */
    readonly now: number;
    /** 记忆库长期记忆（`memory.json` 的 `entries[]`）——含那条 `kind:'world-background'`。 */
    readonly entries: readonly LibraryEntryView[];
    /** 未压缩小抄（`memory.json` 的 `atoms[]`）＝短期块。 */
    readonly slips?: readonly RecentSlip[];
    /** 信条（顺序沿用上游；信条段全给，M-13）。 */
    readonly creeds?: readonly CreedText[];
    readonly conflicts?: readonly CreedConflictRef[];
    /** 背景记忆触发词表（原路径＝`app/data/background-triggers.json` 的 `triggers`）；缺 ⇒ 背景不进，如实列原因。 */
    readonly backgroundTriggers?: readonly string[];
    /** 查询心情（六路里的「心情一致」；缺 ⇒ 该路缺席，不顶 0）。 */
    readonly mood?: readonly string[];
    readonly maxChars?: number;
    readonly creedCapFile?: string;
    /** M-05 参数（缺 ⇒ 只读 `app/data/evolution-params.json`）。 */
    readonly params?: EvolutionParams;
    /** 词根表（缺 ⇒ 只读 `app/data/synonyms.json`）。 */
    readonly synonymTable?: SynonymTable;
    /**
     * **她此刻的唤醒度**（`s3` 的 `emo_arousal`，0–1）——**只**给初始种子条目
     * （`id` 以 `core/init/memory-seed.ts:SEED_ID_PREFIX` 起头者）用，才用得上：`初始化清单.md` §5.2 裁定
     * 「初始记忆**不带**情绪指纹；**第一次被想起时才算**，且用**她此刻**的情绪」。
     * 给了 ⇒ 种子条目缺的三格按那一刻现算（见 `seedCellsOf`）；
     * **缺 ⇒ 与改前逐字相同**（种子仍判「缺 weight」、仍点名、整库仍不可用）。
     * ⚠️ **对非种子条目一律无效**：普通条目缺 `weight` 仍然拒收（守卫一行未放宽）。
     */
    readonly currentArousal?: number;
    /**
     * **〔H90·rw〕潜意识层的涌现材料**（`core/subconscious/emergent-material.ts` 的 `text`）：
     * 原样交给 `buildMemoryMaterial`（不入检索池、不占名次、不做模糊度、不计入 1200 字口径）。
     * 缺 ⇒ 材料 `emergent === null`（本轮没有这段材料）。
     */
    readonly emergent?: string;
    /**
     * **〔H94·cw2〕认知层当「解释模板」的那段材料**（`core/cognition/material.ts` 的 `text`）：
     * 原样交给 `buildMemoryMaterial`（不入检索池、不占名次、不做模糊度、不计入 1200 字口径）。
     * 缺 ⇒ 材料 `cognition === null`（本轮没有这段材料，**不写占位**）。
     */
    readonly cognition?: string;
}
/** 背景记忆的去向（命中才进材料；两个方向都留名）。 */
export interface BackgroundDisposition {
    readonly id: string;
    readonly text: string;
    readonly included: boolean;
    readonly reason: string | null;
}
/** 读侧装配结果：`material` 交给评价与说话**同一个对象**；`hits` 是名次结果（W1 的 `onRecall` 用）。 */
export interface MaterialAssembly {
    readonly material: MemoryMaterial;
    readonly hits: readonly RecallHit[];
    readonly libraryCount: number;
    readonly poolSize: number;
    /** 没进检索池的条目（逐条点名原因；**不补默认值、不按 0 顶**）。 */
    readonly unscored: readonly {
        readonly id: string;
        readonly reason: string;
    }[];
    readonly background: BackgroundDisposition | null;
}
/**
 * **读侧总装**：`searchRelated` → 名次结果（≤5）→ 三段材料（**一份**）。
 * 拒收（真抛）：句子为空（检索无输入，不拿空串检索）、`now` 非有限非负数、触发词表给了但为空（原路径行为：空表无从判定）。
 * 库空／库内条目都缺检索依据 ⇒ `emptyNote` 如实标注，**不编内容**。
 */
export declare function assembleMemoryMaterial(input: MaterialAssemblyInput): MaterialAssembly;
