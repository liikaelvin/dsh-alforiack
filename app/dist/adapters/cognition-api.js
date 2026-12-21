import { COGNITION_PARTS, cognitionPartOf } from '../core/retrieval-tools.js';
import { cognitionPartOfView, cognitionViewOf } from './cognition-read.js';
import { herDeleteNote, herEditNote, herPinNote, herWriteNote } from './cognition-write.js';
/** 本件新增的写路由（**不并进 `WRITE_ACTIONS`**：既有门禁按恰 5 条计数）。 */
export const COGNITION_WRITE_ACTIONS = ['POST /cognition/note'];
/** 成功信封（与既有路由同形）。 */
const ok = (result) => ({ httpStatus: 200, body: JSON.stringify({ code: 'ok', result }) });
/** 业务拒绝：400 ＋ 点名（**不是 500**）。 */
const bad = (code, reason) => ({ httpStatus: 400, body: JSON.stringify({ code, reason }) });
/** 入参不是对象 ⇒ 抛（调用方给错就 400，由 handler 的 catch 翻）。 */
function bagOf(body, where) {
    if (typeof body !== 'object' || body === null || Array.isArray(body))
        throw new BadRequest('body-invalid', `${where} 的 body 须为对象：${JSON.stringify(body)}`);
    return body;
}
/** 非空串校验。 */
function textOf(value, key) {
    if (typeof value !== 'string' || value.trim() === '')
        throw new BadRequest('field-invalid', `${key} 须为非空字符串：${JSON.stringify(value)}`);
    return value;
}
/** 可空串校验（`about` 在规格里是可空串：`''` 合法）。 */
function textOrEmpty(value, key) {
    if (value === undefined)
        return '';
    if (typeof value === 'string')
        return value;
    throw new BadRequest('field-invalid', `${key} 须为字符串（可空串）：${JSON.stringify(value)}`);
}
/** 业务拒绝（转成 400 ＋ code；不是故障）。 */
class BadRequest extends Error {
    code;
    constructor(code, message) { super(message); this.code = code; this.name = 'BadRequest'; }
}
/** `part` 校验（不认识 ⇒ 400 并点名合法值；缺 ⇒ `null`＝整份）。 */
function partOf(query) {
    try {
        return cognitionPartOf(query['part']);
    }
    catch (error) {
        throw new BadRequest('part-invalid', `${error instanceof Error ? error.message : String(error)}（合法值：${COGNITION_PARTS.join('／')}）`);
    }
}
/**
 * **两条认知层路由**：读口（她）＋写口（她写便签）。
 *
 * `now` 一律取 `config.clock`（产品钟）；**不**在路由里造时刻——测试时钟由 `/dev/clock` 那套既有机制拨。
 */
export function buildCognitionRoutes(config) {
    const paths = {
        ...(config.cognitionPath === undefined ? {} : { cognitionPath: config.cognitionPath }),
        ...(config.sidePath === undefined ? {} : { sidePath: config.sidePath }),
    };
    const jsonRoute = (method, path, handler) => ({ method, path, raw: true, contentType: 'application/json; charset=utf-8', responseOf: (result) => result, handler });
    const refusal = (error) => {
        if (error instanceof BadRequest)
            return bad(error.code, error.message);
        return null;
    };
    return [
        // ── 她：查认知层（整份／`part` 只取一块） ───────────────────────────────
        jsonRoute('GET', '/cognition/read', (request) => {
            try {
                const now = config.clock.now().epochSeconds;
                const part = partOf(request.query);
                const view = part === null ? cognitionViewOf({ now, ...paths }) : cognitionPartOfView({ now, part, ...paths });
                return ok({ part: part ?? 'all', view });
            }
            catch (error) {
                const refused = refusal(error);
                if (refused !== null)
                    return refused;
                throw error;
            }
        }),
        // ── 她：便签（贴／改／删／置顶；只有她能写） ─────────────────────────────
        jsonRoute('POST', '/cognition/note', (request) => {
            try {
                const body = bagOf(request.body, 'POST /cognition/note');
                const now = config.clock.now().epochSeconds;
                const action = textOf(body['action'], 'action');
                if (action === 'write') {
                    const text = textOf(body['text'], 'text');
                    const about = textOrEmpty(body['about'], 'about');
                    const pinned = body['pinned'] === true;
                    const result = herWriteNote({ text, about, pinned }, now, config.sidePath);
                    return ok(result);
                }
                if (action === 'edit') {
                    const id = textOf(body['id'], 'id');
                    const patch = {
                        ...(body['text'] === undefined ? {} : { text: textOf(body['text'], 'text') }),
                        ...(body['about'] === undefined ? {} : { about: textOrEmpty(body['about'], 'about') }),
                        ...(body['pinned'] === undefined ? {} : { pinned: body['pinned'] === true }),
                    };
                    return ok(herEditNote(id, patch, now, config.sidePath));
                }
                if (action === 'delete')
                    return ok(herDeleteNote(textOf(body['id'], 'id'), config.sidePath));
                if (action === 'pin')
                    return ok(herPinNote(textOf(body['id'], 'id'), body['pinned'] === true, config.sidePath));
                return bad('action-unknown', `便签动作只认 write／edit／delete／pin（读到 ${JSON.stringify(action)}）`);
            }
            catch (error) {
                const refused = refusal(error);
                if (refused !== null)
                    return refused;
                throw error;
            }
        }),
    ];
}
//# sourceMappingURL=cognition-api.js.map