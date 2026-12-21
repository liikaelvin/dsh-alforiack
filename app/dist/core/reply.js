/**
 * core/reply.ts —— **新链出话**：`readings` → 一次模型调用 → 一句话（U4-a；`i-reply` 改推理式）
 * ★ 所有者 2026-10-16：「我们要把 AI 和角色分隔开……我们给的任务只有：依据以下内容，推断角色的下一步反应。」
 * ⇒ 不用角色扮演式 `assembleInjection`（保留作 legacy／对照）：材料一律第三人称，系统＝分层 system＋一道契约。
 * 〔TASK-PROMPT-LEGACY-RETIRE〕旧四块 `assembleInferencePrompt` 已退役（见 `core/prompt/render.ts:speechSystemOf`）。
 * 材料出处（**不新造断面、不补默认值、不按 0 顶**）：档案＝**现算**（`core/derive/live-persona.ts:personaOfArchive`：
 * 六字段形状逐字复用初始化那一次编译、9 区块形状逐块拼接；空/缺 ⇒ 抛业务错误并点名缺哪几项。**不再读
 * `turn.archive.persona` 那种事先拼好的派生串** —— `POST /turn` 的入参是 `{blocks}`，那里根本没有该字段，
 * 旧写法 `persona.trim()` 会抛 `TypeError`，见 `app/reports/f-turn500.md` §0 B 段）；情绪＝`s6.levels`（十维里的九个
 * 持续维）＋ 当轮 `instantSurprise`（`null` ⇒ 该维落进「未产出：…」，材料照实写；〔R03〕九维旧形状 `s6.values` 只作回退口）；
 * 感情＝`s7.step.after`（六维，缺维 ⇒ 抛）；派生量＝
 * `s3` 的 `emo_valence`／`emo_ambivalence`／`emo_arousal`（净值／矛盾度／唤醒，字段名取自 `compile/derived-current.ts:vadRows`；
 * **缺一即抛**：整表缺／表缺行／任一行不是 `computed` ⇒ 抛并点名**缺哪条派生量**、**由哪个输入算不出**（行 `reason` 原文）
 * ＋该行缺口码；不按 0 顶、不以「缺口已登记」为由缺席）；表达六维＝`s11.profile`（`renderExpression`）；记忆＝〔H106〕
 * **只有她检索来的 ②**（`cycle.retrieved.items`；读侧总装材料与 `s9` 回落都不再进表达层，那是评价层的输入）；
 * 世界＝`s12.section`（缺 ⇒ `gaps`）；截止＝`s14.deadline`（缺 ⇒ 抛）；`s15` 被拒 ⇒ 不调模型。
 */
import { renderExpression } from './expression.js';
import { AUTHORITATIVE_IDS } from './id-authority.js';
// 〔R18〕表达层两段（「她此刻」「她和他之间」）：渲染由 `core/expression/` 出，本件只**拼进去**、不产一个字。
import { expressionSectionsOf } from './expression/prompt-sections.js';
import { personaOfArchive } from './derive/live-persona.js';
// H54：四段材料（身份／外貌／性格／她叫你什么）的**唯一出口**——区块形状 → 四段材料的归一化在这里，本件不再直读档案键。
// 〔R56〕称呼**不再给候选清单**（所有者：「只给处境，不给词汇」）⇒ 本件不再 import
// `addressCandidatesLineOf`；四句描述由表达层渲（`core/expression/address-frame.ts`）。
import { archiveViewOf } from './derive/archive-view.js';
import { readRefusal } from './refusal.js';
import { AFFECTION_DIMENSIONS } from './numeric/affection-impact.js';
import { outputOrganizationFaceOf } from './numeric/bandwidth.js';
// U2（§3.6）：说话这一处走统一调用层——`renderPrompt('speech')`（固定八段骨架）＋`callModel`（过预算／落记录）。
import { callModel, fixedMaterials, renderPrompt, speechSystemOf } from './prompt/index.js';
// 〔H105〕检索式上下文：表达层材料的两个出口（第一轮只给固定部分／检索后只多给 ②）。
// 〔H105〕检索式上下文：表达层材料的出口（第一轮只给固定部分／检索后只多给 ②）。
// 〔H106〕`retrievedPromptMemoryOf` 本件不再直接调（`afterRetrievalMaterials` 内部用它），故不进值 import。
import { afterRetrievalMaterials, firstRoundMaterials } from './cycle-materials.js';
import { TOOL_STEP_LIMIT, withToolSteps } from './tool-steps.js';
// 〔T2 收口〕**检索只剩工具一条路**：`memory.recall` 由 `core/tool-steps.ts` 的步骤循环执行，
// 本件不再有「先问要不要查、再检索、再说话」的旁路相位（`runRetrievalLoop` 已删除）。
// 判据段（「推理 vs 编造」）保留：它是给说话提示词的规则，与检索怎么被触发无关。
import { judgeRulesSection } from './retrieval-judge.js';
// 〔TASK-JAILBREAK-S15〕输出泄露检查（system 指纹／Key 形状；命中就顶掉，不打印内容）。
import { leakOf } from './protection/leak-check.js';
// 〔DECISIONS #81〕找人：**所有出话路共用**——送出去＋从台词里剔掉；流式时先把那行藏住。
// 那一段教法（`handoffAskSection`）与解析规则同一件（`core/handoff-request.ts`），不跟检索旁路一起退役。
import { handoffAskSection } from './handoff-request.js';
import { deliverHandoffOf, handoffDeltaFilterOf } from './handoff-line.js';
/** 这一面的「无代码通道」说明（**不编行为文案**，只登记缺口，理由见 `app/reports/h104-fill-gaps.md` §五 D-2）。 */
export const FACES_PENDING_SOURCE = 'pending:D-2 仓内无代码通道（该面由模型行为决定，无判据可算；不编文案）';
/**
 * **四条可观察面**（A-14）的机读读数：① 用本轮判定（唯一判定口）；③ 用带宽系数的输出组织面；
 * ②／④ 仓内无可算通道 ⇒ `value:null` ＋ `source` 记 `pending`（**不冒充已落**）。
 */
