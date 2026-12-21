/**
 * adapters/salience-product.ts —— **产品用的档位表（带关键帧库）**
 *
 * 为什么要有本件：`core/salience-wire.ts:productSalienceReading()` 走的是**零参数**装配——
 * 个性化库与关键帧库都留空（core 不读盘，这是纪律）。关键帧库设计上要「词频法＋过滤」，
 * 词频只能来自**真实语料**，而语料在运行时目录里 ⇒ 由适配层读好、建成请求、交给 core 的建库器。
 *
 * 语料：`app/runtime/chat-log.json` 的对话行 ＋ `app/runtime/turns/*.json` 里他说过/她说过的话。
 * 入选下限：`KEYFRAME_MIN_COUNT = 3`（所有者 2026-11-28 授权按常识定）——
 * 现语料约 2.3 千字，出现 ≥3 次＝反复出现（不是偶然一次），产物 26 个词；语料越长，库自然变大。
 *
 * 个性化库（`personal.assigned`）：从**认知层语言经验表**派生（`docs/cognition-writeback.md` §五／§九）——
 * 唯一真值口是 `adapters/lexicon-store.ts`（`app/runtime/cognition-lexicon.json`，缺省读 seed）。
 * 条目 → 整组等价说法 → `{a|b}` 展开成**字面**（`tierOf` 是全等比较），交给 `loadSalienceTierSources({personal})`。
 * 读失败／表坏 ⇒ **不编**：personal 用空表，原因如实记进 `personalSource`（不吞、不假装有条目）。
 */
import { type SalienceTierSourcesReading } from '../core/salience-wire.js';
import { type PersonalLexicon } from '../core/memory/token-two-tier.js';
/**
 * 关键帧库入选下限：**通用词频**（`app/data/token-dictionary.json` 的 jieba 词频）≥ 200。
 * 所有者 2026-11-28 授权按常识定；同日订正：词频源必须是通用词频表，不是对话语料
 * （拿几千字对话当语料会把库缩成几十个词 = 漏了词频源）。
 */
export declare const KEYFRAME_MIN_FREQ = 200;
/** 语料来源文件（相对进程 cwd；产品＝`product/`）。 */
export declare const KEYFRAME_CHAT_LOG_FILE = "app/runtime/chat-log.json";
export declare const KEYFRAME_TURNS_DIR = "app/runtime/turns";
/** 个性化库装载读数（**只报事实**：成功与否、条目数、派生出几条赋义词、来源文件）。 */
export interface PersonalSourceReading {
    readonly ok: boolean;
    /** 读失败的原因（成功 ⇒ `null`）。失败时 personal 用空表，**不编**。 */
    readonly reason: string | null;
    /** 认知层表里的条目数（失败 ⇒ 0）。 */
    readonly entries: number;
    /** 派生的赋义词形条数（＝`personal.assigned.length`）。 */
    readonly assigned: number;
    /** 合并词元条数（本件不写合并 ⇒ 恒 0）。 */
    readonly merged: number;
}
/** 产品档位表读数 ＋ 个性化库来源读数（`SalienceTierSourcesReading` 的兼容扩展）。 */
export interface ProductSalienceReading extends SalienceTierSourcesReading {
    readonly personalSource: PersonalSourceReading;
}
/**
 * 从认知层表派生个性化库（`personal.assigned`）。
 * 失败（表文件坏／seed 不在）⇒ 空表 ＋ 原因；**不抛进对话路径、不编条目**。
 */
export declare function loadProductPersonal(): {
    readonly personal: PersonalLexicon;
    readonly reading: PersonalSourceReading;
};
/**
 * 产品档位表（进程内只建一份）：基础库＋词性定档＋**关键帧库**（语料词频 ≥ {@link KEYFRAME_MIN_FREQ}）
 * ＋**个性化库**（从认知层表派生，见文件头）。
 * 语料为空（全新安装、还没聊过）⇒ 关键帧库空、`keyframe` 档只来自词性，与改前一致。
 */
/**
 * 产品档位表（**随用随取**）：每次调用先看字典文件指纹，变了才重建。
 * 口径（所有者 2026-11-28）：共享数据文件是唯一真值，不许「读一次就认死」。
 */
export declare function productSalienceWithKeyframes(): ProductSalienceReading;
/** 读语料：聊天记录里的每句话 ＋ 轮档里他说过/她说过的话（缺文件就少一段，不造句子）。 */
export declare function readKeyframeCorpus(chatLogFile?: string, turnsDir?: string): readonly string[];
/** 清缓存（自验／换语料重算用；产品路径不调）。 */
export declare function clearProductSalienceCache(): void;
