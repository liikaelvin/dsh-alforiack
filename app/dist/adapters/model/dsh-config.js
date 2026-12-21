/**
 * adapters/model/dsh-config.ts —— **模型配置的唯一读口：依赖 DSH，不写死端点与模型名**（`R23`）
 *
 * ## 所有者裁定（逐字）
 * 「模型配置依赖dsh得了」 ⇒ 改前三处写死的 `http://127.0.0.1:8089/v1/chat/completions`
 * （`adapters/model/routes.ts` 的缺省路由、`adapters/snapshot-entry.ts` 的 `LOCAL_MEMORY_MODEL_ENDPOINT`、
 * `cli/product-model.ts` 的 `PRODUCT_MODEL_ENDPOINT`）**不再当真实端点**，一律经本件在运行时取。
 *
 * ## 优先级（**顺序即口径**）
 * 1. **env**：`DSH_LLM_BASE_URL`（baseUrl）／`DSH_LLM_MODEL`（模型 id）——有就用。
 *    兼容旧读点：模型名另认 `DSH_LOCAL_MODEL_GGUF`（`cli/turn-local.ts`／`adapters/snapshot-entry.ts`
 *    改前既有读点，**排在 `DSH_LLM_MODEL` 之后**）；baseUrl 另认 `DSH_LLM_ENDPOINT` 之外的
 *    `DSH_LLM_BASE_URL`（不认别的变量，避免与云端路由 `DSH_LLM_ENDPOINT` 混用）。
 * 2. **DSH profile**：`<home>/.dsh/profiles/<name>/cordis.yml` 里 `local-dsh` 这个 provider 的
 *    `baseURL` 与 `models[].id`。`DSH_PROFILE` 指定单个 profile（**指定了就只看它**，不存在即 gap＋抛错）；
 *    未指定 ⇒ 按目录名排序扫，取**第一个**解析出 `local-dsh` 的 profile。
 *    解析失败（文件缺／没有 `local-dsh`／没有 `baseURL`／`models` 空）⇒ **记 gap、不猜**，继续下一个；
 *    一个都没有 ⇒ 抛错并**点名缺什么**。
 * 3. **都没有 ⇒ 抛 `DshConfigError`**（`code='dsh-model-config-missing'`）。
 *    **绝不静默回退 8089**：本件里没有任何 `8089` 字面量，也不读路由表的 `endpoint` 兜底。
 *
 * ## 只读
 * 本件**只读** DSH profile（`readFileSync`），**不写、不改** DSH 配置，不建文件、不起进程。
 *
 * ## 〔R38〕模型改走云端：**本件也是云端 key 的唯一读口**
 * 所有者裁定：「以后就不走本地了，7B 属实不够用。」「我觉得可以。」（采纳 A：走 DSH 已有凭据）
 *
 * - **开关**：`PRODUCT_MODEL_TARGET=cloud|local`（**缺省 cloud**）。`cloud` ⇒ 本件取云端 provider
 *   （`deepseek`）的 baseURL／model／key；`local` ⇒ 走上面那套 `local-dsh` 老路（无 key）。
 * - **云端 baseURL／model**：env（`DSH_LLM_BASE_URL`／`DSH_LLM_MODEL`）→ DSH profile 的
 *   `agent-default-model` 那条（`config.provider` 以 `deepseek` 开头时取其 `model`）→ **内置常量**
 *   （`https://api.deepseek.com/v1` ＋ `deepseek-flash`）。**模型名不发明**：内置常量就是 DSH 的
 *   默认目录首项（`/v1/models` 实探 200，`deepseek-flash`＝DeepSeek-V4.1-Flash）。
 *   ⚠️ 内置常量给的是 **OpenAI 兼容根 `/v1`**（本产品说的是 `POST /v1/chat/completions`）；
 *   DSH 官方 Messages 根是 `https://api.deepseek.com/anthropic`（`dsh-llm-deepseek` 的 `PUBLIC_BASE_URL`），
 *   协议不同，本件**不用**它（见 `_tmp/r38/probe.md`）。
 * - **云端 key**：env `DSH_LLM_API_KEY` → `<home>/.dsh/.credentials.yaml` 的
 *   `refs.DEEPSEEK_API_KEY`（DSH 的 `dsh-credentials-local` 把 refs 存成**明文标量**，无解密层；
 *   另认 `records` 里 `kind: api-key` 的 `key:` 字段）→ **抛 `dsh-model-key-missing`**（点名缺什么）。
 *   **缺 key 就抛，绝不静默回退本地**（`PRODUCT_MODEL_TARGET` 只有显式 `local` 才走 8089）。
 * - **key 的三不**：不进 `DshModelConfig`、不进任何读数（`dshModelReading`／`dshModelReadingJson`）、
 *   不进错误消息。取 key 只有一个出口 `readDshModelApiKey()`，调用方只许把它写进 `authorization` 头。
 * - 只读：本件对 `.credentials.yaml` **只读**（`readFileSync`），不写、不备份、不改权限。
 *
 * ## 不做的事（如实登记）
 * - 不解析 `cordis.patch.yml`（那是补丁面，含 `!!js` 表达式）：只读主配置 `cordis.yml`。
 * - 不校验端点可达性（连不通由 `adapters/model-local-endpoint.ts` 的报错可见）。
 * - 一个 profile 里 `models` 有多条时：优先取与 `DSH_LOCAL_MODEL_GGUF` 同名（basename 相同）的那条，
 *   否则取**第一条**，并把「共 N 条、取了第 1 条」写进 `gaps`（**不静默挑**）。
 * - 不解析 DSH 的 `records` 里 `kind: grant`（那是 `deepseek-account` 的登录 grant，不是 API key，
 *   它走 `x-dsh-auth-token`＋Messages 协议，本产品的 OpenAI 兼容路用不了）：遇到只记 gap，不拿它顶。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { env } from 'node:process';
/** 失败码（调用方只需认这一个常量）。 */
export const DSH_CONFIG_MISSING = 'dsh-model-config-missing';
/** 〔R38〕云端 key 取不到的失败码（**只有这一种表示**：抛，不回退本地）。 */
export const DSH_KEY_MISSING = 'dsh-model-key-missing';
/** 〔R38〕`PRODUCT_MODEL_TARGET` 给了不认识的值。 */
export const DSH_TARGET_INVALID = 'dsh-model-target-invalid';
/** 「配置读不到」的唯一错误类型：`missing` 是**缺哪一项**，`gaps` 是**扫过的每一处为什么不行**。 */
export class DshConfigError extends Error {
    missing;
    gaps;
    code = DSH_CONFIG_MISSING;
    constructor(message, missing, gaps) {
        super(message);
        this.missing = missing;
        this.gaps = gaps;
        this.name = 'DshConfigError';
    }
}
/** 〔R38〕云端的 key 取不到（**消息里只有键名与文件路径，绝无 key 内容**）。 */
export class DshKeyError extends Error {
    gaps;
    code = DSH_KEY_MISSING;
    constructor(message, gaps) {
        super(message);
        this.gaps = gaps;
        this.name = 'DshKeyError';
    }
}
/** 〔R38〕`PRODUCT_MODEL_TARGET` 不是 `cloud`／`local`。 */
export class DshTargetError extends Error {
    code = DSH_TARGET_INVALID;
    constructor(message) {
        super(message);
        this.name = 'DshTargetError';
    }
}
const BASE_URL_ENV = 'DSH_LLM_BASE_URL';
const MODEL_ENV = 'DSH_LLM_MODEL';
/** 旧读点（`cli/turn-local.ts`／`adapters/snapshot-entry.ts` 改前既有）；**只作兼容，优先级最低**。 */
const LEGACY_MODEL_ENV = 'DSH_LOCAL_MODEL_GGUF';
const PROFILE_ENV = 'DSH_PROFILE';
const PROFILES_DIR_ENV = 'DSH_PROFILES_DIR';
const PROVIDER_ID = 'local-dsh';
/* ── 〔R38〕云端常量（**零密钥**；只有端点与模型 id）───────────────────────── */
/** 目标开关（`cloud` 缺省｜`local`）。 */
export const MODEL_TARGET_ENV = 'PRODUCT_MODEL_TARGET';
/** 云端 key 的 env（优先于 DSH 凭据）。 */
export const CLOUD_KEY_ENV = 'DSH_LLM_API_KEY';
/** DSH 凭据里这条 ref 的名字（`dsh-credentials-local` 的 refs 是明文标量）。 */
export const CLOUD_KEY_REF = 'DEEPSEEK_API_KEY';
/** 凭据文件名（相对 DSH home）。 */
const CREDENTIALS_FILENAME = '.credentials.yaml';
/** 云端 provider 名（读数用；DSH profile 里 `deepseek-account`／`deepseek-official` 都归这一个）。 */
export const CLOUD_PROVIDER_ID = 'deepseek';
/** 云端 OpenAI 兼容根（DSH 的 `/v1/models` 实探 200，见 `_tmp/r38/probe.md`）。 */
export const CLOUD_BASE_URL_BUILTIN = 'https://api.deepseek.com/v1';
/** 云端缺省模型＝DSH 默认目录首项（`deepseek-flash`；profile 的 `agent-default-model.model` 也是它）。 */
export const CLOUD_MODEL_BUILTIN = 'deepseek-flash';
const nonEmpty = (value) => (value === undefined || value.trim() === '' ? null : value.trim());
/** baseUrl 归一：去尾 `/`；若给的是整条对话端点，取前面的 base 部分。 */
export function normalizeBaseUrl(raw) {
    const trimmed = raw.trim().replace(/\/+$/u, '');
    return trimmed.endsWith('/chat/completions') ? trimmed.slice(0, -'/chat/completions'.length) : trimmed;
}
/** baseUrl → OpenAI 兼容对话端点（已是整条端点就原样）。 */
export function endpointOf(baseUrl) {
    const base = normalizeBaseUrl(baseUrl);
    return `${base}/chat/completions`;
}
/** 配置读数一行（**不抛**；读不到就把抛错原文写进来）。**不含 key 任何片段／长度**。 */
export function dshModelReading(options = {}) {
    const head = `target=${targetOf(options.readEnv ?? ((name) => env[name]))}`;
    try {
        const config = resolveDshModelConfig(options);
        const source = config.baseUrlSource === config.modelSource ? config.baseUrlSource : `baseUrl:${config.baseUrlSource}/model:${config.modelSource}`;
        return `${head} provider=${config.provider} baseUrl=${config.baseUrl} model=${config.model} 来源=${source}${config.target === 'cloud' ? ` keySource=${config.keySource ?? '(无)'} keyPresent=${String(config.keyPresent)}` : ''}${config.profileFile === null ? '' : ` profile=${config.profileFile}`}${config.gaps.length === 0 ? '' : `（gap：${config.gaps.join('；')}）`}`;
    }
    catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const code = error instanceof DshKeyError ? DSH_KEY_MISSING : error instanceof DshTargetError ? DSH_TARGET_INVALID : DSH_CONFIG_MISSING;
        return `${head} provider=(未取到) baseUrl=(未取到) model=(未取到) 来源=抛错（${code}）：${message}`;
    }
}
/** 结构化读数（**不含 key**；读不到就把 `error` 填上，不抛）。 */
export function dshModelReadingObject(options = {}) {
    try {
        const config = resolveDshModelConfig(options);
        return { target: config.target, provider: config.provider, baseURL: config.baseUrl, model: config.model, keySource: config.keySource, keyPresent: config.keyPresent, error: null };
    }
    catch (error) {
        return { target: targetOf(options.readEnv ?? ((name) => env[name])), provider: null, baseURL: null, model: null, keySource: null, keyPresent: false, error: error instanceof Error ? error.message : String(error) };
    }
}
/** 启动时记一条读数（写出交给调用方：stdout／日志都行）。 */
export function writeDshModelReading(write, options = {}) {
    const line = `[model-config] ${dshModelReading(options)}`;
    write(`${line}\n`);
    return line;
}
/** 目标开关（缺省 `cloud`；不认识的值 ⇒ `DshTargetError`，不猜）。 */
export function targetOf(readEnv) {
    const raw = nonEmpty(readEnv(MODEL_TARGET_ENV));
    if (raw === null)
        return 'cloud';
    const lowered = raw.toLowerCase();
    if (lowered === 'cloud' || lowered === 'local')
        return lowered;
    throw new DshTargetError(`[dsh-config] ${DSH_TARGET_INVALID}：${MODEL_TARGET_ENV}=${raw} 不认识（只认 cloud｜local；缺省 cloud）`);
}
/**
 * 解析模型配置。**读不到就抛**（`DshConfigError`／`DshKeyError`），不返回 `null`、不给默认值。
 * - `PRODUCT_MODEL_TARGET=local` ⇒ env → profile 的 `local-dsh` → 抛错（R23 老路）。
 * - 否则（缺省 `cloud`）⇒ env → profile 的 `agent-default-model` → 内置常量；**key 取不到即抛**。
 */