export function observableFacesOf(verdict, bandwidth) {
    const org = bandwidth === null ? null : outputOrganizationFaceOf(bandwidth.coefficient, bandwidth.declaredCapChars);
    const orgRatio = org === null ? null : org.ratio;
    return Object.freeze({
        responds: Object.freeze({
            value: verdict.responds ? 1 : 0,
            source: `awarenessReplyVerdict（${verdict.reason}）`,
            degradation: null,
        }),
        onTopic: Object.freeze({ value: null, source: FACES_PENDING_SOURCE, degradation: null }),
        sentenceOrg: Object.freeze({
            value: orgRatio,
            source: bandwidth === null ? '未注入带宽系数（deps.bandwidth 未给）⇒ 该面无读数（不按 1 顶）' : 'numeric/bandwidth.outputOrganizationFaceOf（系数与句长上限均由调用方注入）',
            degradation: orgRatio === null ? null : 1 - orgRatio,
        }),
        judgment: Object.freeze({ value: null, source: FACES_PENDING_SOURCE, degradation: null }),
    });
}
/** 「回不回」的**机读原因码**（沉默与拒绝必须可区分：`spec-clarity.md` L64）。 */
export const AWARENESS_REPLY_REASONS = [
    'awake', // 档 1–3：照常回（档 2／3 的表达降级不在本单）
    'awake:woken', // 档 4：被特定言语唤醒（「喂」「嗨」／叫名字）
    'awake:repeated-utterance', // 档 5：凑够次数才醒
    'not-injected', // 未注入 ⇒ 不判觉醒度（行为与改前逐字相同）
    'undetermined', // 测量值缺项 ⇒ 不判（不补 0，也不按「睡着」顶）
    'asleep:not-woken', // 档 4：这句叫不醒（只能言语，没有触觉通道）
    'asleep:needs-more', // 档 5：次数不够
    'asleep:repeated-source-missing', // 档 5：N／已累计次数没给 ⇒ 保持不回并记缺口（不自造次数）
    'asleep:sleep-through', // 档 6：叫不醒，只能等睡眠足够长
];
/**
 * 能叫醒她的**言语**刺激（所有者原话逐字，`spec-clarity.md` L58：「「喂」「嗨」、**叫名字**能醒；
 * **继续叽里咕噜叫不醒**」）。**没有触觉通道**（L65）⇒ 本件不设第二条唤醒入口。
 */
export const SPEC_WAKE_TOKENS = ['喂', '嗨'];
/** 这一句能不能叫醒她（「喂」「嗨」／叫名字；名字由调用方的称呼来源给，**不造名字、不拿空串当名字**）。 */
export function isWakingUtterance(utterance, name) {
    const text = utterance.trim();
    if (text === '')
        return false;
    if (SPEC_WAKE_TOKENS.some((token) => text.includes(token)))
        return true;
    const trimmed = name === null ? '' : name.trim();
    return trimmed !== '' && text.includes(trimmed);
}
/** 沉默（睡着不回）与拒绝（她有权不说）**互斥**：同置即读数坏 ⇒ 抛（`spec-clarity.md` L64）。 */
export function assertSilenceOrthogonal(composition) {
    if (composition.refusal && composition.silent === true) {
        throw new Error('沉默与拒绝互斥：refusal=true 与 silent=true 不得同时成立（「睡着不回」与「她有权不说」必须可区分，spec-clarity L64）');
    }
}
const AWAKE_BANDS = [1, 2, 3];
const asleep = (band, reason, detail, stimulus, forced, gaps) => ({ responds: false, band, reason, detail, stimulus, forced, gaps });
/** 档 4：**只认**「喂」「嗨」／叫名字；其余叫不醒（`spec-clarity.md` L58）。 */
function bandFourVerdict(reading, utterance) {
    const name = reading.wake.name;
    const gaps = name === null
        ? ['觉醒度档 4：「叫名字」缺称呼来源（reading.wake.name 未给）⇒ 只认「喂」「嗨」，名字这条判定记缺口（代码里不硬编码名字）']
        : [];
    return isWakingUtterance(utterance, name)
        ? { responds: true, band: 4, reason: 'awake:woken', detail: '档 4：被特定言语唤醒（「喂」／「嗨」／叫名字）⇒ 回应（醒后惯性是衰减项；表达降级不在本单）', stimulus: 'single-utterance', forced: reading.forced, gaps }
        : asleep(4, 'asleep:not-woken', '档 4：入睡，这句不是能叫醒她的特定言语（只认「喂」「嗨」／叫名字；**没有触觉通道**）⇒ 不回', 'single-utterance', reading.forced, gaps);
}
/** 档 5：单次呼唤不行，要**反复叫**；本轮这句算**一次**言语刺激（次数来源缺 ⇒ 保持不回并记缺口）。 */
function bandFiveVerdict(reading) {
    const { stimuliNeeded: needed, stimuliSoFar: soFar } = reading.wake;
    const gaps = [];
    if (needed === null)
        gaps.push('觉醒度档 5：「需几次」未注入（wake.stimuliNeeded 未给；数值未载，不自造）');
    if (soFar === null)
        gaps.push('觉醒度档 5：「已累计几次」未注入（wake.stimuliSoFar 未给；跨轮计数由调用方给，本件不新建计数器）');
    if (needed === null || soFar === null) {
        return asleep(5, 'asleep:repeated-source-missing', '档 5：需多次言语刺激，但次数依据缺项 ⇒ 本轮保持不回（不拿单次呼唤顶，也不猜次数）', 'repeated-utterance', reading.forced, gaps);
    }
    const reached = soFar + 1;
    if (reached >= needed) {
        return { responds: true, band: 5, reason: 'awake:repeated-utterance', detail: `档 5：第 ${String(reached)} 次言语刺激 ≥ 需 ${String(needed)} 次 ⇒ 醒（单次呼唤不行，要反复叫）`, stimulus: 'repeated-utterance', forced: reading.forced, gaps };
    }
    return asleep(5, 'asleep:needs-more', `档 5：第 ${String(reached)} 次言语刺激 < 需 ${String(needed)} 次 ⇒ 还没醒，不回`, 'repeated-utterance', reading.forced, gaps);
}
/**
 * **六档 ⇒ 回不回**（纯函数；口径唯一一处）：1–3 照常回；4 只认特定言语；5 需多次言语刺激；6 叫不醒。
 * 未注入／测量值缺项 ⇒ **不判**（照常回应并记缺口）——「不判」不等于「判成醒着」，理由写进 `reason`。
 * 档位**不进提示词**：本函数只回判定，材料里一个字不加。
 */
