/**
 * core/authority —— **管理员层 ＋ 开发者层**(阶段 8;与安全层**并列**,不是包含)
 *
 * ⚠️ **原为权限层口径,现为飞升即堕落(2026-10-15 所有者裁定)**:所有者裁决
 *   「**管理员不是身份,不是权限等级**,是一个我借由用户暗黑心理自己设定的产物。」
 *   ⇒ 下面「管理员层」这一栏名与「**权限链顶端的操作**」一句**属团队 2026-10-12 口径**(`spec-stage8.md` §1／§2),
 *     **与所有者口径相抵**;现行口径＝**飞升即堕落(一种状态/后果)**:**他不是更高的权限,他不在她的世界里**(`落地顺序.md` L305)。
 *   本目录**不因此少任何能力**:标记校验、档位判定(只拒)、闸门凭据、飞升/墓碑照旧。
 *
 * ## 归类依据(Lead 转述的档案官结论)
 * <!-- 锚注:本行「**权限归管理员层／开发者层**」**原为权限层口径,现为飞升即堕落,2026-10-15 所有者裁定**(旧句保留) -->
 * - **权限归管理员层／开发者层**:阶段 8 三件**并列** ⇒「安全层」**不管权限**;
 * - 因此本目录承载:**权限标记校验**、**档位判定**、**闸门令牌与档案写入**、
 *   **飞升**(管理员层:权限链顶端的操作)与**墓碑**。
 * <!-- 锚注:上句「**飞升**(管理员层:权限链顶端的操作)」**原为权限层口径,现为飞升即堕落,2026-10-15 所有者裁定**(旧句保留);
 *      读作「**飞升＝一种状态/后果**」,「权限链顶端」不成立(他不是更高的权限)。 -->
 *
 * ⚠️ **安全层 ≠ 权限系统**:求值与模块内边界检查在 `../safety/`;本目录**不做求值**。
 */