export function resolveDshModelConfig(options = {}) {
    const readEnv = options.readEnv ?? ((name) => env[name]);
    const target = targetOf(readEnv);
    const gaps = [];
    if (target === 'local')
        return resolveLocalConfig(options, readEnv, gaps);
    /* ── cloud（〔R38〕缺省）───────────────────────────────────────────── */
    const envBaseUrl = nonEmpty(readEnv(BASE_URL_ENV));
    const envModel = nonEmpty(readEnv(MODEL_ENV));
    const profile = firstCloudProfileConfig(options, readEnv, gaps);
    const baseUrl = envBaseUrl ?? profile?.baseUrl ?? CLOUD_BASE_URL_BUILTIN;
    const baseUrlSource = envBaseUrl !== null ? 'env' : profile?.baseUrl != null ? 'profile' : 'builtin';
    const model = envModel ?? profile?.model ?? CLOUD_MODEL_BUILTIN;
    const modelSource = envModel !== null ? 'env' : profile?.model != null ? 'profile' : 'builtin';
    if (baseUrlSource === 'builtin')
        gaps.push(`云端 baseURL 用内置常量 ${CLOUD_BASE_URL_BUILTIN}（DSH profile 里没有 deepseek 的 baseURL 声明；官方 Messages 根 /anthropic 协议不同，本产品走 OpenAI 兼容 /v1）`);
    if (modelSource === 'builtin')
        gaps.push(`云端 model 用内置常量 ${CLOUD_MODEL_BUILTIN}（DSH profile 的 agent-default-model 没有 deepseek provider 的 model）`);
    // key：**取不到即抛**（不静默回退本地、不发明 key）。
    const credentialsFile = credentialsFileOf(options, readEnv);
    const keyHit = resolveApiKey(options, readEnv, gaps, credentialsFile);
    return Object.freeze({
        target: 'cloud',
        provider: CLOUD_PROVIDER_ID,
        baseUrl: normalizeBaseUrl(baseUrl),
        endpoint: endpointOf(baseUrl),
        baseUrlSource,
        model,
        modelSource,
        profileFile: profile?.file ?? null,
        keySource: keyHit.source,
        keyPresent: true,
        credentialsFile: keyHit.source === 'dsh-credentials' ? credentialsFile : null,
        gaps,
    });
}
/** 〔R38〕**key 的唯一出口**：env `DSH_LLM_API_KEY` → DSH 凭据 → 抛 `dsh-model-key-missing`。
 *  调用方只许把它写进 `authorization` 头；**不许打印、不许写读数、不许放进错误消息**。 */
