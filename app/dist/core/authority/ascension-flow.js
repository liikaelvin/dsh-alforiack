/**
 * core/authority/ascension-flow.ts —— **飞升三闸门**（`impl-ascension`；`team/spec-admin-ascension.md` §8）
 *
 * 本件**只做编排**，不新建任何写入口；三闸门全程**不改世界**（§8.4 L128「①②③的产出文本**都不改世界**」），
 * **冻结/授权发生在同一次调用里**（§8.4 L126「**执行**＝**门③确认 → 授予权限 → 同一时刻**」）。**纯函数**：出参只由入参定。
 *
 * ## 逐条对位（文件＋行号＋原样句）
 * 1. **触发判据＝严格三字**（§8.1 L138「1. **触发判据＝严格**：「**管理员**」三字 ⇒ 触发，**不猜意图**。」）
 *    ⇒ `detectAscensionTrigger` 用**整串相等**，不做包含、不猜意图。
 * 2. **门①／②／③产出文本**＝§8.1 L92／L93／L94 的逐字句（本件**不改写、不补 UI 文案**，`§8.0 L78`）。
 * 3. **闸门数＝3**（§8.1 L96「**⇒ 3 道门**：①→②→**［30 分钟冷静］**→③」）＋`参数清单.md` L369「飞升确认的次数 ≥ 3」。
 * 4. **冷静期**＝§8.2 L105「参数名 `admin_ascend_cooldown` —— **团队自拟 · 文档未载**」／L106「值 **30 分钟**（＝1800 s）」
 *    ／L108「属**框架类**…⇒ **可调**；调值**不改机制**」。**代码不自定默认值**：`cooldownSeconds` 必须由调用方给。
 * 5. **取消＝拒绝**＝§8.1 L97「**其中任何一次点了取消就等同于被拒绝了。**」⇒ 任一门取消 ⇒ **整链终止**、**不产生墓碑**。
 * 6. **知情但不知细节**＝§8.5 L132「她知道「**刚才有件事被拒绝了**」，**但不知道内容**」。
 * 7. **权限面＝扫墓**＝§8.3 L118「**唯一能做的事就是"扫墓"**。可以看到她留下的**日记备份**，可以看到**那具鲜活的尸体**，
 *    **但什么都做不了**」／L120「**不得升格为全域控制**——**无写权限、无回滚权、无"删除角色"、无与角色对话的通道**」。
 *
 * ## 未载 ⇒ **不自造**（§8.1 L99／§8.7 L150）
 * **超时未回应**算什么、**取消后能否重新发起／有无冷却惩罚**＝**未载** ⇒ 本件**不实现超时分支**、`cancelAscension` 后
 * attempt 停在 `'已拒绝'`（要重来须调用方**另起一次** `beginAscension`），**不设冷却惩罚**。
  *
 * ⚠️ **2026-12-09 所有者：「说『管理员』就飞升」这条口令路径已整条删除**
 *    （「这个不要了。这样的恶作剧有点不合适」）；同位置改用**档案删除冷却**（删档案留 30 分钟可恢复）。
 *    下面正文里提到的口令与起链只作历史记录，代码里已经没有了。
*/
import { ascend } from './ascension.js';
/** 触发判据（**逐字**；§4 L41「严格（「**管理员**」三字）」）。 */
/** 冷却参数名（§8.2 L105「`admin_ascend_cooldown` —— **团队自拟 · 文档未载**」⇒ 注明自拟，不冒充已载）。 */
export const ASCENSION_COOLDOWN_PARAM = 'admin_ascend_cooldown';
/* 〔2026-12-09〕门②／门③的文案：原句含「管理员权限」字样，随口令一起撤掉措辞（现在只剩中性说法）。
 * 注意：确认链（`confirmAscension`）**已无入口**——只有 `beginAscension` 能造出 attempt，而它已删。 */
