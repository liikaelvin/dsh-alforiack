/**
 * adapters/daypart-tidy-wire.ts —— 〔R58〕**把「时段收尾整理」这条链接上产品路径**
 *
 * ## 病根（改前的事实）
 * `adapters/topic-store-file.ts:closeDaypartAndPersist`（时段收尾 ⇒ 整理 ⇒ 落桩 ⇒ 清未成条池 ⇒ 遗忘 DDL
 * ⇒ 链尾核心维护）在产品侧**0 调用点**：只有脚本（`scripts/h313-e2e-chain.mjs`／`h318-*`）调它。
 * 所有者裁定：「整理是已经定好了的不是吗」⇒ 缺的**不是**实现，是**入口没被调用**。
 *
 * ## 本件做三件事（链内逻辑一行未改）
 * 1. **判定「时段结束」**：`daypartKeyOf(now)`（H274 纯函数）与断面里那一格 `character.lastTidyAt.daypartKey`
 *    不是同一个时段 ⇒ 上一段已经结束 ⇒ 调 `closeDaypartAndPersist`（它里面的 H277 门控照旧自己再判一次：
 *    跨时段 ＋ 空闲 ≥ idleMs ＋ 该段轮数 ≥ minTurns）；
 * 2. **落边界标记**：整理成功 ⇒ 断面 `character.lastTidyAt = {at, atEpochSeconds, daypartKey}`
 *    （`window-boundary.ts:tidyMarkerOf`）⇒ 下一轮窗口样本从这个时刻之后算（未整理段清了、边界生效）；
 * 3. **失败留缺口（不许静默）**：整理链抛错 ⇒ 断面落 `character.lastTidyGap = {at, gap}`，
 *    缺口原文＝`时段收尾失败：<原因>`；**标记不动**（未整理段原样保留，下一时段继续尝试）。
 *
 * ## 幂等（简报 ②-③）
 * 同一时段重复触发 ⇒ **同一时段键第二次直接跳过**（`skipped:'同一时段已整理'`，一次模型调用都不发）。
 * 即便跳过这一层，链内还有身份键（`alreadyTidied`／落桩去重 `dedupe`，H324／H325）——
 * 二者是两道独立的闸，本函数的跳过只是省一次无用的模型调用。
 *
 * ## 不做的事
 * - 不改 `closeDaypartAndPersist`／`tidyDaypartSegments`／`writeTopicStore` 的任何一行；
 * - 不自己判「跨时段／空闲多久／几轮」（那是 H277 的 `shouldTidyAtDaypartEnd`，链里会判）；
 * - 不读时钟（`now` 由调用方给）。
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readSnapshotRaw } from '../core/snapshot.js';
import { daypartKeyOf } from '../core/subconscious/daypart.js';
import { closeDaypartAndPersist, } from './topic-store-file.js';
import { readTidyBoundary, tidyGapOf, tidyMarkerOf } from './window-boundary.js';
import { mergeSnapshot } from '../core/snapshot.js';
/** 读断面里的边界标记（坏形状抛；缺文件／没这一格 ⇒ `null`）。 */
export function boundaryOfSnapshot(snapshotPath) {
    return readTidyBoundary(readSnapshotRaw(snapshotPath));
}
/**
 * **时段边界触发点**：若「上一段已经结束」⇒ 调既有整理链；成功落边界标记，失败落缺口。
 *
 * 跳过判据（唯一一条，其余判据都在链里）：断面 `character.lastTidyAt.daypartKey` **等于**要收尾的时段键
 * ⇒ 这一段已经整理过（幂等），直接回 `skipped`，**不发一次模型调用**。
 */
