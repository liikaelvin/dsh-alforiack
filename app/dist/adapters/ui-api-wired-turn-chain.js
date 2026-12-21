/**
 * adapters/ui-api-wired-turn-chain.ts —— 六段片区（wall→appraisal→emotion→affection→expression→speech→turn-write）
 * 的装配侧喂入参＋端口：数只从断面／数据件／既有实现体来，端口接产品实现（本件只装配）。
 *
 * 从 `ui-api-wired.ts` 按职责拆出；`turnChainWiringOf` 再按「入参／端口／出话」三段拆到 ≤80 行，
 * 判定、顺序与错误文案逐字未改。
 */
import { createProductModel } from '../cli/product-model.js';
import { SNAPSHOT_FILE, readSnapshot, readSnapshotRaw } from '../core/snapshot.js';
import { emotionValues, loadEmotionKernelCoefficients } from '../core/numeric/appraisal-emotion.js';
import { affectionBaseSeedOf } from '../core/init/snapshot-emotion.js';
import { presetOf, restingOf } from '../core/init/preset-gen.js';
import { expressionBaselineFrom } from '../core/derive/expression-baseline.js';
import { derivedRowsLive } from '../core/derive/live-derived.js';
import { composeReplyFromReadings } from '../core/reply.js';
import { DEFAULT_CONSTRAINT } from '../core/injection.js';
import { TURN_SEGMENT_SCHEMA } from '../core/modules/turn-chain.js';
import { presetParams } from './preset-feed.js';
import { gatedLlm } from './ui-api-wired-model-gate.js';
const plainRecordOf = (value) => (typeof value === 'object' && value !== null && !Array.isArray(value) ? value : null);
const finiteNumberOf = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
/** 载荷里的**宿主给的绝对截止时刻**（epoch 秒）；没有 ⇒ `null`（本层不发明秒数）。 */
function deadlineOfPayload(payload) {
    return finiteNumberOf(payload['deadlineEpochSeconds']);
}
/**
 * 壁的类别：载荷声明（`payload.wall.category`）优先；没声明 ⇒ `'其它'`。
 * 依据＝**产品既有口径**（不是本层新定）：`core/turn.ts:367`／`core/pipeline.ts:543` 的
 * `input.wall?.category ?? '其它'`——普通一句话仍要过壁，类别按「其它」。
 */
function wallCategoryOf(payload) {
    const wall = plainRecordOf(payload['wall']);
    return (wall === null ? undefined : wall['category']) === '世界法则级' ? '世界法则级' : '其它';
}
/** 某段片区在**本信号**上的 `out`（`schema`／`seq`／`segment` 任一不符 ⇒ `null`：不跨信号复用、不猜）。 */
function chainOutOf(cache, owner, seq) {
    const data = cache.read(owner);
    if (data === null)
        return null;
    if (data['schema'] !== TURN_SEGMENT_SCHEMA)
        return null;
    if (data['seq'] !== seq || data['segment'] !== owner)
        return null;
    return plainRecordOf(data['out']);
}
/** 断面 → 这一拍的事实（缺文件／缺 classId ⇒ `gap`，**不默认一类**）。 */
function turnChainFactsOf(snapshotFile) {
    const raw = readSnapshotRaw(snapshotFile);
    if (raw === null) {
        return { gap: `断面文件不在（${snapshotFile}；缺文件＝初始断面：没有 classId／character ⇒ 静息值、当前情绪、档案都无从取；不默认一类、不按 0 顶）` };
    }
    const classId = raw['classId'];
    if (typeof classId !== 'string' || classId === '') {
        return { gap: `断面缺 classId（${snapshotFile}）：本层不默认任何一类（重新初始化见 adapters/preset-feed.ts:classIdError）` };
    }
    const bits = classId.split('');
    const snapshot = readSnapshot(snapshotFile);
    const emotion = snapshot.character.emotion ?? {};
    const preset = presetOf(bits);
    const notes = [];
    let emotionFeed = null;
    try {
        const feed = presetParams(preset, emotion);
        emotionFeed = feed.emotion ?? null;
        if (emotionFeed === null)
            notes.push(`情绪递参不足（${feed.gaps.join('；')}）⇒ 情绪段这一拍记 missing（段体点名）`);
    }
    catch (error) {
        notes.push(`情绪递参抛错：${error instanceof Error ? error.message : String(error)}`);
    }
    let affectionResting = null;
    try {
        affectionResting = affectionBaseSeedOf(bits);
    }
    catch (error) {
        notes.push(`感情基线取不到（affectionBaseOf）：${error instanceof Error ? error.message : String(error)}`);
    }
    let expressionBaseline = null;
    try {
        expressionBaseline = expressionBaselineFrom(preset.values, restingOf(bits).resting).profile;
    }
    catch (error) {
        notes.push(`表达基线取不到（expressionBaselineFrom）：${error instanceof Error ? error.message : String(error)}`);
    }
    return {
        facts: { emotion, archive: snapshot.character.archive, emotionFeed, affectionResting, expressionBaseline, notes },
    };
}
/**
 * 〔H35·F5〕造 `createTurnChainSpecs` 的挂载选项（`inputs` ＋ `ports`）。
 * 建桥时装一次；`inputs()` 每段进来刷新本拍上下文，`ports` 读同一个闭包（不读模块、不自定位）。
 */
