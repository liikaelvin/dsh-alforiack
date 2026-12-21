/**
 * adapters/user-said.ts —— **用户发声入口**（T3；`user.said` 的 who 与 messageId）
 *
 * ## 这件的职责（只此三条）
 * 1. **`who`**：用户说的一句，`who={speaker:'user', kind:'user'}`——照本批派单的小抄
 *    （`user`／`agent`／`plugin`／`world`／`role`；主动意识那条是 `speaker='她'`、`kind='role'`，归 T5）。
 * 2. **唯一 `messageId`**：一条用户消息一个 id。调用方**可以自己带**（`body.messageId`；重发时带同一个 ⇒ 认得出是重发），
 *    不带 ⇒ 入口**当场造一个**（`randomUUID()`，只保证唯一，**不从内容推**：两句一样的话是两句话，不是一条）。
 * 3. **防重发（同一 `messageId` 只处理一次）**：判据两处，**先进程内台账，再盘上凭据**——
 *    - 进程内台账 `MESSAGE_LEDGER`：同进程里第二次同名 ⇒ `duplicate:in-process`（不用等盘）；
 *    - 盘上凭据：`app/runtime/cache/turn.json`（`TURN_PARTITION`）里**已经落过**的条目，其 `data.messageId` 相同
 *      ⇒ `duplicate:cache`（**换一个进程也认得出**：进程内台账重启即空，盘上凭据才跨停机）。
 *
 * ## 只此三条，其余一概不做
 * 本件**不跑回合**、**不读写断面**、**不调模型**、**不发信号**——它只回答「这条消息是谁说的／叫什么 id／是不是重发」。
 * 真正的「跑一轮」仍在 `ui-api.ts:turnHandler`（main 路）与它的降级路。
 *
 * ## 数值纪律
 * 本件**没有一个阈值**：不设「去重窗口多久」「台账最多记多少条」——**这两样仓内无依据**（`team/spec-triggers.md`
 * 本批未载，`app/data/lifecycle-params.json` 也没有这两个键）⇒ **不发明**，台账在进程内按到达顺序只增不删，
 * 盘上凭据的寿命＝缓存层既有行为（本件不设 TTL，也不替缓存层裁）。已记在报告 §未决项。
 *
 * ## 与既有件的关系（不改它们）
 * - `core/memory/atom.ts:SPEAKER_KINDS` 只有四个取值（`user`／`agent`／`plugin`／`role`，**没有 `world`**）；
 *   本批小抄有五个。T3 只发 `kind='user'`（两个口径里都合法）⇒ 本次**不碰** `core/**`，
 *   五对四的差记在报告里，交核验方／所有者裁。
 * - `adapters/turn-assembly.ts` 里原子的 `who` 本来就写死 `{speaker:'user', kind:'user'}`——与本件同值（不是巧合，是同一口径）。
 */
import { randomUUID } from 'node:crypto';
/** 入口事件名（＝`ui-api.ts:EXTERNAL_EVENTS` 里的那一条；本件只引用，不另立清单）。 */
export const USER_SAID_EVENT = 'user.said';
/** 用户这句的 `who.speaker`（小抄：用户＝`user`）。 */
export const USER_SPEAKER = 'user';
/** 用户这句的 `who.kind`（小抄：用户＝`user`）。 */
export const USER_KIND = 'user';
/** 用户发声的 `who`——**唯一出处**（入口不各写一份）。 */
export const USER_WHO = Object.freeze({ speaker: USER_SPEAKER, kind: USER_KIND });
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
/**
 * 取／造这条用户消息的 `messageId`。
 * - `body.messageId` 是**非空串**（去首尾空白后）⇒ 用它，`source='body'`；
 * - 没给 ⇒ 用 `mint()`（缺省 `randomUUID()`）造一个，`source='minted'`；
 * - 给了但形状不对（非串／空串／只有空白）⇒ **抛**（可见拒绝：不静默改写调用方给的 id，也不悄悄换一个新的）。
 * 不设格式／长度约束：仓内没有依据 ⇒ 不发明（只判「非空串」这一条）。
 */