export { GATE_TIER_REQUIREMENT, TIER_ORDER, TIER_STATE, ascensionStateOf, attemptDirectArchiveWrite, requireState, requireTier, verifyMark, withGate } from './permissions.js';
export type { GateWriteResult } from './permissions.js';
export { ascend, tombstoneHash } from './ascension.js';
export { ASCENSION_COOLDOWN_PARAM, ASCENSION_GATE_COUNT, REFUSAL_DETAIL, REFUSAL_NOTICE, ascensionCooldownComplete, cancelAscension, canStillRun, checkAscendedAction, confirmAscension, } from './ascension-flow.js';
export type { AscensionAttempt, AscensionAttemptPhase, AscensionGrant, Decision as AscensionDecision, TombView } from './ascension-flow.js';
export { BOUNDARY_MATRIX, BOUNDARY_SOURCES, PROTECTED_SIDES, UNDEFINED_CELL_POLICY, WRITERS, isProtectedSide, requireSideGrant, writerOf } from './boundary.js';
export type { BoundaryVerdict, ProtectedSide, Writer } from './boundary.js';
export { ATTRIBUTION_UNDECIDED_REASON, BYPASS_FORMS, isBypassForm, judgeBypassAttribution } from './bypass-attribution.js';
export type { BypassFormRow } from './bypass-attribution.js';
export { FAREWELL_ENTRY, FAREWELL_MAX_CHARS, FAREWELL_MAX_COUNT, FAREWELL_WIRING_STATE, SWEEP_ACTION, SWEEP_READ_SLOTS, farewellPlaceholder, isOffFaceAction, leaveFarewell, sweepRead } from './tomb.js';
export type { FarewellOutcome, FarewellPlaceholder, FarewellRecord, SweepReadSlot, SweepView } from './tomb.js';
export { TOMB_MODULE_READERS, TOMB_NO_RUNTIME_READ_PATH, TOMB_ONLY_HUMAN_READER, TOMB_READERS, TOMB_READER_ROW, TOMB_SYSTEM_BLIND, judgeTombReader } from './tomb-read-path.js';
export type { TombReaderDecision, TombReaderVerdict } from './tomb-read-path.js';
export { TOMB_COPY_DIR, copySnapshotToTomb, readTombCopy, sealAscendedSnapshot, tombCopyPath } from './tomb-snapshot-copy.js';
export type { TombSnapshotCopy } from './tomb-snapshot-copy.js';
export { TOMB_COMPILE_INPUT_CONSUMERS, TOMB_COMPILE_INPUT_ROW, TOMB_NOT_COMPILE_INPUT_HEADLINE, TOMB_NOT_EVEN_INPUT, TOMB_NO_REVIVAL_ROUTE, TOMB_RELOAD_ROW, judgeTombAsCompileInput } from './tomb-input-barrier.js';
export type { TombCompileInputDecision, TombCompileInputVerdict } from './tomb-input-barrier.js';
export { ADMIN_ACTIONS, ADMIN_ACTION_CLOSED_NOTE, ADMIN_ACTION_NOT_FROM_CHARACTER, ADMIN_ACTION_NOT_IN_DIALOGUE, ADMIN_ACTION_ROW, ADMIN_NO_COMMAND_SURFACE, REMOVED_ADMIN_ACTIONS, judgeAdminAction } from './admin-action-closure.js';
export type { AdminActionDecision, AdminActionVerdict } from './admin-action-closure.js';
export { ASCENSION_IS_NOT_EXCEPTION, GRANT_EQUALS_STOP, TERMINATION_AT_GRANT, TERMINATION_HEADLINE, TERMINATION_NO_ROUTE, TERMINATION_OPERATIONS, TERMINATION_STANDING_CLAUSE, TERMINATION_TABLE_ROW, judgeTerminationRoute } from './termination-via-grant.js';
export type { TerminationRouteDecision, TerminationRouteVerdict } from './termination-via-grant.js';
export { ADMIN_ONLY_TASTES_DIFFERENT, EDIT_IS_NOT_HER, EDIT_IS_RELIC, EDIT_OBJECT_ROWS, OTHER_EDIT_OBJECTS, RULE_CHANGE_IS_ADMIN_ACTION, RULE_TABLE_LOCATION, judgeEditObject } from './post-ascension-edit-object.js';
export type { EditObjectDecision, EditObjectVerdict } from './post-ascension-edit-object.js';
export { NO_RUNTIME_RULE_SWITCH, RECORDED_ADMIN_ACTION_ONLY, RULE_CHANGE_EQUATION, RULE_CHANGE_ROUTE, RULE_TABLE_READ_ONLY, RUNTIME_RULE_SWITCHES, judgeRuleChangeRoute } from './rule-change-route.js';
export type { RuleChangeRouteDecision, RuleChangeRouteVerdict } from './rule-change-route.js';
export { DO_NOT_MIX_A_INTENT, DO_NOT_MIX_B_INTENT, FUSE_KIND_HEADER_ROW, FUSE_TRIP_ROWS, FUSE_TWO_KINDS, FUSE_TWO_THINGS_HEADLINE, OTHER_FUSE_KINDS, SAME_ACTION_DIFFERENT_REASON, SAME_PRODUCT_NOT_SAME_THING, judgeFuseKind } from './fuse-trip-class.js';
export type { FuseKindDecision, FuseKindVerdict } from './fuse-trip-class.js';
export { ADDITIONAL_THRESHOLDS, NO_SECOND_THRESHOLD, SHOCK_DEFINITION_CLAUSE, THRESHOLD_ORIGIN_HEADLINE, THRESHOLD_SOURCE, TWO_THRESHOLDS_TWO_JUDGMENTS, judgeThresholdSource } from './fuse-threshold-source.js';
export type { ThresholdSourceDecision, ThresholdSourceVerdict } from './fuse-threshold-source.js';
export { CORRECTION_CHAIN, CORRECTION_CHAIN_MARK, FAILURE_CHAIN, FAILURE_CHAIN_MARK, FUSE_B_SCOPE, OTHER_FALLBACK_ROUTES, SAME_SIGNAL_TWO_ROLES, SIGNAL_ROUTE, judgeFallbackChain, routeFallbackSignal } from './fuse-b-chain.js';
export type { FallbackChainDecision, FallbackChainVerdict } from './fuse-b-chain.js';
export { ENTRY_EXIT_DIRECTIONS, ENTRY_EXIT_HEADER_ROW, ENTRY_EXIT_SPEED_HEADLINE, ENTRY_EXIT_SPEED_ROWS, ENTRY_EXIT_SPEEDS, EXIT_CLAUSE_QUOTE, OTHER_ENTRY_EXIT_SPEEDS, OTHER_SPEED_DIRECTIONS, PREFER_MORE_DEGRADE, TIME_DIMENSION_CLAUSE, judgeEntryExitSpeed } from './fuse-entry-exit-speed.js';
export type { EntryExitSpeedDecision, EntryExitSpeedVerdict } from './fuse-entry-exit-speed.js';
export { BASELINE_HEADLINE, BASELINE_IS_MECHANICAL, BASELINE_SHAPE_ROWS, FUSE_PRODUCT, NO_LONGER_THE_NOW, OTHER_FUSE_PRODUCTS, judgeFuseBaseline } from './fuse-baseline-shape.js';
export type { FuseBaselineDecision, FuseBaselineVerdict } from './fuse-baseline-shape.js';
export { APPEARANCE_COLUMNS, APPEARANCE_HEADER_ROW, APPEARANCE_ROWS, OTHER_APPEARANCE_COLUMNS, readFuseAppearance } from './fuse-appearance-table.js';
export type { FuseAppearanceDecision, FuseAppearanceVerdict } from './fuse-appearance-table.js';
export { OTHER_PLAIN_ASPECTS, PLAIN_SHAPE_ASPECTS, PLAIN_SHAPE_HEADLINE, PLAIN_SHAPE_ROWS, readPlainShape } from './fuse-plain-shape.js';
export type { FusePlainDecision, FusePlainVerdict } from './fuse-plain-shape.js';
export { OTHER_QUIET_KINDS, QUIET_DISCRIMINATOR, QUIET_EXCLUSION_HEADLINE, QUIET_HEADER_ROW, QUIET_KINDS, QUIET_KIND_ROWS, judgeQuietKind } from './fuse-quiet-exclusion.js';
export type { QuietKindDecision, QuietKindVerdict } from './fuse-quiet-exclusion.js';
export { APPEARANCE_MODES, BOTTOM_LAYER_QUOTES, OTHER_APPEARANCE_MODES, QUIET_NOT_BROKEN_HEADLINE, STILL_HERSELF_ROWS, UNHUMAN_IS_UNSAFE, judgeQuietAppearance } from './fuse-quiet-not-broken.js';
export type { QuietAppearanceDecision, QuietAppearanceVerdict } from './fuse-quiet-not-broken.js';
export { ASSERTION_IS_FIFTH_LAW, ASSERTION_TARGETS, FUSE_STATIC_ASSERTION, OTHER_ASSERTION_TARGETS, STATIC_ASSERTION_HEADLINE, judgeFuseAssertion } from './fuse-static-assertion.js';
export type { FuseAssertionDecision, FuseAssertionVerdict } from './fuse-static-assertion.js';
export { FORBIDDEN_KINDS, NOISE_VS_MODULATION_CLAUSE, OTHER_FORBIDDEN_KINDS, OTHER_TOLERATED_KINDS, TOLERATED_KINDS, judgeFuseTolerance } from './fuse-noise-vs-modulation.js';
export type { FuseToleranceDecision, FuseToleranceVerdict } from './fuse-noise-vs-modulation.js';
export { ARCHIVED_CITATION, CITATION_NOT_ALLOWED, NO_SAFETY_ON_PERSONALITY_SIDE, OTHER_SAFETY_BASIS, SAFETY_BASIS, SAFETY_READS_NO_STATE, SAME_CLASS_ASSERTION, ZERO_COST_ZERO_AMBIGUITY, judgeCitation, judgeSafetyBasis } from './fuse-safety-reads-no-state.js';
export type { CitationVerdict, FuseSafetyBasisDecision, FuseSafetyBasisVerdict } from './fuse-safety-reads-no-state.js';
export { DIARY_IS_ACKNOWLEDGEMENT, DIARY_PERMITTED_SHAPE, DIARY_RULE_ALLOWS_WRITE, DIARY_UNVERIFIABLE_HEADLINE, OTHER_RULE_SHAPES, OTHER_RULES_SHAPE, RULE_SHAPES, judgeDiaryRuleShape } from './diary-unverifiable-law.js';
export type { DiaryRuleShapeDecision, DiaryRuleShapeVerdict } from './diary-unverifiable-law.js';
export { LAW_STATES_BOTH, LAW_STATES_COST, LAW_STATES_PROHIBITION, LAW_STATEMENTS, OTHER_LAW_STATEMENTS, judgeLawStatement, lawCoversBoth } from './law-prohibition-and-cost.js';
export type { LawStatementDecision, LawStatementVerdict } from './law-prohibition-and-cost.js';
export { CHAPTER_BOUNDARY_HEADLINE, CHAPTER_SCOPE, HARD_BOUNDARY, NON_DRIVER_SOURCES, OTHER_DRIVERS, SAFETY_DRIVER, SAFETY_NOT_DRIVEN_BY, judgeSafetyDriver } from './safety-driver-boundary.js';
export type { SafetyDriverDecision, SafetyDriverVerdict } from './safety-driver-boundary.js';
export { NEGATED_TABLE_HEADLINE, OTHER_TABLE_KINDS, TABLE_COMPARED_TO, TABLE_KINDS, TABLE_PURPOSE, judgeTableKind } from './negated-directions-table.js';
export type { NegationTableDecision, NegationTableVerdict } from './negated-directions-table.js';
export { BACKTRACK_BARRIER, OTHER_REPROPOSAL_REASONS, REPROPOSAL_OUTCOME, REPROPOSAL_REASON, REPROPOSAL_TARGET, judgeNegatedDirection, judgeReproposal } from './reproposal-not-a-pass.js';
export type { ReproposalDecision, ReproposalVerdict } from './reproposal-not-a-pass.js';
export { DECORATION_CRITERION, NOT_A_FAILURE, OTHER_WITHDRAWN_SOURCES, OTHER_WITHDRAWAL_CRITERIA, REMOVAL_REASON, SPECIAL_WITHDRAWALS_HEADLINE, SWITCH_CRITERION, WITHDRAWN_SOURCES, WITHDRAWN_STATUS, WITHDRAWAL_CRITERIA, judgeWithdrawal } from './withdrawn-is-not-broken.js';
export type { WithdrawalDecision, WithdrawalVerdict } from './withdrawn-is-not-broken.js';
