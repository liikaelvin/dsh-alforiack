/**
 * adapters/product-preferences.ts —— **产品自己的本机偏好**（声明同意／蒙版已看／模型配置）。
 *
 * ## 为什么要有它
 * 页面上的这几样原先只存在浏览器 `localStorage`：换个窗口、清一次 profile 就全没了，
 * 而「是否同意声明」「模型怎么配」属于**产品状态**，不是页面状态。这里落到产品目录：
 * `<cwd>/state/preferences.json`（成品里就是 `product/state/preferences.json`）。
 *
 * ## 边界
 * - 只存这几样；档案数据仍归档案目录，不往这里混。
 * - **apiKey 明文落盘**：与 DSH 凭据同级信任（本机单用户）；页面只回 `hasKey`，**不回吐 key**。
 * - 坏文件不抛：读不出来就当没配过（返回缺省），但**写入失败要抛**（不能假装存住了）。
 */
export interface ProductModelPrefs {
    /** 形如 `https://api.deepseek.com/v1`（不带 `/chat/completions`）。 */
    readonly baseUrl: string;
    readonly apiKey: string;
    readonly model: string;
    readonly reasoning: string;
}
export interface ProductPreferences {
    /** 〔用户体验改进计划〕加入后自动留对话样本（原话＋系统判断＋回复），只在本机。 */
    readonly experienceProgram?: boolean;
    readonly legal: boolean;
    readonly coachSeen: boolean;
    readonly model: ProductModelPrefs | null;
}
/** 偏好文件路径（`XINYUN_STATE_DIR` 可改目录；缺省 `<cwd>/state`）。 */
export declare function preferencesPath(): string;
/** 读偏好：缺文件／坏 JSON／形状不对 ⇒ 缺省（不抛：读不到不算故障）。 */
export declare function readPreferences(): ProductPreferences;
/**
 * 合并写偏好（只认 `legal`／`coachSeen`／`model` 三个键）。
 * `model` 传 `null` ＝ 清掉模型配置；不传该键 ＝ 不动。
 */
export declare function writePreferences(patch: unknown): ProductPreferences;
/** 给页面看的形状：**不回吐 apiKey 原文**，只说有没有。 */
export declare function preferencesForPage(prefs?: ProductPreferences): Record<string, unknown>;
/** 模型配置的「版本戳」：文件变了就重建议模型口（换 key 不用重启进程）。 */
export declare function preferencesStamp(): string;
