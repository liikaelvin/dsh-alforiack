/**
 * cli/ui-shell-world.ts —— PC 端壳的**世界·场景（S1b）读数块**（自 `cli/ui-shell.ts` 按职责分出；纯函数，无副作用）
 *
 * 拆分口径（`fix-lines`，400 行红线）：把 `ui-shell-session.json` 里 `world` 那一大块的**形状与文案**搬出来，
 * 壳只把**实跑出来的读数**（写档案／读回／确认落盘…）当参数传进来。返回对象与拆分前**逐键相同**（键序也相同）。
 * ⚠️ 「重启后仍读得回」的证据**不在这里**（见 `app/selfcheck/check-init-world.mjs` 的真重启子进程）。
 */
import { WORLD_CIV_TYPES, WORLD_NATURE_TYPES, WORLD_REQUIRED_BY_OWNER } from '../core/compile/world.js';
/** `world` 块（**实跑读数** ＋ 形态；不参与任何计算、不改产物指纹）。 */
export function buildWorldView(input) {
    return {
        note: 'S1b 世界·场景：**两维各 4 类、强制必选、无默认值**（无兜底、不随机、不填空）；类型名逐字照抄（`team/spec-world-params.md` §1）',
        requiredByOwner: WORLD_REQUIRED_BY_OWNER,
        natureTypes: WORLD_NATURE_TYPES,
        civTypes: WORLD_CIV_TYPES,
        combos: WORLD_NATURE_TYPES.length * WORLD_CIV_TYPES.length,
        descriptionOptional: true,
        required: true,
        sectionMarker: 'data-dsh-world-section="1"',
        sectionBytes: input.section.length,
        refusalWhenMissing: input.refusals.map(({ case: caseName, validation: row }) => ({ case: caseName, code: row.code, missing: row.missing, ok: row.ok, message: row.message })),
        acceptedWhenComplete: { ok: input.complete.ok, code: input.complete.code },
        wiredIntoSession: true,
        wiredHow: '并入既有写档案输入（`POST /init/archive` 的**可选** `world`）⇒ 落 `InitSession.world`；**只加承载**（不加写入口、不新建状态文件、不改既有接口语义）',
        selected: { nature: input.natureTypes0, civ: input.civTypes0, description: '（PC 壳示例描述）' },
        carry: {
            writeStatus: input.write.status,
            writeCode: (input.write.body?.result?.world?.code ?? null),
            missingNature: { status: input.refused.status, reason: readRefusal(input.refused) },
            missingCiv: { status: input.refusedMissingCiv.status, reason: readRefusal(input.refusedMissingCiv) },
        },
        readBack: {
            status: input.readBack.status,
            stored: (input.readBackNature ?? null) !== null,
            nature: input.readBackNature ?? null,
            civ: input.readBackCiv ?? null,
            description: input.readBackDescription ?? null,
        },
        persisted: {
            atConfirm: input.persistedAtConfirm,
            reReadAfterConfirm: {
                status: input.reRead.status,
                stored: input.reReadResult?.stored ?? null,
                source: input.reReadResult?.source ?? null,
                nature: input.reReadResult?.world?.nature ?? null,
                civ: input.reReadResult?.world?.civ ?? null,
            },
            note: '⚠️ 本壳**同进程**再读⇒仍可能是内存会话（`source=session`）：**"重启后仍读得回"的证据不在这里**（见 `app/selfcheck/check-init-world.mjs` 判据 (h)）。',
        },
        echoAtConfirm: input.echoAtConfirm,
        fingerprintUnaffected: true,
        /** **改后如实收窄**（`wiringGap`）：`task-177` 起承载**两处**——进程内存 ＋ **既有 `statePath` 文件**。 */
        wiringGap: '世界两维**已落进既有承载**（会话 `InitSession.world` ＋ **既有 `statePath` 文件**：`POST /init/confirm` 落盘、重启后 `GET /init/world` 仍读得回）' + '；**仍明确不参与任何计算**（不进 `compileChain` 的输入、不改产物指纹、不进任何公式）——依据 `team/spec-world-params.md` §1 注：世界与那 29 项**只就"不共用字段"并列**；**若将来要让世界参与计算，须另裁**（本单不得擅自）。',
    };
}
/** 拒绝原因（服务端原话；**原样截 120 字符**，不自己编）。 */
const readRefusal = (row) => String(row.body?.reason ?? row.body?.error ?? '').slice(0, 120);
//# sourceMappingURL=ui-shell-world.js.map