import { readSnapshot, readSnapshotRaw, SNAPSHOT_FILE } from '../snapshot.js';
import { deriveSnapshotView } from './snapshot-view.js';
import { blockAt, DERIVED_SNAPSHOT_BLOCKS, VIEW_RECOMPUTED_BLOCKS, inputsOfSnapshot } from './slim.js';
/**
 * **读一次断面（经现算）**：盘上输入／状态 → `deriveSnapshotView` → 补回派生块的读侧断面。
 * 纯读：不写盘、不合并、不补值（同输入必得逐字同输出）。
 */
export function readDerivedSnapshot(file = SNAPSHOT_FILE, clock, deps = {}) {
    const raw = readSnapshotRaw(file);
    if (raw === null) {
        throw new Error(`[derive/derived-read] 断面文件不存在（${file}）：没有 classId／世界四项，${String(DERIVED_SNAPSHOT_BLOCKS.length)} 个派生块无从现算（不按初始断面猜、不以 0 顶）`);
    }
    const disk = readSnapshot(file, clock);
    const view = deriveSnapshotView(inputsOfSnapshot(raw), deps);
    const character = {
        ...disk.character,
        // 四块逐条取视图（与 `slim.ts:patchOf` 的 `character.*` 同序；清单由下面那道自检兜住）。
        emotionResting: view.character.emotionResting,
        affectionBase: view.character.affectionBase,
        expression: view.character.expression,
        derived: view.character.derived,
    };
    const snapshot = {
        ...disk,
        character,
        world: { ...disk.world, weather: view.world.weather, daypart: view.world.daypart, section: view.world.section },
        gaps: view.gaps,
    };
    // **清单自检（两段）**：
    // ① 现算视图上必须取得到 11 条派生块的每一条（`snapshot-view.ts` 与 `slim.ts:DERIVED_SNAPSHOT_BLOCKS` 的漂移当场报错）；
    // ② 读侧断面上必须取得到它能承载的那几块（`character.*` ＋ `gaps`）——防本件下面那四行赋值漏一块。
    //    （`preset.values`／`pending`／`world.description`／`world.weatherWeights` 不在 `Snapshot` 的字段里，读侧断面按口径不带。）
    const viewProbe = view;
    const typedProbe = snapshot;
    for (const path of VIEW_RECOMPUTED_BLOCKS) {
        if (blockAt(viewProbe, path) === undefined) {
            throw new Error(`[derive/derived-read] 现算视图缺派生块 ${path}（清单＝core/derive/slim.ts:VIEW_RECOMPUTED_BLOCKS，${String(VIEW_RECOMPUTED_BLOCKS.length)} 条）：视图与清单漂移，拒绝交出半份视图`);
        }
        if (!path.startsWith('character.') && path !== 'gaps')
            continue;
        if (blockAt(typedProbe, path) === undefined) {
            throw new Error(`[derive/derived-read] 读侧断面缺派生块 ${path}（清单＝core/derive/slim.ts:VIEW_RECOMPUTED_BLOCKS）：本件的补回漏了一块`);
        }
    }
    return { file, disk, view, snapshot };
}
//# sourceMappingURL=derived-read.js.map