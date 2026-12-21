/**
 * adapters/expression-state.ts —— **表达层两段的断面取数口**（run R18 接线件；适配层）
 *
 * ## 为什么要有这一件
 * `core/reply.ts` 拼「她此刻」「她和他之间」两段要的**静息值**与**上轮十维**都**不在 `readings` 里**：
 * - `s6` 只交 `levels`／`instantSurprise`／`nextState`…，静息值不随段产出；
 * - 静息值是**断面视图按 `classId` 现算**的那份（`preset-gen:restingOf`，`B2` 起不落盘），
 *   上轮十维＝**回合开始时**断面 `character.emotion` 的当前值。
 * ⇒ 取数只能发生在**入口**（这里），core 不许去读运行时的断面文件路径。
 *
 * ## 单一事实源（不另写第二套式子）
 * - 静息值：`adapters/preset-feed.ts:presetParams`（内部唯一调用 `preset-gen:restingOf`）；
 * - 上轮值：`core/snapshot.ts:readSnapshot` 的 `character.emotion`（**回合开始前**读；本件只搬数、不改数）。
 *
 * ## 读不出来怎么办（**不阻断回复**）
 * 缺 `classId`／`preset`／`restingOf` 抛（如预设待定维里有静息维）／断面坏 ⇒ **不抛给调用方**：
 * 返回 `{ gaps }`，`restingLevels` 缺席 ⇒ `core/reply.ts` 把两段留空并记 `expressionGap`，回复照常。
 */
import { readSnapshot } from '../core/snapshot.js';
import { EMOTION10 } from '../core/emotion10.js';
import { presetParams, readSnapshotPreset } from './preset-feed.js';
const NUMERIC = (value) => typeof value === 'number' && Number.isFinite(value);
/** 只留数值维（断面里可能混着非数值键；非数值的不冒充 0）。 */
function levelsOf(raw) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw))
        return undefined;
    const out = {};
    let any = false;
    for (const [key, value] of Object.entries(raw)) {
        if (!NUMERIC(value))
            continue;
        out[key] = value;
        any = true;
    }
    return any ? out : undefined;
}
/**
 * 从**断面文件**取表达层要的两样数（回合开始前调一次；本件不写盘、不改断面）。
 *
 * @param file 断面文件路径（入口的 `config.snapshotPath ?? SNAPSHOT_FILE`）
 */
export function expressionStateOfSnapshot(file) {
    const gaps = [];
    let prevLevels;
    let truthDims;
    try {
        const snapshot = readSnapshot(file);
        prevLevels = levelsOf(snapshot.character['emotion']);
        // 〔R22〕断面的十维键＝渲染的"真值面"：s6 里多出来的维（如动力学占位的 emo_relief）不渲染。
        truthDims = prevLevels === undefined
            ? undefined
            : Object.keys(prevLevels).filter((dim) => EMOTION10.includes(dim));
        if (prevLevels === undefined)
            gaps.push(`断面 ${file} 的 character.emotion 里没有数值维 ⇒ 上轮十维取不到（渲染器按首轮处理，不补 0）`);
    }
    catch (error) {
        gaps.push(`断面读不出（${file}）：${error instanceof Error ? error.message : String(error)}`);
    }
    let restingLevels;
    try {
        const preset = readSnapshotPreset(file);
        // `presetParams` 的 `emotion` 格只在「衰减表／β／k／当前值」齐的时候才给；缺就取不到静息值（如实记缺口，不拿 0.5 顶）。
        const feed = presetParams(preset, prevLevels === undefined ? {} : prevLevels);
        restingLevels = feed.emotion === undefined ? undefined : levelsOf(feed.emotion.resting);
        if (restingLevels === undefined) {
            gaps.push(`静息值取不到（${file}：presetParams 的 emotion 格缺席——逐条见该件的 gaps：${feed.gaps.length === 0 ? '未点名' : feed.gaps.join('；')}）`);
        }
    }
    catch (error) {
        gaps.push(`静息值读不出（${file}）：${error instanceof Error ? error.message : String(error)}`);
    }
    /* 〔R57〕感情快照：称呼固定句的「亲密」档名要 `aff_intimacy`（断面 `character.affection`；只搬数值键，不补值）。 */
    let affection;
    try {
        const raw = readSnapshot(file).character['affection'];
        if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
            const out = {};
            for (const [key, value] of Object.entries(raw))
                if (NUMERIC(value))
                    out[key] = value;
            if (Object.keys(out).length > 0)
                affection = Object.freeze(out);
        }
        if (affection === undefined || typeof affection['aff_intimacy'] !== 'number') {
            gaps.push(`感情快照取不到（${file} 的 character.affection 里没有数值维或没有 aff_intimacy）⇒ 称呼固定句不写（不拿默认档顶）`);
        }
    }
    catch (error) {
        gaps.push(`感情快照读不出（${file}）：${error instanceof Error ? error.message : String(error)}`);
    }
    return {
        ...(restingLevels === undefined ? {} : { restingLevels }),
        ...(prevLevels === undefined ? {} : { prevLevels }),
        ...(truthDims === undefined ? {} : { truthDims }),
        ...(affection === undefined ? {} : { affection }),
        gaps: Object.freeze(gaps),
    };
}
//# sourceMappingURL=expression-state.js.map