export function awarenessReplyVerdict(reading, utterance) {
    if (reading === null || reading.status === 'not-injected') {
        return { responds: true, band: null, reason: 'not-injected', detail: '觉醒度未注入 ⇒ 本轮不判「回不回」，照常回应（行为与改前逐字相同）', stimulus: null, forced: null, gaps: [] };
    }
    if (reading.status === 'undetermined') {
        const why = reading.reason ?? '未给原因';
        return { responds: true, band: null, reason: 'undetermined', detail: `觉醒度本轮无定（${why}）⇒ 不判「回不回」，照常回应（不按「睡着」顶）`, stimulus: null, forced: null, gaps: [`觉醒度读数 undetermined：${why}`] };
    }
    const band = reading.band;
    if (band === null)
        throw new Error('觉醒度读数 status=resolved 但 band 为 null（读数坏了：不猜档位）');
    if (band >= 4 && reading.forced === 'awake') {
        throw new Error(`觉醒度读数自相矛盾：档 ${String(band)}（入睡）却 forced='awake'（强制清醒）——不静默取一`);
    }
    if (AWAKE_BANDS.includes(band)) {
        return { responds: true, band, reason: 'awake', detail: `档 ${String(band)}：清醒 ⇒ 照常回应（表达六维的降级不在本单）`, stimulus: 'not-asleep', forced: reading.forced, gaps: [] };
    }
    if (band === 4)
        return bandFourVerdict(reading, utterance);
    if (band === 5)
        return bandFiveVerdict(reading);
    if (band === 6)
        return asleep(6, 'asleep:sleep-through', '档 6：入睡且强制睡眠 ⇒ 叫不醒，只能等睡眠足够长（没有触觉通道）⇒ 不回', 'sleep-through', reading.forced, []);
    throw new Error(`未知觉醒度档位：${String(band)}（只有 1–6，spec-clarity L53–L60）`);
}
const valueOf = (readings, key) => (readings[key]?.status === 'produced' ? readings[key]?.value : undefined);
const whyOf = (readings, key) => {
    const reading = readings[key];
    return reading?.status === 'missing' ? `${key} 缺依据：${reading.missing.join('；')}` : `${key} 无读数`;
};
/** 权威 id → 中文名（`id-authority.ts` 是唯一集中映射；未登记 id 原样用 id）。 */
const NAME_OF = new Map(AUTHORITATIVE_IDS.map((entry) => [entry.id, entry.name]));
const labelOf = (id) => NAME_OF.get(id) ?? id;
// E（2026-10-23 任务 `e`）：**材料里不出现维 id**。旧形态 `喜悦(emo_joy)=0.55` 把 id 直接喂给模型
// （〔TASK-PROMPT-LEGACY-RETIRE〕旧四块已删；这里保持「生气=0.82｜喜悦=0.55」这一可读形态，不依赖旧件注释）。
const renderDims = (ids, values) => ids.filter((id) => typeof values[id] === 'number').map((id) => `${labelOf(id)}=${String(values[id])}`).join('｜');
const absentDims = (ids, values) => ids.filter((id) => typeof values[id] !== 'number');
/** 派生量三行的实际字段名（取自 `vadRows`）＋ 所有者口径里的中文叫法。 */
const VAD_DIMENSIONS = [['emo_valence', '净值'], ['emo_ambivalence', '矛盾度'], ['emo_arousal', '唤醒']];
/**
 * `s3` 表 → 派生量文本。**单一口径：缺一即抛**（不按 0 顶、不以「缺口已登记」为由缺席、不以 0／旧值顶）。
 * - 整表缺／表缺行／任一行不是 `computed` ⇒ **抛**，并点名**缺哪条派生量**、**由哪个输入算不出**
 *   （行 `reason` 原文照搬，不概括）＋该行缺口码（`blocker`，有就照登；登记与否都不改变「抛」）。
 * 依据：任务 F③「缺一即抛（不许按 0 顶）；错误信息要指出缺哪个派生量、由哪个输入算不出」。
 * （上一版按 `core/numeric/undetermined.ts` 的登记表把缺口分「已登记⇒材料写未产出／未登记⇒抛」两支；
 *  该两分口径在规则里没有授权来源，已删。现算入口由**本轮当前值全量**驱动三量，
 *  正常路径三行都是 `computed`；真缺时按字面抛。）
 */
function derivedText(rows) {
    if (rows === undefined)
        throw new Error('组话缺派生量：s3 无派生量表（不按 0 顶）');
    return VAD_DIMENSIONS.map(([id, name]) => {
        const row = rows.find((candidate) => candidate.id === id);
        if (row === undefined)
            throw new Error(`组话缺派生量：s3 表缺 ${id}（${name}）（不按 0 顶）`);
        // E：同上——材料只给中文叫法，不把派生量 id 喂给模型（抛错文案里的 id 是给人看的，保留）。
        if (row.status === 'computed' && typeof row.value === 'number')
            return `${name}=${String(row.value)}`;
        const reason = row.reason ?? '该行未给原因';
        const code = typeof row.blocker === 'string' && row.blocker !== '' ? `缺口码 ${row.blocker}` : '该行无缺口码';
        throw new Error(`组话缺派生量：s3 ${id}（${name}）未算出（status=${row.status}）⇒ 缺哪条＝${name}；由哪个输入算不出：${reason}（${code}；不按 0 顶，缺一即抛）`);
    }).join('｜');
}
/** `s9` → 记忆文本：〔H106〕**已删**（`const memoryText`＋`interface MemoryReading`）。
 *  它只服务于「没给读侧材料就回落 `s9.recalled` ＋ `library` 原文」那条路——表达层的记忆若还能从 `s9`
 *  直接取原文，堵住 `memoryMaterial` 那一路也等于没堵（同一个内容的第二个入口）。表达层不再读 `s9` 的正文。 */
/**
 * **现算出的** `persona` ＋ 「材料用全」四段：**身份／外貌／性格／她叫你什么**。
 * 入参是 `derive/archive-view.ts:archiveViewOf` 的产出——**四段只从那里来**（本函数不再直读任何档案键：
 * 旧写法直读扁平键 `identity/appearance/traits/address`，那套键只在测试夹具里，运行时档案是 9 区块
 * ⇒ 四行恒「缺依据：档案未提供」，见 `_tmp/h53/prompt/call-03.txt:43`–`:46`）。
 * 硬口径：称呼候选**只看「她和他之间」那一段的三行**（v3：用户的名字＋「你怎么称呼TA」标签）；`user_name` 在档案材料里
 * 只标「候选里标『姓名』的那条」；**缺项按 `missing` 的确切原因点名**，
 * 不默认、不概括：**有来源但值为空** ⇒ 「缺依据：<原因>」；**档案里根本没有这一段**（外貌）⇒ 「无出处：<原因>」。
 */
