/** 节名所在行（L540）。 */
export const TIME_PERCEPTION_ASSET_SECTION = '## 6.3 时间感知三层';
/** 三层表真值（L544／L545／L546，逐行整行）。 */
export const TIME_PERCEPTION_ASSET_ROWS = [
    { layer: '休眠感知', source: 'L544', trigger: '会话开始时', injects: '上次休眠时间 + 休眠时长', quote: '| **休眠感知** | 会话开始时 | 上次休眠时间 + 休眠时长 |' },
    { layer: '心跳节律', source: 'L545', trigger: '每次模型调用前(步)', injects: '当前时间 + 会话开始时间 + 距上次心跳', quote: '| **心跳节律** | **每次模型调用前(步)** | 当前时间 + 会话开始时间 + 距上次心跳 |' },
    { layer: '生命周期锚定', source: 'L546', trigger: '会话切换时', injects: '记录休眠时间戳', quote: '| **生命周期锚定** | 会话切换时 | 记录休眠时间戳 |' },
];
/** 步锚真值：L552 整行 ＋ 它指向的层名。 */
export const TIME_PERCEPTION_ASSET_STEP_QUOTE = '> **时基写清:**这里的 `心跳节律` 触发在**步**上(一次模型调用),';
export const TIME_PERCEPTION_ASSET_STEP_LAYER = '心跳节律';
export const TIME_PERCEPTION_LAYER_COUNT = TIME_PERCEPTION_ASSET_ROWS.length;
export const STEP_ANCHORED_LAYER = TIME_PERCEPTION_ASSET_STEP_LAYER;
export const STEP_ANCHOR_QUOTE = TIME_PERCEPTION_ASSET_STEP_QUOTE;
/** 三层名册（L544–L546 逐行;`layer` 去掉表里的 `**`,引文 `quote` 保留整行原样）。 */
export const TIME_PERCEPTION_LAYERS = [
    { layer: '休眠感知', trigger: '会话开始时', injects: '上次休眠时间 + 休眠时长', source: 'L544', quote: '| **休眠感知** | 会话开始时 | 上次休眠时间 + 休眠时长 |' },
    { layer: '心跳节律', trigger: '每次模型调用前(步)', injects: '当前时间 + 会话开始时间 + 距上次心跳', source: 'L545', quote: '| **心跳节律** | **每次模型调用前(步)** | 当前时间 + 会话开始时间 + 距上次心跳 |' },
    { layer: '生命周期锚定', trigger: '会话切换时', injects: '记录休眠时间戳', source: 'L546', quote: '| **生命周期锚定** | 会话切换时 | 记录休眠时间戳 |' },
];
export function timePerceptionViolations(rows = TIME_PERCEPTION_LAYERS) {
    const out = [];
    if (rows.length !== TIME_PERCEPTION_LAYER_COUNT)
        out.push(`时间感知三层应为恰 ${String(TIME_PERCEPTION_LAYER_COUNT)} 层(世界系统.md L544–L546),收到 ${String(rows.length)}`);
    const names = TIME_PERCEPTION_ASSET_ROWS.map((row) => row.layer).join('／');
    if (rows.map((row) => row.layer).join('／') !== names)
        out.push(`层名或次序与资产逐行不符:应为 ${names}`);
    rows.forEach((row, i) => {
        const truth = TIME_PERCEPTION_ASSET_ROWS[i];
        if (truth === undefined)
            return;
        if (row.source !== truth.source)
            out.push(`第 ${String(i + 1)} 层资产行号应为 ${truth.source}(trace 断开),收到「${row.source}」`);
        if (row.quote !== truth.quote)
            out.push(`第 ${String(i + 1)} 层引文与资产 ${truth.source} 整行不全等(不逐字包含本行:层名／触发时机／注入内容)`);
        if (row.trigger !== truth.trigger || row.injects !== truth.injects)
            out.push(`第 ${String(i + 1)} 层触发时机／注入内容与资产 ${truth.source} 表列不符:应为「${truth.trigger}」／「${truth.injects}」`);
        const cross = TIME_PERCEPTION_ASSET_ROWS.filter((base, j) => j !== i && row.quote.includes(base.quote));
        if (cross.length > 0)
            out.push(`第 ${String(i + 1)} 层引文跨行(含「${cross[0].layer}」整行原文):引文必须是单行连续原文,不拼接`);
    });
    const step = rows.filter((row) => row.quote.includes('步'));
    if (step.length !== 1)
        out.push(`挂在「步」上的层应恰 1 层(世界系统.md L552),收到 ${String(step.length)}`);
    else if (step[0].layer !== STEP_ANCHORED_LAYER)
        out.push(`挂在「步」上的应是「${STEP_ANCHORED_LAYER}」(L552),收到「${step[0].layer}」`);
    return out;
}
export function assertTimePerceptionLayers(rows = TIME_PERCEPTION_LAYERS) {
    const violations = timePerceptionViolations(rows);
    if (violations.length > 0)
        throw new Error(violations.join('；'));
}
export function layerByTrigger(trigger, rows = TIME_PERCEPTION_LAYERS) {
    const hit = rows.filter((row) => row.trigger === trigger);
    if (hit.length === 0)
        throw new Error(`时间感知三层里没有触发时机「${trigger}」这一层(世界系统.md L544–L546)`);
    if (hit.length > 1)
        throw new Error(`触发时机「${trigger}」重复登记:每层只在表里出现一次`);
    return hit[0];
}
//# sourceMappingURL=time-perception-layers.js.map