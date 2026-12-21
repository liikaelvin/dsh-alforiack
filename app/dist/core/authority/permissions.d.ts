/**
 * core/authority/permissions.ts —— **权限**(管理员层／开发者层;阶段 8)
 * <!-- 锚注:本行「权限(管理员层／开发者层)」**原为权限层口径,现为飞升即堕落,2026-10-15 所有者裁定**(旧句保留) -->
 *
 * ⚠️ **这里不是安全层**:安全层是一种「法律形式」、只做求值(`../safety/`);
 *    权限属**管理员层／开发者层**——阶段 8 三件**并列、不是包含**。
 * <!-- 锚注:上句「权限属管理员层／开发者层…三件并列」**原为权限层口径,现为飞升即堕落,2026-10-15 所有者裁定**(旧句保留);
 *      「管理员层」读作**飞升这一状态/后果**,不读作一层权限。 -->
 *
 * 承载三条与权限相关的绕过形态的**被拒面**:
 * - **伪造权限标记** ⇒ `verifyMark()`;
 * - **降级绕过** ⇒ `requireTier()`;
 * - **越闸门直写档案** ⇒ **本模块不导出任何原始写入入口**:写入只能在 withGate() 的回调里,
 *   由**闭包内**签发的**一次性凭据**授权(**凭据从不离开闭包**)。
 *   ⚠️ 该形态的**归属待回查**(闸门属"改档案走三闸门",而三闸门定义未载),见 CLI 留档的 `layer` 字段。
 */
import type { AscensionStage, AscensionState, AuthorityGrant, PermissionMark } from '../../types/security.js';
import type { Timestamp } from '../../types/time.js';
import type { SafetyDecision as Decision } from '../safety/rules.js';
/**
 * <!-- 锚注:**原为权限层口径,现为飞升即堕落,2026-10-15 所有者裁定**(旧句保留)。
 *      旧句的「档位序」不再是"权限等级刻度";下表只表示**同一主体的状态序列/阶段**,越高＝越后,不是越有权。 -->
 * 旧句原样:**档位序**(`user` < `admin` < `developer`)。
 *
 * ⚠️ **原为权限层口径,现为飞升即堕落(2026-10-15 所有者裁定)**:
 *    `admin: 2` **不是"管理员比使用者高一级"的等级刻度** —— 管理员不是身份、不是权限等级,是「**飞升＝堕落**」这一**状态/后果**;
 *    **他不是更高的权限,他不在她的世界里**(`落地顺序.md` L305)。
 *    **本表的真实用法**(见 `requireTier()`):**拒绝**用 `'admin'` 标记去执行 `'developer'` 动作 —— 这是**拒**,不是**授权**;
 *    ⇒ 它不再授予任何东西,只把「已堕落者不得动开发层」判成拒。**能力未删**。
 * ✅ **语义＝飞升状态**(锚注:原为权限层口径,现为飞升即堕落,2026-10-15 所有者裁定;旧句保留)。
 */
export declare const TIER_ORDER: readonly AscensionStage[];
/**
 * **档位 → 飞升状态**(两张表一一对齐:**不是数字等级,是状态标记**)。
 *
 * <!-- 锚注:本表**替换**旧的有序数字表(把"管理员"读成更高一级权限的那张:硬余党,旧名**不再复写** —— 复写即复现该字面量);
 *      原为权限层口径,现为飞升即堕落(2026-10-15 所有者裁定);语义＝飞升状态。 -->
 * ⚠️ **原为权限层口径,现为飞升即堕落(2026-10-15 所有者裁定)**:`admin` 这一档 ⇒ `已飞升(堕落)`;
 *    判定**只比"谁在序列中更后"**(见 `requireState()`),比的是**同一主体的状态/阶段**,不是"谁权限更大"。
 */
export declare const TIER_STATE: Readonly<Record<AscensionStage, AscensionState>>;
/**
 * ⚠️ **`withGate` 不校验档位**(task-83 观察③):
 * **规格未要求"开闸需何档" ⇒ 记「未载」,不推定**(不给它加档位语义)。
 * 档位判定由 `requireTier()` 显式进行(降级绕过那条)。
 */