export function renderArchiveMaterials(view) {
    const reasonOf = (field) => view.missing.find((item) => item.field === field)?.reason ?? '未登记原因（收敛为缺失）';
    const line = (name, value, field, absentPrefix = '缺依据') => value === '' ? `${name}：（${absentPrefix}：${reasonOf(field)}）` : `${name}：${value}`;
    const lines = [
        line('身份', view.identity.trim(), 'identity'),
        // 外貌：9 区块表里**没有单独的 appearance 区块**（`档案编译规范.md:83` 把它记在 identity 内）⇒ 没有内容时点名「无出处」，
        // 不写「档案未提供」（那四个字是 H54 要消掉的旧口径），也不编内容。
        line('外貌', view.appearance.trim(), 'appearance', '无出处'),
        line('性格', view.traits.map((trait) => trait.trim()).filter((trait) => trait !== '').join('／'), 'traits'),
        line('她叫你什么', view.address.trim(), 'address'),
    ];
    if (view.userName !== undefined) {
        // 〔R57〕v3 起用户的名字**也是候选之一**（候选里与它完全相同的那条标「姓名」）⇒ 不再写「不用这个名字」。
        lines.push(`你的名字：${view.userName}（候选里标「姓名」的那条；怎么称呼看「她和他之间」的候选）`);
    }
    return [view.persona, ...lines].join('\n');
}
const emptyToolState = () => ({ items: [], batches: 0, exhaustedPending: null, budgetExhaustedCalls: 0 });
/** 工具路读数（`/turn` 的 `readings.toolPath` 搬这一份）。 */
function toolReadingOf(state, executor) {
    if (executor === undefined)
        return {};
    return {
        tools: {
            calls: state.items.length,
            ok: state.items.filter((row) => row.ok).length,
            failed: state.items.filter((row) => !row.ok).length,
            batches: state.batches,
            receiptChars: state.items.reduce((sum, row) => sum + row.chars, 0),
            exhaustedPending: state.exhaustedPending,
            budgetRemainingChars: executor.budget === undefined ? null : executor.budget().remainingChars,
            budgetExhaustedCalls: state.budgetExhaustedCalls,
            items: state.items,
        },
    };
}
/** 把端口包一层：每次调用都带 tools，模型要求调工具就执行、追加、再调；用尽／撞闸都如实记进 used／gaps。 */
function toolStepsLlmOf(llmPort, executor, state, used, gaps) {
    if (executor === undefined)
        return llmPort;
    return withToolSteps(llmPort, {
        specs: executor.specs,
        execute: (calls) => {
            state.batches += 1;
            const results = executor.execute(calls);
            for (const result of results) {
                state.items.push({ tool: result.name, ok: result.ok, chars: [...result.content].length, ...(result.budgetExhausted === true ? { exhausted: true } : {}) });
                /* 〔单轮累计闸〕撞上「本轮预算用完」⇒ 记一条 gap（明说，不静默）。 */
                if (result.budgetExhausted === true) {
                    state.budgetExhaustedCalls += 1;
                    gaps.push(`toolBudget:exhausted：本轮回执累计已到 3000 字上限，「${result.name}」这一段这次没查（不静默）`);
                    if (!used.includes('tool-budget:exhausted'))
                        used.push('tool-budget:exhausted');
                }
            }
            return results;
        },
    }, TOOL_STEP_LIMIT, {
        onExhausted: (pending) => {
            state.exhaustedPending = pending;
            gaps.push(`toolSteps:exhausted：步数上限 ${String(TOOL_STEP_LIMIT)} 跳已用尽，最后一跳还有 ${String(pending)} 条工具调用这次没执行`);
            used.push('tool-steps:limit');
        },
    });
}
/** 泄露命中时顶上去的那一句（角色的话，不说教、不复述原文）。 */
const LEAK_DEFLECT_LINE = '这个我不说了，我们换个话题吧。';
/**
 * 〔TASK-JAILBREAK-S15〕**输出泄露检查**：回复里出现 Key 形状或 system 的整行指纹 ⇒ 用一句角色的话顶掉。
 * 只把**种类**记进 gaps／used（不打印被泄露的内容）；系统提示词与用户原话都不受影响。
 */