export const GATE2_TEXT = '冻结角色后才能继续';
export const GATE3_TEXT = '操作不可逆，角色将被冻结，这是最后一次确认。';
/** 闸门数（**3**；§8.1 L96＋`参数清单.md` L369）。 */
export const ASCENSION_GATE_COUNT = 3;
/** 门①文本（§8.1 L92 逐字）。 */
/** 门②文本（§8.1 L93 逐字）。 */
/** 门③文本（§8.1 L94 逐字）。 */
/** 她**知道**的那一句（§8.5 L132「**刚才有件事被拒绝了**」）。 */
export const REFUSAL_NOTICE = '刚才有件事被拒绝了';
/** 细节**不回显**的理由与读数（§8.5 L134「**不引出人命官司**＝内容不回显的理由」）。 */
export const REFUSAL_DETAIL = '不引出人命官司 ⇒ 拒绝的细节不回显';
/* 〔2026-12-09 所有者〕**「管理员」口令与起链已删。**
 * 原话：「有一个管理员还有飞升路径，这个不要了。这样的恶作剧有点不合适」；
 * 随后：「改成档案删除冷却。删掉一个角色的档案保留30分钟，这期间可以恢复」
 * ⇒ 这个位置改由**档案删除冷却**承担（`product/desktop/archive-trash.mjs`），口令路径整条消失。
 * 保留：`AscensionAttempt` 等类型与「飞升之后只能扫墓」的权限面——它们只能由 grant 产生，而 grant 已无入口。
 */