export function readDshModelApiKey(options = {}) {
    const readEnv = options.readEnv ?? ((name) => env[name]);
    const gaps = [];
    const credentialsFile = credentialsFileOf(options, readEnv);
    const hit = resolveApiKey(options, readEnv, gaps, credentialsFile);
    return { key: hit.key, source: hit.source };
}
/** 本地路（R23 口径，逐字未改）：env → profile 的 `local-dsh` → 抛错。 */
function resolveLocalConfig(options, readEnv, gaps) {
    const envBaseUrl = nonEmpty(readEnv(BASE_URL_ENV));
    const envModel = nonEmpty(readEnv(MODEL_ENV)) ?? nonEmpty(readEnv(LEGACY_MODEL_ENV));
    const needBaseUrl = envBaseUrl === null;
    const needModel = envModel === null;
    let profileBaseUrl = null;
    let profileModel = null;
    let profileFile = null;
    if (needBaseUrl || needModel) {
        const hit = firstProfileConfig(options, readEnv, gaps, needModel ? nonEmpty(readEnv(LEGACY_MODEL_ENV)) : null);
        if (hit !== null) {
            profileFile = hit.file;
            profileBaseUrl = hit.baseUrl;
            profileModel = hit.model;
        }
    }
    const baseUrl = envBaseUrl ?? profileBaseUrl;
    const model = envModel ?? profileModel;
    const missing = [];
    if (baseUrl === null) {
        missing.push(`baseUrl：环境变量 ${BASE_URL_ENV} 未设，且 DSH profile 里 ${PROVIDER_ID} 的 baseURL 读不到`);
    }
    if (model === null) {
        missing.push(`model：环境变量 ${MODEL_ENV}／${LEGACY_MODEL_ENV} 未设，且 DSH profile 里 ${PROVIDER_ID} 的 models[].id 读不到`);
    }
    if (baseUrl === null || model === null) {
        const detail = gaps.length === 0 ? '' : `；扫描记录：${gaps.join('；')}`;
        throw new DshConfigError(`[dsh-config] ${DSH_CONFIG_MISSING}：模型配置读不到——缺 ${missing.join(' ＋ ')}（**不回退 8089、不发明默认值**）${detail}`, missing, gaps);
    }
    return Object.freeze({
        target: 'local',
        provider: PROVIDER_ID,
        baseUrl: normalizeBaseUrl(baseUrl),
        endpoint: endpointOf(baseUrl),
        baseUrlSource: envBaseUrl === null ? 'profile' : 'env',
        model,
        modelSource: envModel === null ? 'profile' : 'env',
        profileFile,
        keySource: null,
        keyPresent: false,
        credentialsFile: null,
        gaps,
    });
}
/** 扫 profile，找**第一条** `config.provider` 以 `deepseek` 开头的插件条目，取其 `model`（及 `baseURL`，若有）。 */
function firstCloudProfileConfig(options, readEnv, gaps) {
    const root = profilesRootOf(options, readEnv, gaps);
    if (root === null)
        return null;
    const pinned = nonEmpty(readEnv(PROFILE_ENV));
    let names;
    if (pinned !== null) {
        if (!existsSync(join(root, pinned))) {
            gaps.push(`profile 不存在：${join(root, pinned)}（${PROFILE_ENV}=${pinned} 指定）`);
            return null;
        }
        names = [pinned];
    }
    else {
        if (!existsSync(root)) {
            gaps.push(`profile 根目录不存在：${root}`);
            return null;
        }
        names = readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
    }
    for (const name of names) {
        const file = join(root, name, 'cordis.yml');
        if (!existsSync(file)) {
            gaps.push(`profile ${name}：没有 cordis.yml（${file}）`);
            continue;
        }
        let text;
        try {
            text = readFileSync(file, 'utf8');
        }
        catch (error) {
            gaps.push(`profile ${name}：cordis.yml 读不了（${error instanceof Error ? error.message : String(error)}）`);
            continue;
        }
        const hit = cloudEntryOf(text);
        if (hit !== null)
            return { file, ...hit };
        gaps.push(`profile ${name}：cordis.yml 里没有 config.provider 以 deepseek 开头的插件条目`);
    }
    return null;
}
/** 按 `- id:` 切条目，找 `config:` 下 `provider:` 以 `deepseek` 开头的那条；取同条目的 `model:`／`baseURL:`。 */
function cloudEntryOf(text) {
    const lines = text.split(/\r?\n/u);
    const starts = [];
    for (let index = 0; index < lines.length; index += 1) {
        if (/^-\s/u.test(lines[index]))
            starts.push(index);
    }
    starts.push(lines.length);
    for (let at = 0; at < starts.length - 1; at += 1) {
        const block = lines.slice(starts[at], starts[at + 1]);
        const provider = valueOfKey(block, 'provider');
        if (provider === null || !provider.toLowerCase().startsWith(CLOUD_PROVIDER_ID))
            continue;
        return { provider, model: valueOfKey(block, 'model'), baseUrl: valueOfKey(block, 'baseURL') ?? valueOfKey(block, 'baseUrl') };
    }
    return null;
}
/** 一个条目块里 `key: value`（取第一次出现；值与行尾注释都按既有 `unquote` 口径）。 */
function valueOfKey(lines, key) {
    for (const line of lines) {
        const match = new RegExp(`^\\s*(?:-\\s*)?${key}:\\s*(.+)$`, 'u').exec(line);
        if (match === null)
            continue;
        const value = unquote(match[1]);
        if (value !== '')
            return value;
    }
    return null;
}
/** profiles 根目录（显式入参 → `DSH_PROFILES_DIR` → `<home>/.dsh/profiles`）。 */
function profilesRootOf(options, readEnv, gaps) {
    const home = options.home ?? nonEmpty(readEnv('USERPROFILE')) ?? nonEmpty(readEnv('HOME'));
    const root = options.profilesRoot ?? nonEmpty(readEnv(PROFILES_DIR_ENV)) ?? (home === null ? null : join(home, '.dsh', 'profiles'));
    if (root === null) {
        gaps.push(`profile 扫描跳过：主目录未知（USERPROFILE／HOME 都未设），可给 ${PROFILES_DIR_ENV}`);
        return null;
    }
    return root;
}
/** 凭据文件路径（显式入参 → `DSH_CREDENTIALS_FILE` → `DSH_HOME/.credentials.yaml` → `<home>/.dsh/.credentials.yaml`）。 */
function credentialsFileOf(options, readEnv) {
    if (options.credentialsFile !== undefined)
        return options.credentialsFile;
    const explicit = nonEmpty(readEnv('DSH_CREDENTIALS_FILE'));
    if (explicit !== null)
        return explicit;
    const dshHome = nonEmpty(readEnv('DSH_HOME'));
    if (dshHome !== null)
        return join(dshHome, CREDENTIALS_FILENAME);
    const home = options.home ?? nonEmpty(readEnv('USERPROFILE')) ?? nonEmpty(readEnv('HOME'));
    return home === null ? null : join(home, '.dsh', CREDENTIALS_FILENAME);
}
/** key 解析顺序：env → 凭据文件 → 抛（**消息里只有键名／路径／原因**）。 */
function resolveApiKey(options, readEnv, gaps, credentialsFile) {
    const fromEnv = options.ignoreEnvKey === true ? null : nonEmpty(readEnv(CLOUD_KEY_ENV));
    if (fromEnv !== null)
        return { key: fromEnv, source: 'env' };
    if (credentialsFile === null) {
        gaps.push(`凭据文件路径未知（${CLOUD_KEY_ENV} 未设、DSH home 与主目录都未知）`);
    }
    else if (!existsSync(credentialsFile)) {
        gaps.push(`凭据文件不在：${credentialsFile}`);
    }
    else {
        let text;
        try {
            text = readFileSync(credentialsFile, 'utf8');
        }
        catch (error) {
            // ⚠️ 只报错因与路径；`error.message` 可能带路径但不带内容（Node 的 EACCES 消息只有路径与 errno）。
            gaps.push(`凭据文件读不了：${credentialsFile}（${error instanceof Error ? error.message : String(error)}）`);
            text = '';
        }
        if (text !== '') {
            const fromRefs = refsValueOf(text, CLOUD_KEY_REF);
            if (fromRefs !== null)
                return { key: fromRefs, source: 'dsh-credentials' };
            const fromRecord = apiKeyRecordOf(text);
            if (fromRecord !== null)
                return { key: fromRecord, source: 'dsh-credentials' };
            gaps.push(`凭据文件里 refs.${CLOUD_KEY_REF} 与 deepseek* 的 kind: api-key 记录都没有 key（${credentialsFile}）`);
        }
    }
    const detail = gaps.length === 0 ? '' : `；扫描记录：${gaps.join('；')}`;
    throw new DshKeyError(`[dsh-config] ${DSH_KEY_MISSING}：云端 provider ${CLOUD_PROVIDER_ID} 的 key 取不到——环境变量 ${CLOUD_KEY_ENV} 未设，且 DSH 凭据里 refs.${CLOUD_KEY_REF} 读不到（**不回退本地、不发明 key**）${detail}`, gaps);
}
/** 取 `refs:` 段里 `<ref>: <值>`（缩进 2；值按 `unquote` 口径去引号与注释）。**不打印值**。 */
function refsValueOf(text, ref) {
    const lines = text.split(/\r?\n/u);
    let inRefs = false;
    for (const line of lines) {
        if (/^refs:\s*$/u.test(line)) {
            inRefs = true;
            continue;
        }
        if (!inRefs)
            continue;
        if (/^\S/u.test(line))
            break;
        const match = new RegExp(`^\\s{2}${ref}:\\s*(.+)$`, 'u').exec(line);
        if (match === null)
            continue;
        const value = unquote(match[1]);
        return value === '' ? null : value;
    }
    return null;
}
/** 取 `records:` 段里 `<deepseek*>:` 下 `kind: api-key` ＋ `key: <值>` 的 key（没有 ⇒ `null`）。 */
function apiKeyRecordOf(text) {
    const lines = text.split(/\r?\n/u);
    let inRecords = false;
    let current = null;
    let kind = null;
    let key = null;
    const flush = () => (kind === 'api-key' && key !== null ? key : null);
    for (const line of lines) {
        if (/^records:\s*$/u.test(line)) {
            inRecords = true;
            continue;
        }
        if (inRecords && /^\S/u.test(line)) {
            inRecords = false;
            const hit = flush();
            if (hit !== null)
                return hit;
            break;
        }
        if (!inRecords)
            continue;
        const nameMatch = /^\s{2}([^:\s][^:]*):\s*$/u.exec(line);
        if (nameMatch !== null) {
            const hit = flush();
            if (hit !== null)
                return hit;
            current = nameMatch[1];
            kind = null;
            key = null;
            continue;
        }
        const field = /^\s{4}(kind|key):\s*(.+)$/u.exec(line);
        if (field === null)
            continue;
        if (field[1] === 'kind')
            kind = unquote(field[2]);
        if (field[1] === 'key' && current !== null && current.toLowerCase().startsWith(CLOUD_PROVIDER_ID))
            key = unquote(field[2]);
    }
    return inRecords ? flush() : null;
}
/** 按 `DSH_PROFILE` → 目录排序扫 profile；第一条能解析出 `local-dsh` 的胜出。 */
function firstProfileConfig(options, readEnv, gaps, preferredModel) {
    const home = options.home ?? nonEmpty(readEnv('USERPROFILE')) ?? nonEmpty(readEnv('HOME'));
    const root = options.profilesRoot ?? nonEmpty(readEnv(PROFILES_DIR_ENV))
        ?? (home === null ? null : join(home, '.dsh', 'profiles'));
    if (root === null) {
        gaps.push(`profile 扫描跳过：主目录未知（USERPROFILE／HOME 都未设），可给 ${PROFILES_DIR_ENV}`);
        return null;
    }
    if (!existsSync(root)) {
        gaps.push(`profile 根目录不存在：${root}`);
        return null;
    }
    const pinned = nonEmpty(readEnv(PROFILE_ENV));
    let names;
    if (pinned !== null) {
        if (!existsSync(join(root, pinned))) {
            gaps.push(`profile 不存在：${join(root, pinned)}（${PROFILE_ENV}=${pinned} 指定）`);
            return null;
        }
        names = [pinned];
    }
    else {
        names = readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
        if (names.length === 0) {
            gaps.push(`profile 根目录里没有子目录：${root}`);
            return null;
        }
    }
    for (const name of names) {
        const file = join(root, name, 'cordis.yml');
        if (!existsSync(file)) {
            gaps.push(`profile ${name}：没有 cordis.yml（${file}）`);
            continue;
        }
        let text;
        try {
            text = readFileSync(file, 'utf8');
        }
        catch (error) {
            gaps.push(`profile ${name}：cordis.yml 读不了（${error instanceof Error ? error.message : String(error)}）`);
            continue;
        }
        const block = blockOf(text, PROVIDER_ID);
        if (block === null) {
            gaps.push(`profile ${name}：cordis.yml 里没有 provider ${PROVIDER_ID}`);
            continue;
        }
        const baseUrl = valueInBlock(block, 'baseURL') ?? valueInBlock(block, 'baseUrl');
        const ids = modelIdsInBlock(block);
        const local = [];
        if (baseUrl === null)
            local.push('缺 baseURL');
        if (ids.length === 0)
            local.push('models 里没有 id');
        if (baseUrl === null || ids.length === 0) {
            gaps.push(`profile ${name}：${PROVIDER_ID} 解析失败（${local.join('、')}）——不猜`);
            continue;
        }
        const picked = pickModel(ids, preferredModel);
        if (ids.length > 1)
            gaps.push(`profile ${name}：${PROVIDER_ID} 共 ${String(ids.length)} 个模型 id，取 ${picked}`);
        return { file, baseUrl, model: picked };
    }
    return null;
}
/** 多条模型 id 时怎么选：优先 basename 与 `preferredModel`（旧读点 `DSH_LOCAL_MODEL_GGUF`）相同的，否则第一条。 */
function pickModel(ids, preferredModel) {
    if (preferredModel !== null) {
        const wanted = baseName(preferredModel);
        const hit = ids.find((id) => baseName(id) === wanted);
        if (hit !== undefined)
            return hit;
    }
    return ids[0];
}
const baseName = (path) => {
    const at = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'));
    return at === -1 ? path : path.slice(at + 1);
};
/** 取 `key:` 那一行之后的**更深缩进**块（缩进回到同层或更浅即结束）。 */
function blockOf(text, key) {
    const lines = text.split(/\r?\n/u);
    for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index];
        const trimmed = line.trim();
        if (trimmed !== `${key}:`)
            continue;
        const indent = line.length - line.trimStart().length;
        const block = [];
        for (let inner = index + 1; inner < lines.length; inner += 1) {
            const child = lines[inner];
            if (child.trim() === '')
                continue;
            const childIndent = child.length - child.trimStart().length;
            if (childIndent <= indent)
                break;
            block.push({ indent: childIndent, text: child.trim() });
        }
        return block;
    }
    return null;
}
/** 块里某一层键的值（只取**最浅**那一层，避免把 `models:` 里的同名键当成外层的）。 */
function valueInBlock(block, key) {
    const at = keyIndent(block, key);
    if (at === null)
        return null;
    for (const line of block) {
        if (line.indent !== at)
            continue;
        if (!line.text.startsWith(`${key}:`))
            continue;
        const raw = line.text.slice(key.length + 1).trim();
        return unquote(raw);
    }
    return null;
}
/** 块里 `key:` 的缩进（取第一次出现）。 */
function keyIndent(block, key) {
    for (const line of block) {
        if (line.text.startsWith(`${key}:`))
            return line.indent;
    }
    return null;
}
/** `models:` 子块里的全部 `- id: <值>`（保持文件次序）。 */
function modelIdsInBlock(block) {
    const modelsIndent = keyIndent(block, 'models');
    if (modelsIndent === null)
        return [];
    const start = block.findIndex((line) => line.indent === modelsIndent && line.text.startsWith('models:'));
    if (start === -1)
        return [];
    const ids = [];
    for (let index = start + 1; index < block.length; index += 1) {
        const line = block[index];
        if (line.indent <= modelsIndent)
            break;
        const match = /^-\s*id:\s*(.+)$/u.exec(line.text);
        if (match === null)
            continue;
        const value = unquote(match[1]);
        if (value !== '')
            ids.push(value);
    }
    return ids;
}
/** 去引号与行尾注释（`# …` 前有空白才算注释；`E:\...` 里的反斜杠不受影响）。 */
function unquote(raw) {
    const withoutComment = raw.replace(/\s+#.*$/u, '').trim();
    if (withoutComment.length >= 2) {
        const first = withoutComment[0];
        const last = withoutComment[withoutComment.length - 1];
        if ((first === '"' && last === '"') || (first === "'" && last === "'"))
            return withoutComment.slice(1, -1).trim();
    }
    return withoutComment;
}
//# sourceMappingURL=dsh-config.js.map