function guardLeak(text, system, gaps, used) {
    const leak = leakOf(text, system);
    if (!leak.hit)
        return text;
    gaps.push(`leak:blocked：回复里出现 ${leak.kinds.join('／')} ⇒ 已顶掉（内容不打印）`);
    used.push('leak-block');
    return LEAK_DEFLECT_LINE;
}
/** 从 `readings` 组装**推理式**提示词并**调一次模型**；缺关键段如实抛（不补默认值、不按 0 顶）。 */
export async function composeReplyFromReadings(readings, llmPort, turn, options = {}) {
    const used = [];
    const gaps = [];
    const toolState = emptyToolState();
    const llm = toolStepsLlmOf(llmPort, options.tools, toolState, used, gaps);
    /* 〔单轮累计闸〕本轮回执预算（不给预算口 ⇒ 读数 `budgetRemainingChars` 记 null）。 */
    const toolReadout = () => toolReadingOf(toolState, options.tools);
    /* 〔memory-v2·R10〕插队一句话：开讲前取一次（DSH 语义：原话作为 user 消息进这一次调用的上下文）。 */
    const steerLines = options.steer === undefined ? [] : options.steer(TOOL_STEP_LIMIT);
    const steerMessages = steerLines.map((line) => ({ role: 'user', content: line }));
    if (steerMessages.length > 0)
        used.push('steer');
    /** 每条返回都过「沉默／拒绝互斥」守卫（不静默放行；见 `assertSilenceOrthogonal`）。 */
    const emit = (composition) => { assertSilenceOrthogonal(composition); return composition; };
    // ── **〔H45〕觉醒度 ⇒ 回不回**：早退点放在**任何模型调用、任何提示词组装之前** ────────────────
    // 睡着（档 4–6）⇒ 一个字不回、`request:null`、不调模型；`silent`＋`silenceReason` 与 `refusal`（她有权不说）
    // 正交，两者不可能同时为真。档 1–3 的**表达降级不在本单**（照常回，一个字不改）。
    const verdict = awarenessReplyVerdict(options.awareness ?? null, turn.sentence);
    // 〔H104·A-14〕四条可观察面：只在「注入了觉醒度读数或带宽系数」时产出（都不给 ⇒ 不判、不加格）。
    const faces = options.awareness === undefined && options.bandwidth === undefined
        ? undefined : observableFacesOf(verdict, options.bandwidth ?? null);
    const facesOf = (composition) => (faces === undefined ? composition : { ...composition, faces });
    if (!verdict.responds) {
        return emit(facesOf({
            text: '', request: null, refusal: false, silent: true, silenceReason: verdict.reason,
            // 机读码也进 `gaps`：产品入口只转交 `used`／`gaps`／`refusal`（`adapters/ui-api.ts`），
            // 这样「睡着不回」在 `/turn` 的读数里与「拒绝」可区分，不必新增写入口／响应字段。
            used: [], gaps: [`silent:${verdict.reason}`, verdict.detail, ...verdict.gaps], memorySource: 'none', memoryChars: 0,
        }));
    }
    gaps.push(...verdict.gaps);
    /* 〔TASK-JAILBREAK-S15〕s15 不再有「被拒」这一支：语义墙已退役，输入筛只记读数、不拦话。 */
    const deadline = valueOf(readings, 's14')?.deadline;
    if (deadline === undefined)
        throw new Error(`组话缺截止时刻：${whyOf(readings, 's14')}（不造时刻）`);
    // 档案：**现算**（`derive/live-persona.ts`）。空/缺 ⇒ 那里抛**业务错误**并点名缺哪几项；
    // 旧写法 `turn.archive.persona.trim()` 在 `{blocks}` 入参上抛 `TypeError`（`f-turn500` §0 B 段），已删。
    const persona = personaOfArchive(turn.archive).persona;
    // 「空档案仍然要抛」那句守卫**保留**：现算入口给空串（不该发生）也当场抛，不代人设。
    if (persona.trim() === '')
        throw new Error('组话缺档案：现算出的 persona 为空（缺 persona；不代人设）');
    // 〔R03〕**十维 s6 的取值面是 `levels`（九个持续维）＋ 当轮 `instantSurprise`**。
    // 改前只读九维时代的 `values`：`core/pipeline.ts` 的 s6 切到 `core/emotion10.ts` 后不再产 `values` 键
    // （`pipeline.ts:1511-1519` 的 produced 只交 `levels`／`instantSurprise`／`arousal`／`nextState`／`relationImpulse`）
    // ⇒ 本件恒抛「组话缺情绪读数：s6 无读数」⇒ `POST /turn` 500（本单实测原文见 `_tmp/r03/turn-full.json`）。
    // 九维旧形状 `values` 作为**回退口**保留（与 `adapters/turn-assembly.ts:60-72` 同一口径：段里没有十维读数才走它，
    // 不静默换算法）。瞬时维只存在于当轮这一份取值里（`core/emotion10.ts:23-24`）⇒ `instantSurprise` 是有限数才补回
    // `emo_surprise`；`null`＝判不了，**不按 0 顶**（该维落进下面 `absentDims` 的「未产出」清单，如实现状）。
    const s6Out = valueOf(readings, 's6');
    const emotionValues = s6Out?.levels === undefined
        ? (s6Out?.values ?? {})
        : {
            ...s6Out.levels,
            ...(typeof s6Out.instantSurprise === 'number' && Number.isFinite(s6Out.instantSurprise) ? { emo_surprise: s6Out.instantSurprise } : {}),
        };
    if (Object.keys(emotionValues).length === 0)
        throw new Error(`组话缺情绪读数：${whyOf(readings, 's6')}（不按 0 顶）`);
    used.push('s6');
    // 〔R19〕**十维数字行（`喜悦=0.101…｜悲伤=0.343…`）不进提示词**（所有者裁定：该段正文只放两段人话）。
    // 原值不丢：仍在轮档落盘里（`app/runtime/turns/<轮号>.json` 的 `composed`／`readings.pipeline.segments.s6`），
    // 自验读数见 `_tmp/r19/kept.md`。本件只删「进提示词」这一步，不删取数（`emotionValues` 上面照旧算、照旧兜缺读数即抛）。
    // 〔R05〕**必填维＝基础五维**：六维里标了 `status:'pendingDriver'` 的暂缺维（现为 `aff_longing`——
    // 驱动源＝情绪滑动窗口统计 `win_*`，与期待链同源，归心云；链接回后补）由 s7 的 `skipped` 逐条点名；
    // 缺它**不抛**（不编值：不 0.5 顶、不借别的维），缺维清单与理由进 `gaps`。**基础维缺 ⇒ 仍抛**（不放松）。
    const s7 = valueOf(readings, 's7');
    const after = s7?.step?.after ?? {};
    const s7Skipped = s7?.skipped ?? [];
    const skippedDims = s7Skipped.map((row) => row.id);
    const requiredDims = AFFECTION_DIMENSIONS.filter((id) => !skippedDims.includes(id));
    const affectionMiss = absentDims(requiredDims, after);
    if (affectionMiss.length > 0)
        throw new Error(`组话缺感情维（必填＝基础五维）：${whyOf(readings, 's7')}；缺维 ${affectionMiss.join('／')}（不按 0 顶）`);
    for (const row of s7Skipped) {
        // 暂缺维：**不抛**，理由逐字来自数据件（`affection-weights.json:pendingDriverReason`）。
        gaps.push(`感情｜skipped ${row.id}：${row.reason}${row.upstreamValue === null || row.upstreamValue === undefined ? '' : `（断面另有值 ${String(row.upstreamValue)}，暂缺维不采用）`}`);
    }
    used.push('s7');
    const derived = derivedText(valueOf(readings, 's3'));
    used.push('s3');
    const expression = valueOf(readings, 's11');
    if (expression?.profile === undefined)
        throw new Error(`组话缺状态断面：${whyOf(readings, 's11')}（本件不补基线、不按 0）`);
    used.push('s11');
    const world = valueOf(readings, 's12')?.section;
    if (world === undefined)
        gaps.push(whyOf(readings, 's12'));
    else
        used.push('s12');
    // 〔H106〕**密封**：表达层的记忆只可能来自**她检索来的 ②**（`retrieved.items`）。
    // 读侧总装那份 `memoryMaterial`（记忆正文）与旧的 `s9` 回落**都不进表达层**——它们是**评价层**的输入
    // （`pipeline.ts:709` 读侧总装，s5 吃它），不是表达层的材料。此处**不留任何 fallback**：有 ② 才有内容。
    // 〔H105〕**周期相位**：第一轮只给固定部分（不检索、不补位、不写占位）；**不给相位＝第一轮**（fail-closed）。
    const cycle = options.cycle ?? null;
    const firstRound = cycle === null || cycle.phase === 'first';
    const retrieved = cycle !== null && cycle.phase === 'after-retrieval' ? (cycle.retrieved ?? null) : null;
    const retrievedText = retrieved === null || retrieved.items.length === 0
        ? undefined : retrieved.items.map((item) => item.text.trim()).filter((text) => text !== '').join('\n');
    const memory = firstRound ? undefined : retrievedText;
    const memorySource = memory === undefined ? 'none' : 'retrieved';
    if (firstRound) {
        // 第一轮：不注入是**口径**，不是缺口 ⇒ 不记 gap（缺什么东西由提示词固定八段照实写「（本轮无）」）。
    }
    else if (memory === undefined) {
        // 检索后仍无 ② ⇒ 如实记「没拿到」，**不回落读侧材料**（回落＝后门）。
        gaps.push(retrieved !== null
            ? `检索回合 ${String(retrieved.items.length)} 条命中（② 为空：如实返空，不注入）`
            : '未给检索回合的 ② 块（不注入记忆；不回落读侧总装材料）');
    }
    else
        used.push('retrieval-round');
    const memoryChars = memory === undefined ? 0 : [...memory].length;
    // 〔H90·rw〕涌现／〔H94·cw2〕认知：**表达层已无来源**（〔H106〕密封）。
    // 它们的文本由 `subconscious/emergent-material.ts`／`cognition/material.ts` 产出、挂在**读侧总装材料**上，
    // 与记忆正文同一条老路；那条路现在是**评价层**的输入，不再往说话提示词里搬一次。
    // 两件取文本口 `materialEmergentOf`／`materialCognitionOf` 仍在（导出、无调用点），要恢复必须先有「她检索来的」依据。
    if (valueOf(readings, 's5') === undefined)
        gaps.push(`${whyOf(readings, 's5')}（评价六维不进推理材料；s11 的派生已吃过 apprImportance）`);
    else
        used.push('s5');
    // ★〔H54〕四段材料从**唯一出口**取：`{blocks}` → 身份／外貌／性格／她叫你什么（`derive/archive-view.ts`）。
    // 〔R54·G9 作废〕称呼的「档」**不再进提示词**：改前它取 `s11` 的 `profile.addressForm`（三路阈值判定的产出），
    // 判定已按 `team/DECISIONS-xinyun.md` #39 废止 ⇒ `addressForm` 只留在断面读数里。
    // 〔R56〕**称呼改「只给处境，不给词汇」**：改前这里把档案称呼词表＋默认档做成**候选清单**塞进提示词
    // （`addressCandidatesLineOf`）——那正是所有者否掉的「给词汇」。现在这一段由表达层渲**四句描述**
    // （关系／亲密档／情绪档／唯一约束），并进「她和他之间」那一段（`core/expression/address-frame.ts`）；
    // 本件不再拼任何称呼字面。
    const archiveView = archiveViewOf(turn.archive, expression.profile === undefined ? {} : { addressForm: expression.profile.addressForm });
    const personaText = renderArchiveMaterials(archiveView);
    // ── 〔R18〕表达层两段：先「她此刻」再「她和他之间」，拼好插进【二 她此刻的情绪】段的**开头** ────────────
    // 纪律（派单逐条）：① 两段里不许有数字／维度名（渲染器＋ `assertCleanSection` 各判一次）；
    // ② 静息时第二族的句子不出现（渲染器判；〔R56〕处境句例外）；③ 段名固定；④ **表达层抛错不阻断回复**：
    // 这里 catch，留空＋记 `expressionGap`。
    const expressionParts = expressionSectionsOrGap(emotionValues, options.expression, gaps);
    // 〔R19〕**本段只放这两段人话**：原「＋换行＋十维数字行」已按所有者裁定删掉（改前＝`两段 ＋ 十维数字行`）。
    // 表达层没拼出来（`text === ''`）⇒ 本段正文空（渲染器写「（本轮无）」），不再拿数字行顶。
    const emotionWithState = expressionParts.text;
    /* 〔TASK-PROMPT-LEGACY-RETIRE〕**没接统一调用层**（产品在没配置模型名/本机模型时就是这样）：
     * system 仍只有一个出处——分层正文（`options.systemPrompt`）过 `speechSystemOf` 那道契约；
     * 只是这次调用不走 `callModel`（没有 model/limits ⇒ 不落 prompt 记录、不套预算），与改前那条路的记录口径相同。
     * 旧四块 `assembleInferencePrompt` 已退役，不再有第二条系统的来路。 */
    if (options.prompts === undefined) {
        const layeredBody = options.systemPrompt?.trim() ?? '';
        if (layeredBody === '') {
            throw new Error('组话缺 system 正文：既没接统一调用层（prompts），也没给分层 system（systemPrompt）——不造默认提示词');
        }
        const sections = [
            judgeRulesSection(),
            ...(options.handoff === undefined ? [] : [handoffAskSection()]),
        ].filter((part) => part.trim() !== '');
        const nowText = options.now?.trim() ?? '';
        const system = [
            speechSystemOf(layeredBody, turn.constraint),
            ...sections,
            ...(nowText === '' ? [] : [nowText]),
        ].join('\n\n');
        const messages = [
            ...(options.contextPrompt?.trim() ? [{ role: 'user', content: options.contextPrompt }] : []),
            { role: 'user', content: turn.sentence },
            ...steerMessages,
        ];
        let finishReason = null;
        const deltaSink = options.onDelta === undefined ? null : handoffDeltaFilterOf(options.onDelta);
        const rawText = options.onDelta !== undefined && typeof llm.stream === 'function'
            ? await llm.stream({ system, messages, deadline, onFinishReason: (reason) => { finishReason = reason; } }, (piece) => { deltaSink?.push(piece); }, options.onReasoning)
            : await llm.complete({ system, messages, deadline, onFinishReason: (reason) => { finishReason = reason; } });
        deltaSink?.flush();
        const refusalReading = readRefusal({ finishReason });
        options.onPrompt?.(system);
        const delivered = await deliverHandoffOf(options.handoff, rawText);
        if (delivered.sent > 0)
            used.push('handoff');
        if (delivered.gap !== null)
            gaps.push(`handoff:${delivered.gap}`);
        const text = refusalReading.refused ? '' : guardLeak(delivered.line, system, gaps, used);
        if (refusalReading.refused)
            gaps.push(`refusal:${String(refusalReading.reason)}`);
        const request = { system, messages, deadline };
        return emit(facesOf({
            text, request, refusal: refusalReading.refused, silent: false, silenceReason: null, used, gaps, memorySource, memoryChars,
            ...(refusalReading.refused && refusalReading.copy !== null ? { refusalNotice: refusalReading.copy } : {}),
            ...expressionReadout(expressionParts), ...toolReadout(),
        }));
    }
    {
        // ★ U2：说话走统一调用层。材料按**八段**给（结构化），提示词由 `renderPrompt` 拼（含 §2 固定骨架与输出要求）。
        // 〔H105〕材料改由 `cycle-materials` 的两个出口给（第一轮只有固定部分；检索后多一份 ②）。
        // 〔H106〕密封：第一轮的材料**不含 `memory` 键**（`firstRoundMaterials` 结构上就没有这一格）；
        // 材料来源口同样密封——给了 `prompts.cache` 也在出口处把记忆段摘掉，不靠「调用点自己记得别给」。
        const fixedSections = {
            persona: personaText, emotion: emotionWithState, affection: renderDims(AFFECTION_DIMENSIONS, after), derived,
            expression: renderExpression(expression.profile), world: world ?? '', sentence: turn.sentence,
        };
        const fixedBase = firstRound
            ? firstRoundMaterials(fixedSections)
            : afterRetrievalMaterials(fixedSections, retrieved);
        // 〔R69〕自我认知一行：与「基本档案」同一个出处口径；空／缺 ⇒ 不加这一格（渲染器整块不出现）。
        const selfViewText = options.selfView?.trim() ?? '';
        const logText = options.log?.trim() ?? '';
        const materials = {
            ...fixedBase,
            ...(selfViewText === '' ? {} : { selfView: selfViewText }),
            // 〔日志块〕装配层组好的对话日志原样进记忆段最后一块（不给 ⇒ 与改前逐字相同）。
            ...(logText === '' ? {} : { log: logText }),
        };
        const source = firstRound
            ? sealedMaterialsSource(options.prompts.cache ?? fixedMaterials(materials))
            : fixedMaterials(materials);
        const renderedByRenderer = renderPrompt(source, 'speech', {
            model: options.prompts.model,
            ...(options.prompts.tier === undefined ? {} : { tier: options.prompts.tier }),
            ...(options.prompts.replyCapChars === undefined ? {} : { replyCapChars: options.prompts.replyCapChars }),
            userMessage: turn.sentence,
            // 〔R46〕`turn.constraint`（`ComposeReplyInput` 的**必填项**）在这条路上原先是**丢的**（只有旧路
            // `assembleInferencePrompt` 带着它）⇒ 提示词里没有「不要解释、不要旁白」，模型照写「（轻轻叹了口气）」
            // 又被 `kinds.ts:validateSpeech` 判「括号注释」⇒ `/turn` 500。这里把它交给渲染层当第 ④ 块（输出要求）。
            constraint: turn.constraint,
        });
        // 〔TASK-PROMPT-LEGACY-RETIRE·R5〕**system 的唯一出处在 `speechSystemOf`**：
        // - 产品：正文＝分层 system（`options.systemPrompt`），由同一道契约包上开头几行与第 ④ 块
        //   （改前这里直接整段替换 ⇒ 第 ④ 块的「不要旁白」被分层覆盖吞掉，正是 R3 要修的那类 bug）；
        // - 没接分层（仪器／旧调用方）：正文＝`renderPrompt` 的四块材料（它内部走同一个 `speechSystemOf`）。
        const layeredBody = options.systemPrompt?.trim() ?? '';
        const renderedBase = layeredBody === ''
            ? renderedByRenderer
            : { ...renderedByRenderer, system: speechSystemOf(layeredBody, turn.constraint) };
        // 〔每轮时间快照〕新路也带上：接在渲染产物的**最后一行**（同一位置口径：第 ④ 块之下）；
        // 不给／空 ⇒ 原样用 `renderedBase`（`renderPrompt` 返回冻结对象 ⇒ 给的时候另造一份，不改它的任何既有字段）。
        const nowText = options.now?.trim() ?? '';
        // 〔T2 收口·B3〕**判据段保留**（「推理 vs 编造」是说话规则，与检索怎么被触发无关）；
        // 〔DECISIONS #81〕找人那一段：通道接上才加（没接 ⇒ 一个字都不加）。
        // 检索旁路退役后这里不再有「要不要查记忆／查什么」那一段——查记忆只走 `memory.recall` 工具。
        const systemSections = [
            judgeRulesSection(),
            ...(options.handoff === undefined ? [] : [handoffAskSection()]),
        ].filter((part) => part.trim() !== '');
        const promptEnv = options.prompts;
        const renderedWithSections = systemSections.length === 0
            ? renderedBase
            : { ...renderedBase, system: [renderedBase.system, ...systemSections].join('\n\n') };
        const rendered = nowText === '' ? renderedWithSections : { ...renderedWithSections, system: `${renderedWithSections.system}\n${nowText}` };
        const messagesWithSteer = steerMessages.length === 0 ? rendered.messages : [...rendered.messages, ...steerMessages];
        const callOnce = (port) => callModel('speech', rendered, {
            llm: port, clock: promptEnv.clock, writer: promptEnv.writer, deadline,
            ...(steerMessages.length === 0 ? {} : { messages: messagesWithSteer }),
        });
        /* 〔T2 收口·B5〕步数到顶**且这一跳拿不出台词**（空串／台词校验不过）⇒ 不再带工具再要一次：
         * 工具路不能把她变成「这一轮没说话」；用尽的事实已经记进 gaps／读数（不静默）。 */
        const retryWithoutTools = async () => {
            gaps.push('empty-speech:retry-without-tools：最后一跳没有台词 ⇒ 不带工具再要一次（不许这一轮不说话）');
            return await callOnce(llmPort);
        };
        let call;
        try {
            call = await callOnce(llm);
        }
        catch (error) {
            if (toolState.exhaustedPending === null)
                throw error;
            call = await retryWithoutTools();
        }
        /* 〔2026-12-09 修〕**只要最后没台词就再要一次**：改前只在「工具步数用尽」时重问，
         * 实测她调了工具（成功）之后仍可能回来一个空串 ⇒ 这一轮一个字都不说（真机复现过两次）。 */
        if (call.text.trim() === '')
            call = await retryWithoutTools();
        // 〔留档〕最终 system 交给装配层做读数（只读、不写盘）。
        options.onPrompt?.(rendered.system);
        // 〔DECISIONS #81〕**找人**：所有出话路同一条口径——在这里送（没端口 ⇒ 原样，一个字都不动）。
        const delivered = await deliverHandoffOf(options.handoff, call.text);
        if (delivered.gap !== null)
            gaps.push(`handoff:${delivered.gap}`);
        const usedWithHandoff = delivered.sent > 0 ? [...used, 'handoff'] : used;
        const safeLine = guardLeak(delivered.line, rendered.system, gaps, usedWithHandoff);
        const request = { system: rendered.system, messages: messagesWithSteer, deadline };
        return emit(facesOf({ text: safeLine, request, refusal: false, silent: false, silenceReason: null, used: usedWithHandoff, gaps, memorySource, memoryChars, ...expressionReadout(expressionParts), ...toolReadout() }));
    }
}
/* ───────────── 〔R18〕表达层两段：拼装＋缺口（**抛错不阻断回复**） ───────────── */
/** 拼装结果的读数格（进 `ReplyComposition`；空文本也如实说「这回没进提示词」）。 */
function expressionReadout(parts) {
    return parts.gap.length === 0 ? { expressionPrompt: parts.text } : { expressionGap: Object.freeze(parts.gap), expressionPrompt: parts.text };
}
/**
 * **〔R18〕把表达层两段拼出来；出差错就留空并记缺口**（派单纪律 ④：表达层抛错不许阻断回复）。
 *
 * ```
 * 入口没给断面（连 restingLevels 都没给）      ⇒ 空串 ＋ expressionGap：未注入
 * 渲染器抛（缺某维静息值／非法值／文案带数字）    ⇒ 空串 ＋ expressionGap：<渲染器原文>
 * 拼成功（哪怕只有第一段）                    ⇒ text ＋ 无 gap
 * ```
 * 缺 `restingLevels` 的负控制见 `_tmp/r18/gaps.md`：这里**只 catch，不抛**。
 */