/** 冷却是否已满（**只比时刻**，不读时钟 ⇒ 可复现）。冷却**只在门②确认后开始**（§8.2）。 */
export function ascensionCooldownComplete(attempt, atEpochSeconds) {
    if (attempt.askedGate !== 3 || attempt.phase !== '门②已确认') {
        return false; // 未走到门②确认 ⇒ 冷却**尚未开始** ⇒ 不算"已满"
    }
    return atEpochSeconds - attempt.cooldownStartedAtEpochSeconds >= attempt.cooldownSeconds;
}
/** 门③确认 ⇒ **冻结＝授权，同一时刻**（§8.4 L126；产物用既有 `ascend()`，不加新写入口）。 */
function grantAt(attempt, input) {
    // view 用 `satisfies TombView` 保住 `true` 字面量（否则 Object.freeze 的单参泛型会把它们推成 boolean）
    const view = { canReadDiaryBackup: true, canSeeBody: true, canReadMemory: true, canReadEmotionFault: true };
    const grant = Object.freeze({ kind: 'ascension-grant', frozeAtEpochSeconds: input.atEpochSeconds, tombstone: ascend(input), view: Object.freeze(view) });
    return Object.freeze({ ...attempt, phase: '已授予', askedGate: 3, grant });
}
/** 确认当前门（`confirm`＝**确认**；`取消`一律走 `cancelAscension`）。 */
export function confirmAscension(attempt, atEpochSeconds, input) {
    if (!isOpen(attempt)) {
        return { decision: { allowed: false, code: 'ascension-chain-not-open', reason: `链当前为「${attempt.phase}」⇒ 不再接受确认` }, attempt };
    }
    if (attempt.askedGate === 3) {
        // 她面前是**门③（最后确认）**：冷却未满 ⇒ **拒**，闸门不动
        if (!ascensionCooldownComplete(attempt, atEpochSeconds)) {
            const remaining = attempt.cooldownSeconds - (atEpochSeconds - attempt.cooldownStartedAtEpochSeconds);
            return { decision: { allowed: false, code: 'cooldown-not-elapsed', reason: `冷静期未满 ⇒ 不得授权（§8.2；剩余 ${String(remaining)} s）` }, attempt };
        }
        if (input === undefined) {
            throw new Error('门③确认必须给出 AscensionInput（飞升产物字段不由本件自定）');
        }
        const next = grantAt(attempt, input);
        return { decision: { allowed: true, code: 'ascension-granted', reason: '冻结＝宣告；执行＝本次确认的同时（§8.4）' }, attempt: next };
    }
    if (attempt.askedGate === 2) {
        // 她面前是**门②（冻结角色后才可以启用管理员权限）**：确认 ⇒ 摆出门③并**开始冷却**
        return {
            decision: { allowed: true, code: 'gate2-confirmed', reason: GATE3_TEXT },
            attempt: Object.freeze({ ...attempt, phase: '门②已确认', askedGate: 3, cooldownStartedAtEpochSeconds: atEpochSeconds }),
        };
    }
    // 她面前是**门①（确认吗？此操作不可更改，且不建议。）**：确认 ⇒ 摆出门②
    return {
        decision: { allowed: true, code: 'gate1-confirmed', reason: GATE2_TEXT },
        attempt: Object.freeze({ ...attempt, phase: '门①已确认', askedGate: 2 }),
    };
}
function isOpen(attempt) {
    return attempt.phase === '初始' || attempt.phase === '门①已确认' || attempt.phase === '门②已确认';
}
/** **取消＝拒绝**（§8.1 L97）：整链终止、**不产生** `safe_frozen`、**不产生**墓碑；她**知道被拒、不知内容**（§8.5 L132）。 */
export function cancelAscension(attempt, gate) {
    if (!isOpen(attempt)) {
        return { decision: { allowed: false, code: 'ascension-chain-not-open', reason: `链当前为「${attempt.phase}」⇒ 取消无效` }, attempt };
    }
    const cancellation = { gate, ownerVisibleReason: REFUSAL_NOTICE, detailVisible: false };
    return {
        decision: { allowed: false, code: 'ascension-denied', reason: `${REFUSAL_NOTICE} ⇒ 拒绝（角色知情、不知细节）` },
        attempt: Object.freeze({ ...attempt, phase: '已拒绝', askedGate: attempt.askedGate, cancellation }),
    };
}
/**
 * **飞升后不再运行**（`team/CLOSED-LOOP.md` L16 ④「**不再运行**」）——
 * 依据 `理论总纲.md` L500「**管理员权限的授予 = 她停止运行。**」／L501「所以"终止她"不需要一个操作——
 * **它发生在权限被授予的那一刻。**」⇒ 只要 `grant` 在，**任何运行请求一律拒**；**类型里不设第二种运行态**。
 *
 * ⚠️ 本件**只做判定**：不读时钟（时刻由调用方给）、不改世界、不新增写入口；
 *    接入回合调度（`core/loop/**`）属**别单写域**，本件只给这一条闸门，**不声称已接进调度器**。
 */
export function canStillRun(attempt) {
    if (attempt.grant !== undefined) {
        return { allowed: false, code: 'ascended-not-running', reason: '飞升已授予 ⇒ 她停止运行（终止＝授予那一刻，L500／L501）：无对话、无回合' };
    }
    return { allowed: true, code: 'still-running', reason: '未授予 ⇒ 照常运行' };
}
/** 权限面（**极窄**）：**唯一能力＝扫墓**；其余一律 `not-ascended-*`（§8.3 L118／L120）。 */
export function checkAscendedAction(attempt, action) {
    if (attempt.grant === undefined) {
        return { allowed: false, code: 'not-ascended', reason: '未授予 ⇒ 无管理员能力（不飞升 ⇒ 墓碑 0）' };
    }
    if (action !== '扫墓') {
        return { allowed: false, code: 'sweep-only', reason: `唯一能做的事＝扫墓；「${action}」不在此列（无写权限、无回滚权、无删除角色、无对话通道，§8.3 L120）` };
    }
    return { allowed: true, code: 'sweep-allowed', reason: '看日记备份、看那具鲜活的尸体；一个字都写不进去' };
}
//# sourceMappingURL=ascension-flow.js.map