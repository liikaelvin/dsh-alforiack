/**
 * cli/ui-shell-world.ts —— PC 端壳的**世界·场景（S1b）读数块**（自 `cli/ui-shell.ts` 按职责分出；纯函数，无副作用）
 *
 * 拆分口径（`fix-lines`，400 行红线）：把 `ui-shell-session.json` 里 `world` 那一大块的**形状与文案**搬出来，
 * 壳只把**实跑出来的读数**（写档案／读回／确认落盘…）当参数传进来。返回对象与拆分前**逐键相同**（键序也相同）。
 * ⚠️ 「重启后仍读得回」的证据**不在这里**（见 `app/selfcheck/check-init-world.mjs` 的真重启子进程）。
 */
import type { WorldValidation } from '../core/compile/world.js';
/** 一条 HTTP 读数的**最小可读形状**（壳的 `get`／`post` 的返回）。 */
interface HttpReading {
    readonly status: number;
    readonly body: unknown;
}
/** 世界块所需的**全部**读数（都由壳跑出来，本文件不自己取数）。 */
export interface WorldViewInput {
    readonly natureTypes0: string;
    readonly civTypes0: string;
    /** 三条拒绝读数：**用例名由壳给**（本文件不改写它的措辞）。 */
    readonly refusals: readonly {
        readonly case: string;
        readonly validation: WorldValidation;
    }[];
    readonly complete: WorldValidation;
    readonly section: {
        readonly length: number;
    };
    readonly write: HttpReading;
    readonly refused: HttpReading;
    readonly refusedMissingCiv: HttpReading;
    readonly readBack: HttpReading;
    readonly readBackNature: string | undefined;
    readonly readBackCiv: string | undefined;
    readonly readBackDescription: string | undefined;
    readonly persistedAtConfirm: unknown;
    readonly reRead: HttpReading;
    readonly reReadResult: {
        readonly stored?: boolean;
        readonly source?: string;
        readonly world?: {
            readonly nature?: string;
            readonly civ?: string;
        };
    } | null;
    readonly echoAtConfirm: unknown;
}
/** `world` 块的形状（**只读契约**；壳的 stdout 与 `wiringGap` 判定要读其中几个键）。 */
export interface WorldView {
    readonly note: string;
    readonly requiredByOwner: string;
    readonly natureTypes: readonly string[];
    readonly civTypes: readonly string[];
    readonly combos: number;
    readonly descriptionOptional: boolean;
    readonly required: boolean;
    readonly sectionMarker: string;
    readonly sectionBytes: number;
    /** 三条拒绝读数（**形状＝`WorldValidation` 的子集**：`case` ＋ 原判定的四个字段；本文件不改写它的措辞）。 */
    readonly refusalWhenMissing: readonly {
        readonly case: string;
        readonly code: WorldValidation['code'];
        readonly missing: WorldValidation['missing'];
        readonly ok: WorldValidation['ok'];
        readonly message: WorldValidation['message'];
    }[];
    readonly acceptedWhenComplete: {
        readonly ok: boolean;
        readonly code: string | null;
    };
    readonly wiredIntoSession: boolean;
    readonly wiredHow: string;
    readonly selected: {
        readonly nature: string;
        readonly civ: string;
        readonly description: string;
    };
    readonly carry: {
        readonly writeStatus: number;
        readonly writeCode: string | null;
        readonly missingNature: {
            readonly status: number;
            readonly reason: string;
        };
        readonly missingCiv: {
            readonly status: number;
            readonly reason: string;
        };
    };
    readonly readBack: {
        readonly status: number;
        readonly stored: boolean;
        readonly nature: string | null;
        readonly civ: string | null;
        readonly description: string | null;
    };
    readonly persisted: {
        readonly atConfirm: unknown;
        readonly reReadAfterConfirm: {
            readonly status: number;
            readonly stored: boolean | null;
            readonly source: string | null;
            readonly nature: string | null;
            readonly civ: string | null;
        };
        readonly note: string;
    };
    readonly echoAtConfirm: unknown;
    readonly fingerprintUnaffected: boolean;
    readonly wiringGap: string;
}
/** `world` 块（**实跑读数** ＋ 形态；不参与任何计算、不改产物指纹）。 */
export declare function buildWorldView(input: WorldViewInput): WorldView;
export {};
