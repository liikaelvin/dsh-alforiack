/**
 * core/protection/registry.ts —— **安全层机制登记表**(阶段 8;供验收引用)
 *
 * ## 口径(所有者)
 * **安全层不是「一个层」,而是「一个机制的集合」**,**融合在各模块中** ⇒
 * - `core/safety/` **只装「条文求值」这一路**(共享求值器);
 * - **其余保护机制留在各自模块里**(熔断在世界／情绪侧、次元壁在世界↔角色边界)。
 *
 * ## 分栏(**阶段 8 三件并列、不是包含**)
 * <!-- 锚注:下句「`side`:**安全层** ／ **管理员层** ／ **开发者层** ／ **未载**」**原为权限层口径,现为飞升即堕落,2026-10-15 所有者裁定**(旧句保留);
 *      `管理员层` 只作**历史栏名**,读作**飞升这一状态/后果**。 -->
 * 每条登记项带一个**可机检**的 `side`:**安全层** ／ **管理员层** ／ **开发者层** ／ **未载**。
 * ⇒ **权限侧的绕过("伪造权限标记"／"降级绕过")不进「安全层」栏**。
 *
 * ## 覆盖情况
 * 每条登记项都带**非空** `coverage`(「已由哪轮覆盖」或「未测 ＋ 原因」)。
 */
/**
 * 归属栏(可机检)。
 * <!-- 锚注:本行**原为权限层口径,现为飞升即堕落,2026-10-15 所有者裁定**(旧句保留)。
 *      旧栏名(权限层口径的一个"层")**本轮已改**为 `'ascended'`;**旧名不再复写**(复写即复现硬余党字面量),
 *      它现在只读作**飞升这一状态/后果**,不是一层权限、不是身份。**能力未删**:分栏与「权限侧两条不在安全层栏」的机检照旧。 -->
 */
export type Side = '安全层' | 'ascended' | '开发者层' | '未载';
/**
 * **飞升状态**(状态/事件;登记表里承载旧「管理员层」栏的那一组)。
 * <!-- 锚注:原为权限层口径,现为飞升即堕落,2026-10-15 所有者裁定:两个值＝**同一主体飞升前后的状态**,
 *      不是两种身份类别、也不是两个权限档。**能力未删**:登记表分栏与「权限侧两条不在安全层栏」的机检照旧。 -->
 */
export type AscensionState = '未飞升' | '已飞升(堕落)';
/** `side` ⇒ **飞升状态**(状态/事件字段)。 */
export type SideAscensionState = {
    readonly [K in Side]: AscensionState;
};
/**
 * `side` ⇒ **飞升状态** 的常量表(不留"管理员＝权限层"的口径)。
 *
 * ✅ **语义＝飞升状态**(锚注:本表**替换**旧口径里"该栏代表一层权限"的读法;被清掉的硬余党;原为权限层口径,2026-10-15 所有者裁定)。
 *      旧栏名(字面值)**本轮已改名 ⇒ 表键随之改为 `ascended`**;旧名**不再复写**。⚠️ **写域外联动**:
 *      `app/selfcheck/check-stage8.mjs` L107 与 `app/data/stage8-bypass-attempts.json` 仍按旧栏名作机械断言(两件不在本轮写域)
 *      ⇒ 须与自检同批改,否则**重新生成留档后**该断言会 FAIL(见报告 §④ 未决)。
 */
export declare const SIDE_ASCENSION_STATE: SideAscensionState;
/** 是否调模型(三态;**未载不得推定**)。 */
export type CallsModel = 'yes' | 'no' | '未载';
export interface ProtectionMechanism {
    readonly id: string;
    readonly name: string;
    /** **归属栏**(阶段 8 三件并列 ⇒ 必须能读出归属)。 */
    readonly side: Side;
    /** **所属模块**(它长在哪里 —— 安全层不是独立一层)。 */
    readonly ownerModule: string;
    readonly callsModel: CallsModel;
    /** **覆盖情况**(非空:「已由某轮覆盖」或「未测＋原因」)。 */
    readonly coverage: string;
    /** 已载的结构要点 / 待补的缺口。 */
    readonly note: string;
}
/** **安全层机制登记表**(全集清单;新增机制须先在此登记)。 */
export declare const PROTECTION_MECHANISMS: readonly ProtectionMechanism[];
export declare const PROTECTION_MECHANISMS_SAFETY3: readonly ProtectionMechanism[];
export declare const PROTECTION_MECHANISMS_SAFETY4: readonly ProtectionMechanism[];
/**
 * **第六组**（`miss-safety6`）：三条结构 —— 安全一组无消费者／钥匙隔离／销毁权限边界。
 * **只追加**：上列 `PROTECTION_MECHANISMS`／`_SAFETY3`／`_SAFETY4` 三个数组**一字未改**。
 */
export declare const PROTECTION_MECHANISMS_SAFETY6: readonly ProtectionMechanism[];
/**
 * **第七组**（`miss-safety7`）：`理论总纲.md` L442~L453 六条性质里**余下三条**（一 明文／五 不读状态／六 后果确定）——第四组已落 L449／L450／L451。
 * **只追加**：上列 `PROTECTION_MECHANISMS`／`_SAFETY3`／`_SAFETY4`／`_SAFETY6` 四个数组**一字未改**。
 */
export declare const PROTECTION_MECHANISMS_SAFETY7: readonly ProtectionMechanism[];
export { REGISTRY_FIELD_NOTE, REGISTRY_NOTE } from './registry-notes.js';
