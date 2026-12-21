/**
 * core/pipeline-readside.ts —— **读侧材料总装**（每轮一次）：记忆库＋小抄＋信条＋涌现／认知 → 一份 `MemoryMaterial`。
 *
 * 〔H268〕默认不装配（`deps.assembleMemoryMaterial === true` 才组）；库坏 ⇒ 抛，缺 ⇒ `null`（不编内容）。
 */
import type { MemoryMaterial, RecentSlip } from './memory/inject.js';
import type { EmergentMaterial } from './subconscious/emergent-material.js';
import type { PipelineCognitionDeps, PipelineDeps } from './pipeline-types-input.js';
/** 读侧材料的两条**产品路径**（`RUNTIME_MEMORY_FILE` 的唯一事实源是 `core/persist/paths.ts`，与
 *  `adapters/turn-assembly.ts` 转发的是同一个值；只给自跑换路径才覆盖）。 */
export declare const READ_SIDE_MEMORY_FILE = "app/runtime/memory.json";
export declare const BACKGROUND_TRIGGERS_FILE = "app/data/background-triggers.json";
/** 读一个 JSON 文件：缺 ⇒ `undefined`（不是错误）；坏 ⇒ 点名抛（不静默当空库）。 */
export declare const jsonFileIfExists: (file: string) => unknown;
/** 记忆库里的一张小抄 → `RecentSlip`（三格缺一给 `null`，由 `inject.ts` 点名抛，不代拟）。 */
export declare const slipOfAtom: (atom: Record<string, unknown>) => RecentSlip;
/**
 * **读侧总装（每轮一次）**：记忆库 → 一份 `MemoryMaterial`（三段：最近／命中／信条）。
 * 库文件不在／句子为空 ⇒ `null`（**不编内容**、不拿空串检索）；库坏 ⇒ 抛。式子在 `core/memory/inject.ts`，本件不重写。
 * 第 4 参 `currentArousal`＝本轮 `s3` 现算出的 `emo_arousal`（**她此刻的唤醒**）：只喂给初始种子条目
 * 「第一次被想起时才算」的情绪指纹（`初始化清单.md` §5.2；见 `memory/inject.ts:seedCellsOf`）。
 * 缺 ⇒ 与改前逐字相同（种子照旧判「缺 weight」、照旧点名）。
 * 〔H90·rw〕第 5 参 `emergent`＝潜意识层的涌现材料（**对话侧**，见 `subconscious/emergent-material.ts`）：
 * 原样进 `MemoryMaterial.emergent`（**不并入检索命中、不计入 1200 字口径**、不改 `zeroHit`）。
 * 〔H94·cw2〕第 6 参 `cognition`＝认知层注入（`PipelineCognitionDeps`）：用它＋**本轮这份 `entries`** 现搭一个只读视图
 * （只有 `get`／`ids`，不新增第二个记忆读口），产出一段**材料**进 `MemoryMaterial.cognition`（同样不计入 1200 字口径）。
 * 注入漏了写状态／槽位非法／原文空串 ⇒ `core/cognition/material.ts` 抛并点名（本件不兜底）；不给 ⇒ `null`。
 */
export declare function readSideMaterialOf(sentence: string, now: number, files: PipelineDeps['readSide'], currentArousal?: number, emergent?: EmergentMaterial | null, cognition?: PipelineCognitionDeps): MemoryMaterial | null;
