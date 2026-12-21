/**
 * core/protection —— **保护类机制**(阶段 8;安全层＝**机制的集合**,融合在各模块中)
 *
 * ⚠️ 这里**不是**"一个层":本目录只放**跨模块共用的保护件**(登记表 ＋ 次元壁);
 * 其余保护机制**留在各自模块**(熔断在世界／情绪侧、条文求值在 `../safety/`)。
 *
 * 出处:`team/spec-stage8.md` §1／§2.2;所有者口径:安全层＝机制的集合。
 */
export { PROTECTION_MECHANISMS, REGISTRY_FIELD_NOTE, REGISTRY_NOTE, SIDE_ASCENSION_STATE } from './registry.js';
export type { AscensionState, CallsModel, ProtectionMechanism, Side, SideAscensionState } from './registry.js';
export { GOD_BEHAVIOR_CLASSES, GOD_BEHAVIOR_CLASS_COUNT, GOD_BEHAVIOR_CRITERION, GOD_BEHAVIOR_SOURCES, matchGodBehaviorClasses, } from './god-behavior.js';
export type { GodBehaviorClass } from './god-behavior.js';
export { REFUSAL_CARRIER, REFUSAL_LEAK_SAMPLES, REFUSAL_ONE_SENTENCE, REFUSAL_SIGNAL_TEXT, REFUSAL_USER_TEXT, refusalSignalFrom, } from './refusal-visibility.js';
export type { RefusalDetails, RefusalNotice } from './refusal-visibility.js';
export { PROTECTED_FIELD_PREFIXES, ROLE_BOUNDARY_NOTE, ROLE_MODULE_DIRS, ROLE_SIDE_EXCLUDED_DIRS, isProtectedField, judgeRoleWrite, } from './role-boundary.js';
export type { RoleWriteVerdict } from './role-boundary.js';
export { FORBIDDEN_CALL_RE, FORBIDDEN_DECLARATION_RE, FORBIDDEN_INTERFACE_NAMES, NO_TERMINATION_NOTE, containsForbiddenName, findTerminationInterfaces, judgeNoTerminationInterface, } from './no-termination.js';
export type { ForbiddenInterfaceHit } from './no-termination.js';
export { FORBIDDEN_PATH_GAP_ID, FORBIDDEN_PATH_LIST_STATE, FORBIDDEN_PATH_POLICY, FORBIDDEN_PATH_REGISTRY, MECHANISM_SLOTS, judgeForbiddenPath, } from './forbidden-paths.js';
export type { ForbiddenPathDecision, ForbiddenPathSlot, MechanismSlot } from './forbidden-paths.js';
export { CHARACTER_FACE_KEYS, DETAIL_ECHO_RULE, DETAIL_KEYS, assertCharacterFaceClean, echoedDetails, foreignFaceKeys, } from './refusal-detail-seal.js';
export type { CharacterFace } from './refusal-detail-seal.js';
export { NO_ROUTE_OPERATION, NO_ROUTE_ROW, NO_ROUTE_RULE, judgeRemovalRoute } from './no-route-removal.js';
export type { NoRouteDecision } from './no-route-removal.js';
export { HIDDEN_BACKUP_ALLOWED_OPS, HIDDEN_BACKUP_AUDIT, HIDDEN_BACKUP_AUDIT_SOURCE, HIDDEN_BACKUP_CIPHER_RULE, HIDDEN_BACKUP_IS, HIDDEN_BACKUP_NORMAL_MODE, HIDDEN_BACKUP_PROPERTIES, HIDDEN_BACKUP_READ_MARKERS, HIDDEN_BACKUP_READ_OPS, isBackupReadOperation, judgeBackupAccess, } from './hidden-backup.js';
export type { BackupAccessDecision } from './hidden-backup.js';
export { DEATH_ARCHIVE_READ_PRECONDITION, DEATH_ARCHIVE_STOPPED_RULE, DEATH_RECORD_FIELDS, NOT_ASCENDED_STATE, foreignRecordFields, judgeDeathArchiveRead, } from './death-archive-read-gate.js';
export type { DeathArchiveReadDecision, DeathRecordField } from './death-archive-read-gate.js';
export { DIRECT_WRITE_PROHIBITIONS, ONLY_FALSIFIABLE_NOTE, PROHIBITION_ASSERTIONS, PROHIBITION_COUNT, WRITE_PATH_PROPERTIES, judgeDirectWrite, } from './direct-write-prohibitions.js';
export type { DirectWriteDecision, DirectWriteProhibition } from './direct-write-prohibitions.js';
export { ADMIN_CHANNEL, CHANNEL_ASSERTIONS, USER_WRITE_PATHS, WALL_HEADLINE, WALL_RESULTS_ASSET, WALL_SCOPE, judgeUserWrite, } from './user-write-channel.js';
export type { UserWritePath, UserWriteVerdict, WriteSide } from './user-write-channel.js';
export { COVERAGE_NOTE, COVERAGE_STATE, EXHAUSTIVE, KNOWN_WRITE_PATH_GUARDS, WRITE_PATH_ASSERTIONS, judgeWritePathCoverage, } from './write-path-coverage.js';
export type { WritePathProperty, WritePathVerdict } from './write-path-coverage.js';
export { NO_CONSUMER_NOTE, SAFETY_STATE_VARS, SAFE_RULES_EVALUATED_VAR, findSafetyVarReaders, judgeSafetyVarRead } from './safety-vars-no-consumer.js';
export type { SafetyVarReadDecision, SafetyVarReadVerdict } from './safety-vars-no-consumer.js';
export { BACKUP_READ_REQUIRED_TRAITS, FORBIDDEN_KEY_LOCATIONS, KEY_ISOLATION_NOTE, KEY_ISOLATION_QUOTES, KEY_ISOLATION_ROWS, NORMAL_MODE, NORMAL_MODE_DECRYPT_PATHS, judgeBackupReadOperation, judgeKeyPlacement, } from './key-isolation.js';
export type { KeyPlacementDecision, KeyPlacementVerdict } from './key-isolation.js';
export { BACKUP_READ_SUBJECT, DESTROY_AUTHORITY_NOTE, DESTROY_CROSS_LIMIT, DESTROY_IRREVERSIBLE, DESTROY_PAIR_NOTE, DESTROY_PAIR_ROWS, DESTROY_ROW, DESTROY_SUBJECT, judgeDiaryDestroy, } from './diary-destroy-authority.js';
export type { DestroyAuthorityDecision, DestroyAuthorityVerdict } from './diary-destroy-authority.js';
export { PROTECTION_MECHANISMS_SAFETY6 } from './registry.js';
export { EXPIRED_RULE_ROW, EXPLICIT_RULE_NOTE, EXPLICIT_RULE_PROPERTY, RECORDED_RULE_ENTRIES, RULE_ENTRY_DECLARATIVE, RULE_ENTRY_SHAPE, judgeRuleEntry, } from './explicit-rule-entry.js';
export type { RuleEntryVerdict } from './explicit-rule-entry.js';
export { HARDEST_PROPERTY_HEADLINE, JUDGMENT_NOT_STATE_FUNCTION, PREDICATE_INPUTS, STATE_BLIND_NOTE, STATE_BLIND_PROPERTY, judgeJudgmentInput, } from './state-blind-judgment.js';
export type { JudgmentInputVerdict } from './state-blind-judgment.js';
export { CONSEQUENCE_CLOSED_SET_NOTE, CONSEQUENCE_PROPERTY, VIOLATION_CONSEQUENCES, judgeViolationConsequence, } from './consequence-closure.js';
export type { ViolationConsequenceVerdict } from './consequence-closure.js';
export { PROTECTION_MECHANISMS_SAFETY7 } from './registry.js';
export { NOT_A_CHARACTER, OCCASION_ASCENSION, OCCASION_VIOLATION, OPENING_OCCASIONS, OTHER_OPENING_OCCASIONS, QUIET_RULE, SPEAKS_WHEN, judgeSafetyLayerSpeaks, } from './safety-layer-speaks.js';
export type { OpeningOccasion, SafetySpeaksVerdict, SpeaksDecision } from './safety-layer-speaks.js';
export { FILTER_GOD, FILTER_ROWS, FILTER_SAFETY, NOT_A_LAYER, OTHER_FILTERS, REASON_GOD, REASON_RULE, REASON_SAFETY, TWO_CONSTRAINTS, TWO_FILTERS, filterRowOf, judgeFilterReason, } from './two-filters.js';
export type { FilterReasonDecision, FilterReasonVerdict, TwoFilter } from './two-filters.js';
export { ASYMMETRY_RULE, LETTERS, LETTER_TO_HER, LETTER_TO_USER, OTHER_LETTERS, RECIPIENTS, judgeLetterRecipient, userLetterWording, } from './two-letters.js';
export type { LetterRecipient, LetterVerdict } from './two-letters.js';