export async function closeDaypartOnBoundary(input) {
    const nowKey = input.utcOffsetHours === undefined
        ? daypartKeyOf(Math.floor(input.now / 1000)).key
        : daypartKeyOf(Math.floor(input.now / 1000), input.utcOffsetHours).key;
    const boundaryBefore = boundaryOfSnapshot(input.snapshotPath);
    const skip = boundaryBefore !== null && boundaryBefore.daypartKey === input.closingDaypartKey
        ? `同一时段已整理（断面 character.lastTidyAt.daypartKey=${boundaryBefore.daypartKey}）⇒ 跳过，不重复整理`
        : null;
    if (skip !== null) {
        return Object.freeze({ called: false, skipped: skip, nowKey, boundaryBefore, chain: null, tidied: false, markerAt: null, gap: null, patch: null });
    }
    const turnKey = input.utcOffsetHours === undefined
        ? daypartKeyOf(Math.floor(input.lastTurnAt / 1000))
        : daypartKeyOf(Math.floor(input.lastTurnAt / 1000), input.utcOffsetHours);
    const request = {
        ...(input.utcOffsetHours === undefined ? {} : { utcOffsetHours: input.utcOffsetHours }),
        dayKey: turnKey.dayKey,
        daypart: turnKey.daypart,
        now: input.now,
        lastTurnAt: input.lastTurnAt,
        daypartTurns: input.daypartTurns,
        events: input.events,
        ...(input.pendingFragments === undefined ? {} : { pendingFragments: input.pendingFragments }),
        askModel: input.askModel,
        posOf: input.posOf,
        promptBody: input.promptBody,
        pegs: input.pegs,
        ...(input.storeFile === undefined ? {} : { storeFile: input.storeFile }),
        ...(input.skipPack === undefined ? {} : { skipPack: input.skipPack }),
    };
    let chain;
    try {
        chain = await closeDaypartAndPersist(request);
    }
    catch (error) {
        // ② **失败不许静默**：落一条缺口到断面（读数），标记**不动**（未整理段还在，下一时段继续尝试）。
        const reason = error instanceof Error ? error.message : String(error);
        const gap = `时段收尾失败：${reason}`;
        const patch = tidyGapOf({ at: input.now, gap });
        if (input.persist !== false)
            mergeSnapshot(input.snapshotPath, patch, input.write);
        return Object.freeze({ called: true, skipped: null, nowKey, boundaryBefore, chain: null, tidied: false, markerAt: null, gap, patch });
    }
    if (chain.tidied !== true) {
        // 判定门（H277）没过：**不整理、不落盘**，也不算失败——片段仍挂着等下一次（链的既有口径）。
        return Object.freeze({ called: true, skipped: null, nowKey, boundaryBefore, chain, tidied: false, markerAt: null, gap: null, patch: null });
    }
    // ③ 成功 ⇒ 落边界标记（并且把上一次的缺口消掉：`lastTidyGap: null`）。
    const marker = tidyMarkerOf({ at: input.now, daypartKey: input.closingDaypartKey });
    const patch = { ...marker, character: { ...marker['character'], lastTidyGap: null } };
    if (input.persist !== false)
        mergeSnapshot(input.snapshotPath, patch, input.write);
    return Object.freeze({ called: true, skipped: null, nowKey, boundaryBefore, chain, tidied: true, markerAt: input.now, gap: null, patch });
}
/**
 * **从回合档组事件**（`app/runtime/turns/<turn>.json`，`turn-assembly.ts` 每轮写一份、留 50 轮）：
 * 取 `input.atEpochSeconds` 落在该时段（同一 `daypartKey`）里的那些轮次，按时间序拼成一个事件
 * （`eventId` ＝ 时段键；句子＝`input.what`，说话人＝`input.who.speaker`）。
 *
 * 只读；缺文件／坏 JSON 抛（不静默当「这一段没有对话」）。目录里没有落在该时段的回合 ⇒ `null`。
 */
export function eventsFromTurnRecords(turnsDir, daypartKey, options = {}) {
    const read = options.readTurnFile ?? ((path) => JSON.parse(readFileSync(path, 'utf8')));
    const entries = readdirSorted(turnsDir);
    const sentences = [];
    for (const path of entries) {
        const raw = read(path);
        if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
            continue;
        const record = raw;
        const inputBlock = record['input'];
        if (typeof inputBlock !== 'object' || inputBlock === null || Array.isArray(inputBlock))
            continue;
        const fields = inputBlock;
        const text = fields['what'];
        const at = fields['atEpochSeconds'];
        if (typeof text !== 'string' || text.trim() === '')
            continue;
        if (typeof at !== 'number' || !Number.isFinite(at))
            continue;
        const key = options.utcOffsetHours === undefined
            ? daypartKeyOf(at).key
            : daypartKeyOf(at, options.utcOffsetHours).key;
        if (key !== daypartKey)
            continue;
        const who = fields['who'];
        const speaker = typeof who === 'object' && who !== null && typeof who['speaker'] === 'string'
            ? who['speaker']
            : '未知';
        sentences.push({ speaker, text, t: at });
    }
    if (sentences.length === 0)
        return null;
    sentences.sort((a, b) => a.t - b.t);
    return Object.freeze({ eventId: daypartKey, daypartKey, sentences: Object.freeze(sentences) });
}
/** 回合档目录里的文件（按名字里的回合号升序；只挑 `.json`）。 */
function readdirSorted(dir) {
    return readdirSync(dir)
        .filter((name) => name.endsWith('.json'))
        .sort((a, b) => Number.parseInt(a, 10) - Number.parseInt(b, 10))
        .map((name) => join(dir, name));
}
//# sourceMappingURL=daypart-tidy-wire.js.map