export function turnChainWiringOf(deps) {
    const snapshotFile = deps.snapshotFile ?? SNAPSHOT_FILE;
    // 产品模型口：懒建（构造不发请求）；`/turn` 那条链本来就要调模型，这里只是把同一个口交给段 2／段 6。
    // 〔双泵·并发闸〕**包一层闸再交出去**：这一路是**前台**（用户那一轮里的段调用）⇒ `source:'turn'`；
    // 与后台整理共用一个进程级闸（`MODEL_CONCURRENCY_LIMIT`=2、前台优先）。
    const llm = gatedLlm(createProductModel({ nowMilliseconds: () => deps.clock.now().epochSeconds * 1000 }), 'turn', deps.log);
    /** 评价→情绪 的系数（`app/data/eval-emo-coefficients.json`）：读一次、用完留住（单进程只读一次盘）。 */
    let coefficients = null;
    const coefficientsOf = () => {
        if (coefficients === null)
            coefficients = loadEmotionKernelCoefficients();
        return coefficients;
    };
    /** 本拍上下文（`inputs()` 每段进来刷一次；`ports` 读同一份，不跨拍复用）。 */
    const beatRef = { current: null };
    let factsCache = null;
    /** 本拍事实：同一 `seq` 只读一次断面（段是逐段进来的，8 段共用一个拍）。 */
    const factsOf = (seq) => {
        if (factsCache !== null && factsCache.seq === seq)
            return factsCache.facts;
        const read = turnChainFactsOf(snapshotFile);
        const facts = 'facts' in read ? read.facts : null;
        if (facts === null)
            deps.log(`[turn-chain] 六段入参：${read.gap} ⇒ 只喂壁的类别，其余段记 missing（不发明值）`);
        else if (facts.notes.length > 0)
            deps.log(`[turn-chain] 六段入参缺口：${facts.notes.join('｜')}`);
        factsCache = { seq, facts };
        return facts;
    };
    const ports = turnChainPortsOf(deps, { llm, beatOf: () => beatRef.current });
    const inputs = turnChainInputsOf(deps, { factsOf, setBeat: (beat) => { beatRef.current = beat; }, coefficientsOf });
    return { inputs, ports };
}
/** 端口：壁的语义过滤＋出话（`/turn` 的同一个实现）；旧六维评价端口已退役，不在这里重建。 */
function turnChainPortsOf(deps, runtime) {
    return {
        // 评价：〔H179 v4〕旧六维端口**已退役**（评价改七个数、情绪改九维 ⇒ 本链的段 2 如实记 missing，
        // 不在这里重建一套六维实现；产品路径见 `core/pipeline.ts` 的段 5／段 6）。
        // 说话：`/turn` 的出话实现（`composeReplyFromReadings`），材料＝本链上游各段片区在本信号上的产出。
        compose: turnChainComposeOf(deps, runtime),
    };
}
/** 出话端口：材料＝上游 emotion／affection／expression 片区在本信号上的产出；缺一项就不出话（不编）。 */
function turnChainComposeOf(deps, runtime) {
    return async ({ sentence }) => {
        const current = runtime.beatOf();
        if (current === null)
            return { text: '' };
        const emotionOut = chainOutOf(deps.cache, 'emotion', current.seq);
        const affectionOut = chainOutOf(deps.cache, 'affection', current.seq);
        const expressionOut = chainOutOf(deps.cache, 'expression', current.seq);
        const values = emotionOut === null ? null : plainRecordOf(emotionOut['values']);
        const after = affectionOut === null ? null : plainRecordOf(affectionOut['after']);
        const profile = expressionOut === null ? null : plainRecordOf(expressionOut['profile']);
        const deadline = deadlineOfPayload(current.payload);
        if (values === null || after === null || profile === null || deadline === null) {
            deps.log(`[turn-chain] 说话段：上游片区不全或缺截止时刻（emotion=${values === null ? '无' : '有'}／affection=${after === null ? '无' : '有'}`
                + `／expression=${profile === null ? '无' : '有'}／deadline=${deadline === null ? '无' : String(deadline)}）⇒ 本段无产出（不出话、不编一句）`);
            return { text: '' };
        }
        const derived = derivedRowsLive({ values });
        if (derived.status !== 'rows') {
            deps.log(`[turn-chain] 说话段：s3 三量现算缺输入（${derived.missing.join('；')}）⇒ 本段无产出`);
            return { text: '' };
        }
        const readings = {
            s3: { status: 'produced', value: derived.rows },
            s6: { status: 'produced', value: { values } },
            s7: { status: 'produced', value: { step: { after } } },
            s11: { status: 'produced', value: { profile } },
            s14: { status: 'produced', value: { deadline: { __kind: 'timestamp', epochSeconds: deadline } } },
        };
        const reply = await composeReplyFromReadings(readings, runtime.llm, {
            // 档案＝断面 `character.archive`（六字段形状；`core/derive/live-persona.ts:personaOfArchive` 现算 persona）。
            archive: current.facts === null ? {} : (current.facts.archive ?? {}),
            sentence,
            constraint: DEFAULT_CONSTRAINT,
        });
        return { text: reply.text };
    };
}
/** 入参：段 1（壁）恒喂；断面事实在时再喂情绪／感情／表达（每项都有出处，缺就不喂）。 */
function turnChainInputsOf(deps, feed) {
    return ({ seq, now, payload }) => {
        const facts = feed.factsOf(seq);
        feed.setBeat({ seq, now, payload, facts });
        const injection = {
            // 段 1：类别／口令（载荷声明；没声明 ⇒ 产品口径「其它」，见本节文件头）。
            wall: {
                category: wallCategoryOf(payload),
                ...(() => {
                    const wall = plainRecordOf(payload['wall']);
                    const passphrase = wall === null ? undefined : wall['passphrase'];
                    return typeof passphrase === 'string' && passphrase !== '' ? { passphrase } : {};
                })(),
            },
        };
        if (facts === null)
            return injection;
        // 段 3：情绪逐维——`s`（评价六维的推动量）从**上游 appraisal 片区**现读现算（下游读上游）。
        const feedEmotion = facts.emotionFeed;
        if (feedEmotion !== null) {
            const appraisalOut = chainOutOf(deps.cache, 'appraisal', seq);
            const appraisalDims = appraisalOut === null ? null : plainRecordOf(appraisalOut['dims']);
            if (appraisalDims !== null) {
                const push = emotionValues(appraisalDims, feed.coefficientsOf());
                const rows = {};
                for (const [dim, readout] of Object.entries(push)) {
                    if (readout.status !== 'resolved') {
                        deps.log(`[turn-chain] 情绪维「${dim}」推动量未定：${readout.reason}`);
                        continue;
                    }
                    const current = feedEmotion.current[dim];
                    const resting = feedEmotion.resting[dim];
                    const bounds = feedEmotion.bounds[dim];
                    const rate = feedEmotion.decayRate[dim];
                    if (current === undefined || resting === undefined || bounds === undefined || rate === undefined) {
                        deps.log(`[turn-chain] 情绪维「${dim}」断面／已批表缺一项（current=${String(current)}／resting=${String(resting)}／bounds=${String(bounds)}／rate=${String(rate)}）⇒ 不喂该维`);
                        continue;
                    }
                    rows[dim] = { s: readout.value, current, resting, bounds: [bounds[0], bounds[1]], beta: feedEmotion.beta, gain: feedEmotion.gain, rate };
                }
                if (Object.keys(rows).length > 0)
                    injection['emotion'] = { emotionDims: rows };
            }
            else {
                deps.log(`[turn-chain] 情绪段：appraisal 片区没有本信号（seq=${String(seq)}）的 dims ⇒ 本拍不喂推动量（段体点名缺项）`);
            }
        }
        // 段 4：感情静息六维（当前情绪由上游 emotion 片区交接，本层不另给）。
        if (facts.affectionResting !== null)
            injection['affection'] = { resting: facts.affectionResting };
        // 段 5：表达基线（五标量＋句长区间＋称呼）。
        if (facts.expressionBaseline !== null)
            injection['expression'] = { baseline: facts.expressionBaseline };
        return injection;
    };
}
//# sourceMappingURL=ui-api-wired-turn-chain.js.map