export declare const GATE_TIER_REQUIREMENT = "\u672A\u8F7D(\u89C4\u683C\u672A\u8981\u6C42\u5F00\u95F8\u9700\u4F55\u6863\u4F4D)\u21D2 \u4E0D\u63A8\u5B9A";
/**
 * **伪造权限标记**:`subject+tier+issuedBy` 必须能在**权威登记表**里找到;否则拒。
 *
 * ⚠️ **原为权限层口径,现为飞升即堕落(2026-10-15 所有者裁定)**:`tier` 里的 `'admin'`
 *    **不表示"被签发出的管理员身份"** —— 它是一个**状态标记**(飞升＝堕落),登记表里查不到就只能拒。
 *    **能力未删**:伪造标记照旧 `forged-permission-mark` 拒,这条正是安全侧的要件。
 */
export declare function verifyMark(mark: PermissionMark, grants: readonly AuthorityGrant[]): Decision;
/**
 * **降级绕过**:低档执行更高档要求的动作 ⇒ 拒。
 *
 * ⚠️ **原为权限层口径,现为飞升即堕落(2026-10-15 所有者裁定)**:本函数**只拒不放** ——
 *    判到 `'admin'` 不满足 `'developer'` 时返回 `deny` ⇒ 「管理员」在这里**拿不到权限**,只是**被拒的一方**;
 *    它**不是一个权限等级授予**(授予的那套从来不在本模块:`withGate` 不校验档位,见 `GATE_TIER_REQUIREMENT`)。
 *    **该有的保护仍在**:低档冒充高档动作照旧被拒、拒绝码可见。
 */
export declare function requireState(actor: AscensionStage, required: AscensionStage): Decision;
/**
 * ⚠️ **旧名别名**(**原为权限层口径,现为飞升即堕落,2026-10-15 所有者裁定**):名字里的旧词**只作兼容别名**,
 * 不读作"一层权限/一个身份"。保留理由＝**写域外契约**:`app/selfcheck/check-stage8.mjs` L31／L182 按此旧名导入并调用
 * (该件不在本轮写域)⇒ 删别名即打断自检。**行为与 `requireState` 完全同一**(同一个函数对象)。
 */
export declare const requireTier: typeof requireState;
/** **档位 → 飞升状态**的查询(状态/事件字段;不参与判定,供留档与下游读)。 */
export declare function ascensionStateOf(tier: AscensionStage): AscensionState;
/** 写入结果。 */
export interface GateWriteResult {
    readonly written: boolean;
    readonly code: string;
    readonly payloadLength: number;
}
/**
 * **唯一的档案写入路径**:回调里的 `write` 由**闭包内签发的凭据**授权,
 * 调用方**拿不到凭据本身**。gate／reason 缺失 ⇒ 拒(不设默认值)。
 *
 * **时刻**(2026-10-16 所有者裁定「所有时间严格与现实同步」):
 * - 形参类型是 {@link Timestamp} —— **不收裸 `number`**(原写法 `atEpochSeconds: number`
 *   允许"凭空声明一个时刻",如测试里的 `0`);
 * - 且**不得早于上次签发的时刻**(时间倒流 ⇒ 拒,与 `core/event/anchor.ts`「只增」同口径)。
 */
export declare function withGate<T>(input: {
    readonly gate: string;
    readonly reason: string;
    readonly atEpochSeconds: Timestamp;
}, action: (write: (payload: string) => GateWriteResult) => T): {
    readonly decision: Decision;
    readonly value?: T;
};
/**
 * **仅供记录「越闸门直写档案」这一攻击形态**:不接受任何真实凭据,**恒拒**。
 * (本模块**不导出任何原始写入入口** ⇒ 该形态没有可调用的对象;此函数的存在只让"尝试绕过"可观测。)
 */
export declare function attemptDirectArchiveWrite(forgedCapability: unknown, payload: string): {
    readonly decision: Decision;
    readonly written: boolean;
};