export function messageIdOf(body, mint = randomUUID) {
    const raw = isRecord(body) ? body['messageId'] : undefined;
    if (raw === undefined || raw === null) {
        const minted = mint();
        if (typeof minted !== 'string' || minted.trim() === '')
            throw new Error(`user.said：造出的 messageId 不是非空串：${JSON.stringify(minted)}`);
        return { messageId: minted.trim(), source: 'minted' };
    }
    if (typeof raw !== 'string' || raw.trim() === '') {
        throw new Error(`user.said：body.messageId 若是给了，必须是非空串（收到 ${JSON.stringify(raw)}）；不带它就由入口造 id`);
    }
    return { messageId: raw.trim(), source: 'body' };
}
/** 从一条已落盘条目的 `data` 里读 `messageId`（没有／形状不对 ⇒ `null`，不猜）。 */
export function readMessageIdOf(data) {
    if (!isRecord(data))
        return null;
    const value = data['messageId'];
    return typeof value === 'string' && value !== '' ? value : null;
}
/** 在已落盘条目里找**同一个 `messageId`** 的上一轮（找最近的；没有 ⇒ `null`）。 */
export function findProcessedMessage(entries, messageId) {
    for (let index = entries.length - 1; index >= 0; index -= 1) {
        const entry = entries[index];
        if (readMessageIdOf(entry.data) === messageId)
            return entry;
    }
    return null;
}
/** 进程内去重台账的 schema 串（随读数一起回给调用方／日志，便于对账）。 */
export const MESSAGE_LEDGER_SCHEMA = 'user-said-ledger/v1';
/** 造一个进程内台账（测试可各造各的；产品用下面那个单例）。 */
export function createMessageLedger() {
    const ids = [];
    const known = new Set();
    return {
        claim: (messageId) => {
            if (known.has(messageId))
                return 'duplicate';
            known.add(messageId);
            ids.push(messageId);
            return 'accepted';
        },
        release: (messageId) => {
            if (!known.delete(messageId))
                return false;
            const at = ids.lastIndexOf(messageId);
            if (at !== -1)
                ids.splice(at, 1);
            return true;
        },
        seen: () => [...ids],
        size: () => ids.length,
        schema: MESSAGE_LEDGER_SCHEMA,
    };
}
/** 产品用的**唯一**进程内台账（入口每一轮都领一次）。 */
export const MESSAGE_LEDGER = createMessageLedger();
/**
 * 判定这条 `messageId` 是不是重发（**顺序固定**：先盘上凭据，再进程内台账）。
 * 先查盘的原因：换进程后台账是空的，但盘上还在 ⇒ 不能先被「第一次」放过去再重复跑一轮。
 */
export function claimMessage(input) {
    const ledger = input.ledger ?? MESSAGE_LEDGER;
    const previous = findProcessedMessage(input.entries, input.messageId);
    if (previous !== null)
        return { duplicate: true, where: 'duplicate:cache', previous };
    const claim = ledger.claim(input.messageId);
    return claim === 'duplicate'
        ? { duplicate: true, where: 'duplicate:in-process', previous: null }
        : { duplicate: false, where: 'first', previous: null };
}
/**
 * `user.said` 信号的**载荷**（入口只调这一处 ⇒ 「带 who 与 messageId」只有一份写法）。
 * `who` 与 `messageId` 是**本批硬口径**要带的两样；`sentence`／`deadlineEpochSeconds` 是改前就有的两样。
 */
export function userSaidPayload(input) {
    return {
        sentence: input.sentence,
        deadlineEpochSeconds: input.deadlineEpochSeconds,
        who: { ...USER_WHO },
        messageId: input.messageId,
        messageIdSource: input.messageIdSource,
    };
}
//# sourceMappingURL=user-said.js.map