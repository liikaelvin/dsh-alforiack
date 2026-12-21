/**
 * adapters/address-frame-wire.ts —— 〔R56／R57〕称呼的**接线点**（建档写、真轮次读）
 *
 * 归属（`team/spec-address-frame.md` §五／§七，逐条）：
 * ```
 * 用户的名字         ⇒ 已有用户侧字段 `archive.user_name`（只存两样之一；不另存）
 * 希望她怎么称呼      ⇒ 已有「你怎么称呼TA」标签（≤3 条，保留；落点＝`blocks.identity` 那一行）
 * 「TA是你的什么人」  ⇒ 档案区块 `relation_anchor`（标签式 ≤3 条；两侧都可空）
 * 「你是TA的什么人」  ⇒ **认知层**（建档时写成一条「他认为我是女仆」；不进档案、不进心云、不进桩）
 * ```
 *
 * 本件只做搬运，**不做判定**（不建库、不做越界检查）：
 * 1. {@link archiveWithFrame}：把「TA是你的什么人」并进 `POST /init/archive` 的 `blocks`（`relation_anchor`）；
 * 2. {@link writeIAmWhoAtArchive}：把「你是TA的什么人」写成认知层条目（落 `app/runtime/cognition.json` 的 `user` 槽位）；
 * 3. {@link addressFrameOf}：真轮次把**四样**取回来（两样已存的东西 ＋ 关系两侧）给表达层渲三行。
 */
import { type AddressFields } from '../core/init/address-fields.js';
import type { ArchiveBlockId } from '../types/archive.js';
/** 档案区块 id：关系锚点（「TA是你的什么人」）。 */
export declare const RELATION_ANCHOR_BLOCK: ArchiveBlockId;
/** 认知层槽位：他的认知 ⇒ `user`（与 `init-render.ts:confirmOf` 的 `about` 同一套槽位名）。 */
export declare const IAM_WHO_SLOT = "user";
/**
 * 把「TA是你的什么人」并进档案 `blocks`（**只加一格**；没填 ⇒ 原样返回，`blocks` 里连空数组都不出现）。
 * 调用方若已在 `blocks.relation_anchor` 给了值 ⇒ **抛**（两处来源并存会让人不知道哪份算数）。
 */
export declare function archiveWithFrame(blocks: Record<string, unknown>, fields: AddressFields): Record<string, unknown>;
/** 建档写认知层的结果（幂等：同一条已在层里 ⇒ `skipped`，文件字节不变）。 */
export interface IAmWhoWriteReading {
    readonly written: boolean;
    readonly id: string | null;
    readonly text: string | null;
    readonly file: string;
    readonly slot: string;
    readonly reason?: string;
}
/**
 * 把「你是TA的什么人」写成认知层条目（`text` ＝「他认为我是女仆」，`mutability:'stance'` ⇒ 一念可改）。
 * 没填 ⇒ `written:false, id:null`（**不写空条目、不写占位**）。
 */
export declare function writeIAmWhoAtArchive(fields: AddressFields, path?: string): IAmWhoWriteReading;
/** 真轮次要的入参（表达层渲三行的入参：两样已存的东西 ＋ 关系两侧）。 */
export interface AddressFrameReading {
    readonly taIsWho: readonly string[];
    readonly iAmWho?: string;
    /** 用户的名字（已有用户侧字段 `archive.user_name`；缺 ⇒ `undefined`，不编）。 */
    readonly userName?: string;
    /** 希望她怎么称呼（已有「你怎么称呼TA」标签；缺 ⇒ `undefined`，不编）。 */
    readonly desiredAddresses?: readonly string[];
    readonly notes: readonly string[];
}
/** 上限（spec §七：「你怎么称呼TA」标签 ≤3 条，保留）。 */
/**
 * 档案里的「她可以怎么叫你」：读 `blocks.identity` 的 **「她怎么称呼你：A、B、C」** 那一行
 * （`team/ui/app.js:archiveBlocksOf` 写它；不另建库、不另存一份）。
 * 缺行／空 ⇒ `undefined`。条数**不设上限**（2026-12-08）。
 * 旧行「你怎么称呼TA：」方向相反（用户→她），只作兼容兜底，读数里点名。
 */
export declare function desiredAddressesOfBlocks(blocks: unknown): {
    readonly addresses?: readonly string[];
    readonly note: string;
};
/** 死档案落点（`draft-store.ts:DEAD_ARCHIVE_NAME` 的默认兄弟位置；确认那一步写，之后只读）。 */
export declare const DEAD_ARCHIVE_PATH: string;
/**
 * 用户的名字（**已有用户侧字段**，三级来源，逐级只读不编）：
 * ① `archive.user_name`；② `blocks.user` 的「名字：」行；③ **死档案** `app/runtime/dead-archive.json` 的 `fields.user_name`
 * （`/init/archive` 的会话档案只装 `{blocks}`，`body.archive` 的死档案落盘在死档案文件里 ⇒ 真轮次从这里取）。
 * 都缺 ⇒ `undefined`（候选里没有标「姓名」的那条，不编）。
 */
export declare function userNameOfArchive(archive: unknown, deadArchivePath?: string): {
    readonly userName?: string;
    readonly note: string;
};
/** 档案区块里的「TA是你的什么人」（数组 ⇒ 逐项；字符串 ⇒ 一条）。**没有 ⇒ 空数组**（不编）。 */
export declare function taIsWhoOfBlocks(blocks: unknown): readonly string[];
/**
 * 真轮次取四样：关系两侧读**档案区块**＋**认知层条目原文**（`text` 形如「他认为我是女仆」）；
 * 另两样读**已有字段**（用户的名字＝`archive.user_name`；希望她怎么称呼＝`blocks.identity` 的「你怎么称呼TA：」行）。
 * 都可缺（缺 ⇒ 表达层照 spec 写单边／「你们还不认识」／不写候选行）。
 */
export declare function addressFrameOf(archive: unknown, path?: string): AddressFrameReading;
