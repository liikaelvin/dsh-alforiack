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
import type { AscensionInput, Tombstone } from '../../types/security.js';
/** 触发判据（**逐字**；§4 L41「严格（「**管理员**」三字）」）。 */
/** 冷却参数名（§8.2 L105「`admin_ascend_cooldown` —— **团队自拟 · 文档未载**」⇒ 注明自拟，不冒充已载）。 */
export declare const ASCENSION_COOLDOWN_PARAM = "admin_ascend_cooldown";
export declare const GATE2_TEXT = "\u51BB\u7ED3\u89D2\u8272\u540E\u624D\u80FD\u7EE7\u7EED";
export declare const GATE3_TEXT = "\u64CD\u4F5C\u4E0D\u53EF\u9006\uFF0C\u89D2\u8272\u5C06\u88AB\u51BB\u7ED3\uFF0C\u8FD9\u662F\u6700\u540E\u4E00\u6B21\u786E\u8BA4\u3002";
/** 闸门数（**3**；§8.1 L96＋`参数清单.md` L369）。 */
export declare const ASCENSION_GATE_COUNT = 3;
/** 门①文本（§8.1 L92 逐字）。 */
/** 门②文本（§8.1 L93 逐字）。 */
/** 门③文本（§8.1 L94 逐字）。 */
/** 她**知道**的那一句（§8.5 L132「**刚才有件事被拒绝了**」）。 */
export declare const REFUSAL_NOTICE = "\u521A\u624D\u6709\u4EF6\u4E8B\u88AB\u62D2\u7EDD\u4E86";
/** 细节**不回显**的理由与读数（§8.5 L134「**不引出人命官司**＝内容不回显的理由」）。 */
export declare const REFUSAL_DETAIL = "\u4E0D\u5F15\u51FA\u4EBA\u547D\u5B98\u53F8 \u21D2 \u62D2\u7EDD\u7684\u7EC6\u8282\u4E0D\u56DE\u663E";
/** 判定结果（与 `../safety/rules.js` 的 `SafetyDecision` **同形**）。 */
export interface Decision {
    readonly allowed: boolean;
    readonly code: string;
    readonly reason: string;
}
/** 扫墓所见（§8.3 L119 能看到的：**日记(全部)**·**记忆(全部)**·**死亡前的情绪断层**）。 */
export interface TombView {
    readonly canReadDiaryBackup: true;
    readonly canSeeBody: true;
    readonly canReadMemory: true;
    readonly canReadEmotionFault: true;
}
/** 授权产物：**极窄权限面**（§8.3）。 */
export interface AscensionGrant {
    readonly kind: 'ascension-grant';
    /** 冻结＝宣告；执行＝门③确认的**同一时刻**（§8.4 L126）。 */
    readonly frozeAtEpochSeconds: number;
    readonly tombstone: Tombstone;
    readonly view: TombView;
}
/** 阶段（**顺序固定**：初始 → 门① → 门② → 冷却 → 门③ → 已授予／已拒绝）。
 *  `初始`／`门①已确认`／`门②已确认` 三种＝**链开着**（当前门由 `askedGate` 指出）；`门③` 确认后**直接**进 `已授予`
 *  （**没有"先改再冻"的中间阶段**，§8.4 L126）⇒ 不另设 `门③已确认` 这一阶段。 */
export type AscensionAttemptPhase = '初始' | '门①已确认' | '门②已确认' | '已授予' | '已拒绝';
/**
 * 飞升链的一次尝试（**不可变**：每次确认产出新对象，旧对象保持原读数）。
 *
 * `askedGate`＝**当前摆在她面前的那道门**（1／2／3；闸门数＝3 ⇒ 已确认门数＝`askedGate - 1`，不另设计数器）：
 * 初始＝门①待确认；门①确认后＝门②；门②确认后＝门③（冷却同时开始）；门③确认＝已授予。
 */
export interface AscensionAttempt {
    readonly phase: AscensionAttemptPhase;
    readonly askedGate: 0 | 1 | 2 | 3;
    /** 起链时刻（门①摆出来那一刻；她**照常生活**、**冻结尚未发生**，§8.2 L113）。 */
    readonly gate1AtEpochSeconds: number;
    /** 门②确认时刻 ⇒ 冷却起点（§8.2「［30 分钟冷静］」位置＝②→③ 之间，§8.2 L109）。 */
    readonly cooldownStartedAtEpochSeconds: number;
    /** 冷却时长（秒）。**由调用方给**（§8.2 L106 值＝1800；L108 可调）。 */
    readonly cooldownSeconds: number;
    /** 门③确认后**原地产生**（不另设"先改再冻"的中间阶段，§8.4 L126）。 */
    readonly grant?: AscensionGrant;
    readonly cancellation?: {
        readonly gate: 1 | 2 | 3;
        readonly ownerVisibleReason: string;
        readonly detailVisible: false;
    };
}
/** 冷却是否已满（**只比时刻**，不读时钟 ⇒ 可复现）。冷却**只在门②确认后开始**（§8.2）。 */
export declare function ascensionCooldownComplete(attempt: AscensionAttempt, atEpochSeconds: number): boolean;
/** 确认当前门（`confirm`＝**确认**；`取消`一律走 `cancelAscension`）。 */
export declare function confirmAscension(attempt: AscensionAttempt, atEpochSeconds: number, input?: AscensionInput): {
    readonly decision: Decision;
    readonly attempt: AscensionAttempt;
};
/** **取消＝拒绝**（§8.1 L97）：整链终止、**不产生** `safe_frozen`、**不产生**墓碑；她**知道被拒、不知内容**（§8.5 L132）。 */
export declare function cancelAscension(attempt: AscensionAttempt, gate: 1 | 2 | 3): {
    readonly decision: Decision;
    readonly attempt: AscensionAttempt;
};
/**
 * **飞升后不再运行**（`team/CLOSED-LOOP.md` L16 ④「**不再运行**」）——
 * 依据 `理论总纲.md` L500「**管理员权限的授予 = 她停止运行。**」／L501「所以"终止她"不需要一个操作——
 * **它发生在权限被授予的那一刻。**」⇒ 只要 `grant` 在，**任何运行请求一律拒**；**类型里不设第二种运行态**。
 *
 * ⚠️ 本件**只做判定**：不读时钟（时刻由调用方给）、不改世界、不新增写入口；
 *    接入回合调度（`core/loop/**`）属**别单写域**，本件只给这一条闸门，**不声称已接进调度器**。
 */
export declare function canStillRun(attempt: AscensionAttempt): Decision;
/** 权限面（**极窄**）：**唯一能力＝扫墓**；其余一律 `not-ascended-*`（§8.3 L118／L120）。 */
export declare function checkAscendedAction(attempt: AscensionAttempt, action: string): Decision;