function expressionSectionsOrGap(levels, state, gaps) {
    const record = (why) => {
        const full = why.map((line) => `expressionGap：${line}`);
        // 同时进 `gaps`（`/turn` 的响应用它；机读字段 `expressionGap` 另给自验读）。
        for (const line of full)
            gaps.push(line);
        return { text: '', gap: full };
    };
    if (state === undefined)
        return record(['未注入表达层断面（restingLevels／prevLevels 未给）⇒「她此刻」「她和他之间」两段不出现；回复照常']);
    const extra = state.gaps ?? [];
    if (state.restingLevels === undefined) {
        return record(['缺 restingLevels（十维静息值）⇒ 渲染器不拿 0.5 顶、该段留空；回复照常', ...extra]);
    }
    try {
        const input = {
            levels: levels,
            restingLevels: state.restingLevels,
            ...(state.prevLevels === undefined ? {} : { prevLevels: state.prevLevels }),
            ...(state.deltas === undefined ? {} : { deltas: state.deltas }),
            ...(state.overridden === undefined ? {} : { overridden: state.overridden }),
            ...(state.affection === undefined ? {} : { affection: state.affection }),
            ...(state.truthDims === undefined ? {} : { truthDims: state.truthDims }),
            ...(state.addressFrame === undefined ? {} : { addressFrame: state.addressFrame }),
        };
        const sections = expressionSectionsOf(input);
        if (extra.length > 0)
            for (const line of extra)
                gaps.push(`expressionGap（入口读数）：${line}`);
        // 〔R22〕缺键／不在断面真值面的维：**不渲染**，读数里点名（进 `readings.reply.gaps`）。
        if (sections.skipped.length > 0) {
            gaps.push(`expressionSkipped：${sections.skipped.join('／')} 不在断面真值面（levels 没有真值）⇒ 不渲染，不补默认值`);
        }
        return { text: sections.text, gap: [] };
    }
    catch (error) {
        return record([`表达层渲染抛错：${error instanceof Error ? error.message : String(error)}（该段留空；回复照常）`, ...extra]);
    }
}
/**
 * 〔H106〕**密封的材料来源**：不论来源是谁（`prompts.cache` 或本件兜的材料），交给渲染器前把
 * `memory` 那一格（记忆三段／涌现／认知）**摘掉**——摘的是**材料对象**，不是渲染出来的字符串。
 * 只放过去七段状态断面；这一段是「一堵在出口处」的封条，不依赖任何调用点记得别给。
 */
function sealedMaterialsSource(source) {
    return {
        materials: (kind, ctx) => {
            const supplied = source.materials(kind, ctx);
            // 逐字段显式搬（不用 `{...supplied, memory: undefined}`：留一个 `memory: undefined` 的键也算占位）。
            return {
                persona: supplied.persona, emotion: supplied.emotion, affection: supplied.affection,
                derived: supplied.derived, expression: supplied.expression,
                world: supplied.world, sentence: supplied.sentence,
                // 〔R69〕自我认知那格**不是记忆**（结构上不属于「密封」摘掉的对象）：原样放行。
                ...(supplied.selfView === undefined ? {} : { selfView: supplied.selfView }),
            };
        },
    };
}
/* 〔H106〕`itemsOfBlock`／`speechMemoryOf` **已删**：它们只服务于「把读侧总装材料切成记忆三段塞进提示词」
   那条默认路，而那条路就是后门。表达层的记忆三段现在只有一处来源：`cycle-materials.ts:retrievedPromptMemoryOf`
   （她检索来的 ②）。删它们不是打补丁——是把**唯一入口**收掉，留着一份没人调的实现只会被再调起来。 */
/**
 * **〔H90·rw〕涌现材料的唯一取文本口**（两条提示词路都经它，禁两处各拼一遍）。
 * `null`／缺 ⇒ `undefined`（本轮没有这段材料）；空串 ⇒ **抛**（空串＝静默，与「空也要显式标记」相反）。
 */
export function materialEmergentOf(material) {
    const emergent = material?.emergent ?? null;
    if (emergent === null || emergent === undefined)
        return undefined;
    const text = emergent.trim();
    if (text === '')
        throw new Error('涌现材料是空串（空则显式写「（本轮无涌现）」，不静默）');
    return emergent;
}
/**
 * **〔H94·cw2〕认知材料的唯一取文本口**（两条提示词路都经它，禁两处各拼一遍）。
 * `null`／缺 ⇒ `undefined`（本轮没有这段材料，**不写「（无认知）」占位**）；空串 ⇒ **抛**（空串＝静默）。
 * 本件只**转交**：材料内容由 `core/cognition/material.ts` 产出（只读记忆、只给事实行）。
 */
export function materialCognitionOf(material) {
    const cognition = material?.cognition ?? null;
    if (cognition === null || cognition === undefined)
        return undefined;
    if (cognition.trim() === '')
        throw new Error('认知材料是空串（不给＝本轮没有这段材料，不写占位，也不静默）');
    return cognition;
}
//# sourceMappingURL=reply.js.map