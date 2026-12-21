/**
 * client.js —— 设置页「心云档案」（DSH 客户端插件模块）
 *
 * 通过 window.__ModuleLoader__.load 注册惰性工厂，id 等于包名；
 * React 从浏览器模块表 require('react')；不 require 任何 node 模块或 Harness Client 包。
 * 通过 ctx.slots.inject('settings.section', ...) 注册设置分区（内置分区之后 order 50），
 * 并通过 ctx.slots.inject('shell.overlay', ...) 注册 frame-wide 全局浮层（id: 'xinyun-idle'）：
 * 仅在浮层组件挂载期间轮询 GET /xinyun/admin/idle/global（5s，卸载时 clearInterval + abort），
 * 有待说消息/待同意能力时在右下角显示小卡片，无待办完全不渲染；按钮只调既有用户显式 POST 路由。
 * 所有请求都走同源相对路径 /xinyun/admin（host 侧 prefix 路由）。
 *
 * 页面闭环：
 *  - 列表（名字/状态/绑定）→ 新建档案六步人话表单（角色基本信息 → 你 → 世界设置 →
 *    关系位置、底色、性格 → 外貌/习惯/初始记忆 → 确认），提交到 host 人类建档入口，成功后自动封存并进入会话；
 *  - 编辑已封存档案：只展示人话字段（对方档案、当前身份与来历、稳定身份、人格区块、档案正文区块），
 *    明确说明世界/性格轴/初始记忆暂不支持编辑；保存走独立编辑草稿提交，保留会话/绑定/历史；
 *  - 删除确认（输入完整档案名）。
 * 样式只用 DSH 主题 token（--dsw-alias-* 等）；不写 DOM 全局、不挂全局状态。
 */
window.__ModuleLoader__.load({
  id: 'alforiack',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const API_BASE = '/xinyun/admin';
    const STATUS_LABELS = {
      not_sealed: '未建档',
      pending: '待确认/待开通',
      pending_session: '待建会话',
      failed: '开通失败',
      ready: '已就绪',
      migration: '迁移中',
      frozen: '已冻结',
      error: '档案异常',
    };

    const AXIS_GROUPS = { rel: '关系位置', base: '底色', per: '性格' };
    const AXES = [
      { group: 'rel', q: '被丢下的时候，TA怕不怕？', left: '一点也不怕被丢下', right: '很怕被丢下' },
      { group: 'rel', q: '难受的时候，TA是往你这边靠，还是自己扛？', left: '很难自己扛，先找你', right: '很能自己扛，不找你' },
      { group: 'rel', q: 'TA想不想跟你更近？', left: '离得很远', right: '离得很近' },
      { group: 'rel', q: 'TA认不认这段关系要长期走下去？', left: '完全没想过长期', right: '很确定要长期走下去' },
      { group: 'rel', q: 'TA信不信你？', left: '很不信', right: '很信' },
      { group: 'rel', q: 'TA想不想你？', left: '很不想', right: '很想' },
      { group: 'base', q: '平时TA的心情是亮的还是暗的？', left: '平时心情偏淡', right: '平时心情偏亮' },
      { group: 'base', q: '平时TA心里沉不沉？', left: '心里很少沉下去', right: '心里常常沉下去' },
      { group: 'per', q: '一点风吹草动，TA心里会不会立刻翻起来？', left: '很钝，天塌下来也不慌', right: '很薄，一点风吹草动就翻起来' },
      { group: 'per', q: '生气之后，TA多久能缓过来？', left: '很快就缓过来：气过一阵自己就散，不隔夜', right: '很久都缓不过来：嘴上说没事，那口气一直拖着' },
      { group: 'per', q: '新东西TA接不接？', left: '很抗拒新的：菜单换一道先皱眉', right: '很愿意试新的：没想法也先上手再说' },
      { group: 'per', q: 'TA按不按计划来？', left: '很随性：说好的时间能拖就拖', right: '很刻板：行程表精确到分钟' },
      { group: 'per', q: '有人凑近你，TA会不会受不了？', left: '很大度：谁来凑近都无所谓', right: '很爱吃醋：多看你一眼都要问到底' },
      { group: 'per', q: 'TA平时精力足不足、耐不耐累？', left: '很容易累，需要多休息', right: '很能撑，不容易累' },
      { group: 'per', q: 'TA容不容易被身边的环境带动？', left: '不太受外界影响', right: '很容易被环境带动' },
    ];
    const RACE_SYSTEMS = [
      {
        key: 'arknights',
        label: '明日方舟',
        races: ['阿戈尔', '萨卡兹', '萨科塔', '菲林', '鲁珀', '佩洛', '沃尔珀', '卡普里尼', '埃拉菲亚', '杜林', '阿斯兰', '乌萨斯', '库兰塔', '黎博利', '卡特斯', '瓦伊凡', '萨弗拉', '曼提柯', '鬼', '龙', '扎拉克', '匹特拉姆', '安努拉', '阿纳缇', '阿达克利斯', '伊特拉', '瑞柏巴', '奇美拉', '机器人', '塞拉托'],
      },
    ];
    const RACE_NOTES = {
      '明日方舟-阿戈尔': '人形，体表没有明显的动物或非人特征；耐得住水压，能在水下呼吸与交谈。',
      '明日方舟-萨卡兹': '人形，长着尖耳与形状奇特的角。',
      '明日方舟-萨科塔': '人形，头顶有悬浮的光环，背后有晶体状的光翼；光环与光翼都没有实体。',
      '明日方舟-菲林': '人形，头顶长着猫科的耳朵。',
      '明日方舟-卡特斯': '人形，头顶有一对长耳，身后有短小的尾巴。',
      '明日方舟-鲁珀': '人形，长着灰狼的耳朵与尾巴。',
      '明日方舟-沃尔珀': '人形，长着较尖的狐狸耳朵与蓬松的尾巴。',
      '明日方舟-佩洛': '人形，长着家犬的耳朵与尾巴。',
      '明日方舟-卡普里尼': '人形，头顶有较长的角，身后有较短的尾巴。',
      '明日方舟-埃拉菲亚': '人形，长着鹿的耳朵。',
      '明日方舟-杜林': '人形，身材极其矮小，长着尖耳。',
      '明日方舟-阿斯兰': '人形，长着狮子的耳朵与尾巴，尾巴末端带鬃毛。',
      '明日方舟-乌萨斯': '人形，头顶有较圆的熊耳，身后有短尾。',
      '明日方舟-库兰塔': '人形，长着类似马的较长耳朵与多毛的尾巴。',
      '明日方舟-黎博利': '人形，头发里混着类似鸟的羽毛。',
      '明日方舟-瓦伊凡': '人形，长着异形的角与尾巴。',
      '明日方舟-萨弗拉': '人形，长着尖耳，身后有覆鳞的尾巴。',
      '明日方舟-曼提柯': '人形，长着尖耳与巨大的蝎尾，头顶有膜状的翅。',
      '明日方舟-鬼': '人形，头顶长着肉质的角。',
      '明日方舟-龙': '人形，头顶有角，身后有覆鳞带鬃毛的尾巴。',
      '明日方舟-扎拉克': '人形，长着圆耳与一条尾巴，体型偏小。',
      '明日方舟-匹特拉姆': '人形，没有尾巴、角、鳞片等明显特征。',
      '明日方舟-安努拉': '人形，瞳孔类似蛙类。',
      '明日方舟-阿纳缇': '人形，长着鼬类的耳朵与尾巴。',
      '明日方舟-阿达克利斯': '人形，身后长着覆硬鳞的粗大尾巴。',
      '明日方舟-伊特拉': '人形，不长角；外形与马、鹿、羊的种族相近。',
      '明日方舟-瑞柏巴': '人形，长着较大的、带绒毛的耳朵与尾巴。',
      '明日方舟-奇美拉': '人形，同时带有多个种族的特征。',
      '明日方舟-塞拉托': '人形，头部长着肉质的角，体格坚韧、身材高大。',
    };
    const NATURES = ['山地', '内陆平原', '海洋性', '高纬'];
    const CULTURES = ['孤居', '乡镇', '城市', '府邸'];
    const STEP_TITLES = ['角色基本信息', '你', '世界设置', '关系位置、底色、性格', '外貌、习惯、初始记忆', '确认'];

    /** 最近一次 apply 的客户端上下文（点击时再读取 uiWorkspace，服务后到也能用）。 */
    let clientContext = null;

    function errorText(error) {
      if (error === null || error === undefined) return '未知错误';
      const message = typeof error.message === 'string' && error.message !== '' ? error.message : String(error);
      const parts = [message];
      if (typeof error.code === 'string' && error.code !== '') parts.push(`（${error.code}）`);
      if (typeof error.fix === 'string' && error.fix !== '') parts.push(` 建议：${error.fix}`);
      return parts.join('');
    }

    function isAbortError(error) {
      return error !== null && error !== undefined && (error.name === 'AbortError' || error.code === 20);
    }

    function axisIdOf(index) {
      return index < 8 ? `S${index + 1}` : `P${index - 7}`;
    }

    function formatAxisValue(rawValue) {
      const value = Number(rawValue);
      if (!Number.isFinite(value)) return '0.00';
      const rounded = Number(value.toFixed(2));
      if (rounded === 0) return '0.00';
      return `${rounded > 0 ? '+' : ''}${rounded.toFixed(2)}`;
    }

    function splitTags(text) {
      return String(text === undefined || text === null ? '' : text)
        .split(/[\n,，、]/u)
        .map((item) => item.trim())
        .filter((item) => item !== '');
    }

    function listToText(value) {
      if (Array.isArray(value)) return value.filter((item) => typeof item === 'string').join('、');
      return typeof value === 'string' ? value : '';
    }

    function textOf(value) {
      return typeof value === 'string' ? value : '';
    }

    function countLines(text) {
      return String(text === undefined || text === null ? '' : text)
        .split(/\r?\n/u)
        .filter((line) => line.trim() !== '').length;
    }

    function raceValueOf(form) {
      if (form.raceMode === 'system') {
        const system = RACE_SYSTEMS.find((item) => item.key === form.raceSystem) || RACE_SYSTEMS[0];
        return form.raceName ? `${system.label}-${form.raceName}` : '';
      }
      return form.raceMode === 'custom' ? form.raceCustom.trim() : '';
    }

    function raceNoteOf(form) {
      return RACE_NOTES[raceValueOf(form)] || '';
    }

    async function requestJson(path, options, signal) {
      const opts = options || {};
      const headers = { accept: 'application/json' };
      if (opts.body !== undefined) headers['content-type'] = 'application/json';
      if (opts.headers) Object.assign(headers, opts.headers);
      const response = await fetch(path, {
        cache: 'no-store',
        ...opts,
        signal,
        headers,
      });
      let raw = '';
      try {
        raw = await response.text();
      } catch (error) {
        if (isAbortError(error)) throw error;
        raw = '';
      }
      let body = {};
      if (raw !== '') {
        try {
          body = JSON.parse(raw);
        } catch {
          body = { ok: false, code: 'INVALID_RESPONSE', message: raw.slice(0, 200) };
        }
      }
      if (!response.ok || (body && body.ok === false)) {
        const error = new Error((body && (body.message || body.error)) || `HTTP ${response.status}`);
        error.status = response.status;
        error.code = (body && body.code) || `HTTP_${response.status}`;
        error.retryable = Boolean(body && body.retryable === true);
        error.fix = body && body.fix;
        error.detail = body && body.detail;
        error.body = body;
        throw error;
      }
      return body;
    }

    /**
     * 已核实用法：ctx.uiWorkspace.openSession(sessionId)（会话 id 字符串）。
     * 找不到服务或调用抛错时返回可见降级信息，不猜测其它 SessionTarget 形状。
     */
    function tryOpenSession(ctx, sessionId) {
      if (typeof sessionId !== 'string' || sessionId.trim() === '') {
        return { ok: false, reason: '缺少会话 ID，无法自动打开' };
      }
      try {
        let service = null;
        if (ctx && typeof ctx.get === 'function') {
          try { service = ctx.get('uiWorkspace') ?? null; } catch { service = null; }
        } else if (ctx && typeof ctx.get !== 'function') {
          try { service = ctx.uiWorkspace ?? null; } catch { service = null; }
        }
        if (service === null || service === undefined || typeof service.openSession !== 'function') {
          return { ok: false, reason: '当前客户端未提供 uiWorkspace.openSession，请手动打开或复制会话 ID' };
        }
        service.openSession(sessionId);
        return { ok: true };
      } catch (error) {
        return { ok: false, reason: `自动打开会话失败：${error instanceof Error ? error.message : String(error)}` };
      }
    }

    /**
     * 可选目录选择：ctx.get('uiWorkspace').pickDirectory（服务缺席时提示手动输入，不猜其它形状）。
     * 返回值兼容 string 或 { path | directory | dir | folder }。
     */
    async function tryPickDirectory(ctx, currentPath) {
      try {
        let service = null;
        if (ctx && typeof ctx.get === 'function') {
          try { service = ctx.get('uiWorkspace') ?? null; } catch { service = null; }
        } else if (ctx) {
          try { service = ctx.uiWorkspace ?? null; } catch { service = null; }
        }
        if (service === null || service === undefined || typeof service.pickDirectory !== 'function') {
          return { ok: false, reason: '当前客户端未提供目录选择，请手动填写完整路径' };
        }
        const value = await service.pickDirectory({
          title: '选择共享工作区',
          ...(typeof currentPath === 'string' && currentPath.trim() !== '' ? { defaultPath: currentPath.trim() } : {}),
        });
        const picked = typeof value === 'string'
          ? value
          : (value && (value.path || value.directory || value.dir || value.folder)) || '';
        if (typeof picked !== 'string' || picked.trim() === '') return { ok: false, reason: '' };
        return { ok: true, path: picked.trim() };
      } catch (error) {
        return { ok: false, reason: `选择目录失败：${error instanceof Error ? error.message : String(error)}` };
      }
    }

    async function copyClipboard(text) {
      try {
        if (typeof navigator !== 'undefined' && navigator && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(text);
          return true;
        }
      } catch { /* 落到下方失败提示 */ }
      return false;
    }

    function emptyCreateForm() {
      return {
        name: '',
        sex: '',
        raceMode: '',
        raceSystem: 'arknights',
        raceName: '',
        raceCustom: '',
        age: '',
        callTas: '',
        userName: '',
        userSex: '',
        userBirth: '',
        callYous: '',
        taIsWho: '',
        iAmWho: '',
        worldSync: false,
        nature: '',
        culture: '',
        axes: AXES.map(() => 0),
        axesTouched: AXES.map(() => false),
        appearance: '',
        habit: '',
        memory: '',
      };
    }

    function stepIssue(form, step) {
      if (step === 1) {
        const typed = form.name.trim();
        if (typed !== '') {
          const len = Array.from(typed).length;
          if (len < 2 || len > 12) return `名字要么留空，要么 2–12 字（现在 ${len} 字）`;
        }
        if (form.sex === '') return '还缺生理性别';
        if (String(form.age).trim() === '') return '还缺创生年龄';
        const age = Number(form.age);
        if (!Number.isFinite(age) || age < 0 || !Number.isInteger(age)) return '创生年龄要填 0 或正整数';
        return '';
      }
      if (step === 3) {
        if (form.nature === '' || form.culture === '') return '请选择世界设置的自然与人文';
        return '';
      }
      if (step === 4) {
        const missing = AXES.filter((_, index) => !form.axesTouched[index]
          || !Number.isFinite(form.axes[index]) || form.axes[index] < -3 || form.axes[index] > 3);
        if (missing.length > 0) return `15 根轴都要拖一下（还有 ${missing.length} 根没拖）`;
        return '';
      }
      return '';
    }

    function overallIssue(form) {
      for (let step = 1; step <= 6; step += 1) {
        const issue = stepIssue(form, step);
        if (issue !== '') return `第 ${step} 步（${STEP_TITLES[step - 1]}）：${issue}`;
      }
      return '';
    }

    function buildCreatePayload(form) {
      return {
        name: form.name.trim(),
        sex: form.sex,
        age: Number(form.age),
        race: {
          mode: form.raceMode,
          system: form.raceSystem,
          name: form.raceName,
          custom: form.raceCustom.trim(),
        },
        callTas: splitTags(form.callTas),
        user: {
          name: form.userName.trim(),
          sex: form.userSex,
          birthday: form.userBirth.trim(),
          callYou: splitTags(form.callYous),
        },
        taIsWho: splitTags(form.taIsWho),
        iAmWho: splitTags(form.iAmWho),
        world: {
          sync: form.worldSync === true,
          mode: form.worldSync ? 'sync' : 'manual',
          nature: form.nature,
          culture: form.culture,
        },
        axes: Object.fromEntries(AXES.map((_, index) => [axisIdOf(index), form.axes[index]])),
        axesTouched: Object.fromEntries(AXES.map((_, index) => [axisIdOf(index), form.axesTouched[index] === true])),
        appearance: form.appearance.trim(),
        habit: form.habit.trim(),
        memory: form.memory,
      };
    }

    function termsFrom(value) {
      const arr = Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];
      return [arr[0] || '', arr[1] || '', arr[2] || ''];
    }

    function makeEditFields(editable) {
      const dead = editable.deadArchive && typeof editable.deadArchive === 'object' ? editable.deadArchive : {};
      const deadFields = dead.fields && typeof dead.fields === 'object' ? dead.fields : {};
      const identityFields = editable.identity && editable.identity.fields && typeof editable.identity.fields === 'object'
        ? editable.identity.fields : {};
      const personaBlocks = editable.personaBlocks && editable.personaBlocks.blocks && typeof editable.personaBlocks.blocks === 'object'
        ? editable.personaBlocks.blocks : {};
      const archiveBlocks = editable.archive && editable.archive.blocks && typeof editable.archive.blocks === 'object'
        ? editable.archive.blocks : {};
      const draft = editable.draft && typeof editable.draft === 'object' ? editable.draft : {};
      const personaTerms = termsFrom(personaBlocks.address_terms);
      const archiveTerms = termsFrom(archiveBlocks.address_terms);
      return {
        deadPersona: textOf(dead.persona),
        deadName: textOf(deadFields.name),
        deadSelfClaim: textOf(deadFields.self_claim),
        deadBirthday: textOf(deadFields.birthday),
        deadPersonName: textOf(deadFields.user_name),
        deadPersonGender: textOf(deadFields.user_gender),
        deadPersonBirthMonth: textOf(deadFields.user_birth_month),
        prose: textOf(draft.prose),
        identitySex: textOf(identityFields.sex),
        identityRace: textOf(identityFields.race),
        identityBornAt: textOf(identityFields.bornAt),
        identityAgeAtBirth: textOf(identityFields.ageAtBirth),
        identityAppearance: textOf(identityFields.appearance),
        personaTrait: textOf(personaBlocks.trait),
        personaDrive: textOf(personaBlocks.drive),
        personaSelfConcept: textOf(personaBlocks.self_concept_seed),
        personaSafeRules: textOf(personaBlocks.safe_rules),
        personaNoticeWhitelist: listToText(personaBlocks.notice_whitelist),
        personaRelationAnchor: listToText(personaBlocks.relation_anchor),
        personaDesiredAddresses: listToText(personaBlocks.desired_addresses),
        personaTermA: personaTerms[0],
        personaTermB: personaTerms[1],
        personaTermC: personaTerms[2],
        archiveTrait: textOf(archiveBlocks.trait),
        archiveIdentity: textOf(archiveBlocks.identity),
        archiveNoticeWhitelist: listToText(archiveBlocks.notice_whitelist),
        archiveUser: textOf(archiveBlocks.user),
        archiveTermA: archiveTerms[0],
        archiveTermB: archiveTerms[1],
        archiveTermC: archiveTerms[2],
      };
    }

    function buildEditPatchFromState(e) {
      const o = e.original;
      const patch = {};
      let changed = false;

      const deadChanged = e.deadPersona !== o.deadPersona
        || e.deadName !== o.deadName
        || e.deadSelfClaim !== o.deadSelfClaim
        || e.deadBirthday !== o.deadBirthday
        || e.deadPersonName !== o.deadPersonName
        || e.deadPersonGender !== o.deadPersonGender
        || e.deadPersonBirthMonth !== o.deadPersonBirthMonth;
      if (deadChanged) {
        patch.deadArchive = {
          persona: e.deadPersona,
          fields: {
            name: e.deadName.trim(),
            self_claim: e.deadSelfClaim.trim(),
            birthday: e.deadBirthday.trim(),
            user_name: e.deadPersonName.trim(),
            user_gender: e.deadPersonGender.trim(),
            user_birth_month: e.deadPersonBirthMonth.trim(),
          },
        };
        changed = true;
      }

      if (e.prose !== o.prose) {
        patch.draft = { prose: e.prose };
        changed = true;
      }

      const identityFields = {};
      const identityMap = [
        ['sex', 'identitySex'],
        ['race', 'identityRace'],
        ['bornAt', 'identityBornAt'],
        ['ageAtBirth', 'identityAgeAtBirth'],
        ['appearance', 'identityAppearance'],
      ];
      for (const [field, key] of identityMap) {
        if (e[key] !== o[key]) identityFields[field] = e[key].trim();
      }
      if (Object.keys(identityFields).length > 0) {
        patch.identity = { fields: identityFields };
        changed = true;
      }

      const personaKeys = {};
      const personaTextMap = [
        ['trait', 'personaTrait'],
        ['drive', 'personaDrive'],
        ['self_concept_seed', 'personaSelfConcept'],
        ['safe_rules', 'personaSafeRules'],
      ];
      for (const [blockKey, key] of personaTextMap) {
        if (e[key] !== o[key]) personaKeys[blockKey] = e[key].trim();
      }
      const personaListMap = [
        ['notice_whitelist', 'personaNoticeWhitelist'],
        ['relation_anchor', 'personaRelationAnchor'],
        ['desired_addresses', 'personaDesiredAddresses'],
      ];
      for (const [blockKey, key] of personaListMap) {
        if (e[key] !== o[key]) personaKeys[blockKey] = splitTags(e[key]);
      }
      if (e.personaTermA !== o.personaTermA || e.personaTermB !== o.personaTermB || e.personaTermC !== o.personaTermC) {
        const terms = [e.personaTermA.trim(), e.personaTermB.trim(), e.personaTermC.trim()];
        if (terms.some((item) => item === '')) throw new Error('人格区块的三路称呼都要填写');
        personaKeys.address_terms = terms;
      }
      if (Object.keys(personaKeys).length > 0) {
        patch.personaBlocks = { blocks: personaKeys };
        changed = true;
      }

      const archiveKeys = {};
      if (e.archiveTrait !== o.archiveTrait) archiveKeys.trait = e.archiveTrait.trim();
      if (e.archiveIdentity !== o.archiveIdentity) archiveKeys.identity = e.archiveIdentity.trim();
      if (e.archiveNoticeWhitelist !== o.archiveNoticeWhitelist) archiveKeys.notice_whitelist = splitTags(e.archiveNoticeWhitelist);
      if (e.archiveUser !== o.archiveUser) archiveKeys.user = e.archiveUser.trim();
      if (e.archiveTermA !== o.archiveTermA || e.archiveTermB !== o.archiveTermB || e.archiveTermC !== o.archiveTermC) {
        const terms = [e.archiveTermA.trim(), e.archiveTermB.trim(), e.archiveTermC.trim()];
        if (terms.some((item) => item === '')) throw new Error('档案正文区块的三路称呼都要填写');
        archiveKeys.address_terms = terms;
      }
      if (Object.keys(archiveKeys).length > 0) {
        patch.archive = { blocks: archiveKeys };
        changed = true;
      }

      return { patch, changed };
    }

    const CSS = `
.xinyun-admin-page { display: flex; flex-direction: column; gap: 18px; max-width: 760px; font-size: 13px; line-height: 1.5; color: var(--dsw-alias-label-primary); }
.xinyun-admin-page h2, .xinyun-admin-page h3 { margin: 0; font-weight: 600; }
.xinyun-admin-page h2 { font-size: 16px; line-height: 1.4; }
.xinyun-admin-page h3 { font-size: 13px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
.xinyun-admin-page p { margin: 0; }
.xinyun-admin-desc { font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-tertiary); }
.xinyun-admin-card { display: flex; flex-direction: column; gap: 10px; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-lg); padding: 12px 14px; background: var(--dsw-alias-bg-layer-2); }
.xinyun-admin-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
.xinyun-admin-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.xinyun-admin-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.xinyun-admin-button { box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; gap: 4px; height: 28px; padding: 0 10px; border: 0.5px solid var(--dsw-alias-border-l3); border-radius: var(--dsw-radius-sm); font: inherit; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-primary); background: transparent; cursor: pointer; }
.xinyun-admin-button:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.xinyun-admin-button:active:not(:disabled) { background: var(--dsw-alias-interactive-bg-active); }
.xinyun-admin-button:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 1px; }
.xinyun-admin-button:disabled { opacity: 0.5; cursor: default; }
.xinyun-admin-primary { border-color: transparent; background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); }
.xinyun-admin-primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover); }
.xinyun-admin-danger { color: var(--dsw-alias-state-error-primary); }
.xinyun-admin-badge { display: inline-flex; align-items: center; padding: 1px 8px; border-radius: 999px; font-size: 11px; line-height: 17px; font-weight: 500; white-space: nowrap; color: var(--dsw-alias-label-tertiary); border: 0.5px solid var(--dsw-alias-border-l4); }
.xinyun-admin-badge.is-ok { color: var(--dsw-alias-state-success-primary); border-color: transparent; background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 10%, transparent); }
.xinyun-admin-badge.is-warn { color: var(--dsw-alias-state-warn-primary); border-color: transparent; background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, transparent); }
.xinyun-admin-badge.is-error { color: var(--dsw-alias-state-error-primary); border-color: transparent; background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent); }
.xinyun-admin-error { font-size: 12px; line-height: 1.6; color: var(--dsw-alias-state-error-primary); }
.xinyun-admin-ok { font-size: 12px; line-height: 1.6; color: var(--dsw-alias-state-success-primary); }
.xinyun-admin-warn { font-size: 12px; line-height: 1.6; color: var(--dsw-alias-state-warn-primary); }
.xinyun-admin-hint { font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-tertiary); }
.xinyun-admin-mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; color: var(--dsw-alias-label-secondary); word-break: break-all; }
.xinyun-admin-form { display: flex; flex-direction: column; gap: 14px; }
.xinyun-admin-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; }
.xinyun-admin-field { display: flex; flex-direction: column; gap: 4px; font-size: 13px; color: var(--dsw-alias-label-primary); }
.xinyun-admin-field-label { font-size: 12px; font-weight: 500; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
.xinyun-admin-input, .xinyun-admin-select, .xinyun-admin-textarea { box-sizing: border-box; width: 100%; padding: 6px 10px; border: 0.5px solid var(--dsw-alias-border-l4); border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-3); font: inherit; font-size: 13px; line-height: 1.5; color: var(--dsw-alias-label-primary); }
.xinyun-admin-input, .xinyun-admin-select { height: 32px; }
.xinyun-admin-textarea { min-height: 72px; resize: vertical; }
.xinyun-admin-input::placeholder, .xinyun-admin-textarea::placeholder { color: var(--dsw-alias-label-dimmed); }
.xinyun-admin-input:focus-visible, .xinyun-admin-select:focus-visible, .xinyun-admin-textarea:focus-visible { outline: none; border-color: var(--dsw-alias-state-business-primary); }
.xinyun-admin-section { display: flex; flex-direction: column; gap: 10px; padding-top: 10px; border-top: 0.5px solid var(--dsw-alias-border-l2); }
.xinyun-admin-unsupported { font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-secondary); padding: 8px 10px; border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-3); }
.xinyun-admin-unsupported ul { margin: 4px 0 0; padding-left: 18px; }
.xinyun-admin-steps { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.xinyun-admin-step-chip { padding: 2px 8px; border-radius: 999px; border: 0.5px solid var(--dsw-alias-border-l4); font-size: 11px; line-height: 17px; color: var(--dsw-alias-label-tertiary); background: transparent; cursor: pointer; }
.xinyun-admin-step-chip.is-current { color: var(--dsw-alias-label-primary); border-color: var(--dsw-alias-state-business-primary); background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 10%, transparent); }
.xinyun-admin-step-chip.is-done { color: var(--dsw-alias-state-success-primary); border-color: transparent; background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 10%, transparent); }
.xinyun-admin-seg { display: flex; flex-wrap: wrap; gap: 6px; }
.xinyun-admin-seg-btn { box-sizing: border-box; height: 28px; padding: 0 10px; border: 0.5px solid var(--dsw-alias-border-l3); border-radius: var(--dsw-radius-sm); font: inherit; font-size: 12px; color: var(--dsw-alias-label-primary); background: transparent; cursor: pointer; }
.xinyun-admin-seg-btn.is-on { border-color: transparent; background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); }
.xinyun-admin-axis-group { display: flex; flex-direction: column; gap: 8px; }
.xinyun-admin-axis-title { font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
.xinyun-admin-axis { display: flex; flex-direction: column; gap: 4px; padding: 8px 10px; border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-3); }
.xinyun-admin-axis-head { display: flex; justify-content: space-between; gap: 8px; }
.xinyun-admin-axis-q { font-weight: 500; }
.xinyun-admin-axis-ends { font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.xinyun-admin-axis-body { display: flex; align-items: center; gap: 8px; }
.xinyun-admin-range { flex: 1; }
.xinyun-admin-axis-val { min-width: 44px; text-align: right; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.xinyun-admin-confirm-list { display: flex; flex-direction: column; gap: 6px; }
.xinyun-admin-confirm-line { display: flex; justify-content: space-between; gap: 12px; padding: 4px 0; border-bottom: 0.5px solid var(--dsw-alias-border-l2); }
.xinyun-admin-confirm-key { color: var(--dsw-alias-label-secondary); }
.xinyun-idle-overlay { position: fixed; right: 16px; bottom: 16px; z-index: 60; box-sizing: border-box; display: flex; flex-direction: column; gap: 8px; width: min(320px, calc(100vw - 32px)); max-height: min(420px, calc(100vh - 32px)); overflow-y: auto; padding: 12px 14px; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-lg); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font-size: 12px; line-height: 1.5; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.16); }
.xinyun-idle-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.xinyun-idle-title { font-size: 13px; font-weight: 600; }
.xinyun-idle-group { display: flex; flex-direction: column; gap: 6px; padding-top: 6px; border-top: 0.5px solid var(--dsw-alias-border-l2); }
.xinyun-idle-name { font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
.xinyun-idle-line { display: flex; flex-direction: column; gap: 4px; }
.xinyun-idle-text { margin: 0; white-space: pre-wrap; word-break: break-word; }
`;

    function Field(props) {
      return h(
        'div',
        { className: 'xinyun-admin-field' },
        h('span', { className: 'xinyun-admin-field-label' }, props.label),
        props.hint ? h('span', { className: 'xinyun-admin-hint' }, props.hint) : null,
        props.children,
      );
    }

    function Input(props) {
      return h('input', {
        className: 'xinyun-admin-input',
        type: props.type || 'text',
        value: props.value,
        placeholder: props.placeholder,
        disabled: props.disabled === true,
        maxLength: props.maxLength,
        min: props.min,
        max: props.max,
        onChange: props.onChange,
      });
    }

    function TextArea(props) {
      return h('textarea', {
        className: 'xinyun-admin-textarea',
        value: props.value,
        placeholder: props.placeholder,
        rows: props.rows || 3,
        disabled: props.disabled === true,
        onChange: props.onChange,
      });
    }

    function Select(props) {
      const options = Array.isArray(props.options) ? props.options : [];
      return h(
        'select',
        {
          className: 'xinyun-admin-select',
          value: props.value,
          disabled: props.disabled === true,
          onChange: props.onChange,
        },
        options.map((option) => h('option', { key: option.value, value: option.value }, option.label)),
      );
    }

    class ErrorBoundary extends React.Component {
      constructor(props) {
        super(props);
        this.state = { error: null };
      }

      static getDerivedStateFromError(error) {
        return { error };
      }

      render() {
        if (this.state.error) {
          return h(
            'div',
            { className: 'xinyun-admin-page' },
            h('h2', null, '心云档案'),
            h('p', { className: 'xinyun-admin-error' }, `页面渲染出错：${errorText(this.state.error)}`),
          );
        }
        return this.props.children;
      }
    }

    function XinyunPage() {
      const [phase, setPhase] = React.useState('loading');
      const [archives, setArchives] = React.useState([]);
      const [error, setError] = React.useState('');
      const [notice, setNotice] = React.useState('');
      const [busy, setBusy] = React.useState('');
      const [mode, setMode] = React.useState('list');
      const [form, setForm] = React.useState(emptyCreateForm);
      const [step, setStep] = React.useState(1);
      const [editState, setEditState] = React.useState(null);
      const [viewState, setViewState] = React.useState(null);
      const [idleState, setIdleState] = React.useState(null);
      const [deleteTarget, setDeleteTarget] = React.useState(null);
      const [navFallback, setNavFallback] = React.useState(null);
      const [copyStatus, setCopyStatus] = React.useState('');
      const [workspaceState, setWorkspaceState] = React.useState(null);
      const [workspacePathInput, setWorkspacePathInput] = React.useState('');
      const [workspaceTitleInput, setWorkspaceTitleInput] = React.useState('');
      const [workspaceError, setWorkspaceError] = React.useState('');

      const abortRef = React.useRef(new Map());
      // 每个请求通道独立取消：loadWorkspace 与 loadArchives 并发时不能互相 abort。
      const startRequest = React.useCallback((channel = 'page') => {
        const previous = abortRef.current.get(channel);
        if (previous !== undefined) {
          try { previous.abort(); } catch { /* 已结束 */ }
        }
        const controller = new AbortController();
        abortRef.current.set(channel, controller);
        return controller;
      }, []);

      React.useEffect(() => () => {
        for (const controller of abortRef.current.values()) {
          try { controller.abort(); } catch { /* 卸载时忽略 */ }
        }
        abortRef.current.clear();
      }, []);

      const loadArchives = React.useCallback(async () => {
        const controller = startRequest('archives');
        setPhase((prev) => (prev === 'ready' ? prev : 'loading'));
        setError('');
        try {
          const body = await requestJson(`${API_BASE}/archives`, { method: 'GET' }, controller.signal);
          if (controller.signal.aborted) return;
          setArchives(Array.isArray(body.archives) ? body.archives : []);
          setPhase('ready');
        } catch (caught) {
          if (isAbortError(caught) || controller.signal.aborted) return;
          setError(errorText(caught));
          setPhase('error');
        }
      }, [startRequest]);

      const loadWorkspace = React.useCallback(async () => {
        const controller = startRequest('workspace');
        setWorkspaceError('');
        try {
          const body = await requestJson(`${API_BASE}/workspace`, { method: 'GET' }, controller.signal);
          if (controller.signal.aborted) return;
          const ws = body && body.workspace && typeof body.workspace === 'object' ? body.workspace : {};
          const nextPath = typeof ws.path === 'string' ? ws.path : '';
          const nextTitle = typeof ws.title === 'string' ? ws.title : '';
          setWorkspaceState({
            path: nextPath,
            title: nextTitle,
            workspaceId: ws.workspaceId || null,
            canChange: ws.canChange === true,
            reason: typeof ws.reason === 'string' ? ws.reason : '',
            archiveCount: Number.isInteger(ws.archiveCount) ? ws.archiveCount : 0,
            sessionCount: Number.isInteger(ws.sessionCount) ? ws.sessionCount : 0,
            configured: ws.configured !== false,
            source: typeof ws.source === 'string' ? ws.source : '',
          });
          setWorkspacePathInput(nextPath);
          setWorkspaceTitleInput(nextTitle);
        } catch (caught) {
          if (isAbortError(caught) || controller.signal.aborted) return;
          setWorkspaceError(errorText(caught));
        }
      }, [startRequest]);

      React.useEffect(() => {
        void (async () => {
          await loadWorkspace();
          await loadArchives();
        })();
      }, [loadWorkspace, loadArchives]);

      const refreshAll = async () => {
        await loadWorkspace();
        await loadArchives();
      };

      const chooseWorkspaceDirectory = async () => {
        if (busy !== '') return;
        const picked = await tryPickDirectory(clientContext, workspacePathInput.trim() || (workspaceState && workspaceState.path) || '');
        if (!picked.ok) {
          if (picked.reason !== '') setWorkspaceError(picked.reason);
          return;
        }
        setWorkspaceError('');
        setWorkspacePathInput(picked.path);
      };

      const saveWorkspace = async () => {
        if (busy !== '') return;
        const nextPath = workspacePathInput.trim();
        if (nextPath === '') {
          setWorkspaceError('请填写共享工作区的完整绝对路径（或点击「选择目录」）');
          return;
        }
        setError('');
        setNotice('');
        setWorkspaceError('');
        const controller = startRequest();
        setBusy('workspace-save');
        try {
          const payload = { path: nextPath };
          const nextTitle = workspaceTitleInput.trim();
          if (nextTitle !== '') payload.title = nextTitle;
          const body = await requestJson(`${API_BASE}/workspace`, {
            method: 'POST',
            body: JSON.stringify(payload),
          }, controller.signal);
          const ws = body && body.workspace && typeof body.workspace === 'object' ? body.workspace : {};
          setWorkspaceState({
            path: typeof ws.path === 'string' ? ws.path : nextPath,
            title: typeof ws.title === 'string' ? ws.title : nextTitle,
            workspaceId: ws.workspaceId || null,
            canChange: ws.canChange === true,
            reason: typeof ws.reason === 'string' ? ws.reason : '',
            archiveCount: Number.isInteger(ws.archiveCount) ? ws.archiveCount : 0,
            sessionCount: Number.isInteger(ws.sessionCount) ? ws.sessionCount : 0,
            configured: ws.configured !== false,
            source: typeof ws.source === 'string' ? ws.source : '',
          });
          setWorkspacePathInput(typeof ws.path === 'string' ? ws.path : nextPath);
          setWorkspaceTitleInput(typeof ws.title === 'string' ? ws.title : nextTitle);
          setNotice(body.changed === true ? '共享工作区已保存并立即生效；之后重启/重载仍沿用' : '共享工作区设置未变化（已是当前设置）');
          await loadArchives();
        } catch (caught) {
          if (isAbortError(caught) || controller.signal.aborted) return;
          setWorkspaceError(errorText(caught));
        } finally {
          setBusy('');
        }
      };

      const setFormField = (key) => (event) => {
        const value = event && event.target ? event.target.value : event;
        setForm((prev) => ({ ...prev, [key]: value }));
      };

      const setFormFlag = (key, value) => {
        setForm((prev) => ({ ...prev, [key]: value }));
      };

      const setEditField = (key) => (event) => {
        const value = event && event.target ? event.target.value : event;
        setEditState((prev) => (prev === null ? prev : { ...prev, [key]: value }));
      };

      const onAxisChange = (index, rawValue) => {
        const parsed = Number(rawValue);
        if (!Number.isFinite(parsed)) return;
        const clamped = parsed > 3 ? 3 : parsed < -3 ? -3 : parsed;
        const value = Number(clamped.toFixed(2)) === 0 ? 0 : Number(clamped.toFixed(2));
        setForm((prev) => {
          const axes = prev.axes.slice();
          const axesTouched = prev.axesTouched.slice();
          axes[index] = value;
          axesTouched[index] = true;
          return { ...prev, axes, axesTouched };
        });
      };

      const openSessionFor = (body, archiveName, archiveId) => {
        const navigation = body && body.navigation ? body.navigation : null;
        const sessionId = (navigation && navigation.sessionId) || (body && body.sessionId) || null;
        if (typeof sessionId !== 'string' || sessionId === '') {
          setNavFallback({
            archiveId,
            archiveName,
            sessionId: null,
            message: '操作成功，但响应未提供会话 ID；请稍后在列表中刷新查看',
          });
          return;
        }
        const opened = tryOpenSession(clientContext, sessionId);
        setCopyStatus('');
        if (opened.ok) {
          setNavFallback(null);
          setNotice(`档案「${archiveName}」已就绪，正在进入会话`);
        } else {
          setNavFallback({ archiveId, archiveName, sessionId, message: opened.reason });
        }
      };

      const openExistingArchive = (archive) => {
        setError('');
        setNotice('');
        const sessionId = (archive.navigation && archive.navigation.sessionId)
          || archive.primarySessionId
          || (archive.binding && archive.binding.activeSessionId)
          || null;
        const opened = tryOpenSession(clientContext, sessionId);
        setCopyStatus('');
        if (opened.ok) {
          setNavFallback(null);
          setNotice(`已打开会话「${archive.name || archive.id}」`);
        } else {
          setNavFallback({
            archiveId: archive.id || archive.archiveId || '',
            archiveName: archive.name || archive.id || '',
            sessionId: typeof sessionId === 'string' ? sessionId : null,
            message: opened.reason,
          });
        }
      };

      const createArchive = async () => {
        if (busy !== '') return;
        setError('');
        setNotice('');
        setNavFallback(null);
        const issue = overallIssue(form);
        if (issue !== '') {
          setError(issue);
          return;
        }
        const controller = startRequest();
        setBusy('create');
        try {
          const f = form;
          const payload = buildCreatePayload(f);
          const created = await requestJson(`${API_BASE}/archives/human`, {
            method: 'POST',
            body: JSON.stringify(payload),
          }, controller.signal);
          const archiveId = created.archiveId || created.id || '';
          const savedName = created.name || f.name.trim() || '未命名';
          setForm(emptyCreateForm());
          setStep(1);
          setMode('list');
          setNotice(`档案「${savedName}」已创建并封存`);
          openSessionFor(created, savedName, archiveId);
          await loadArchives();
        } catch (caught) {
          if (isAbortError(caught) || controller.signal.aborted) return;
          setError(errorText(caught));
        } finally {
          setBusy('');
        }
      };

      const createMigration = async () => {
        if (busy !== '') return;
        setError('');
        setNotice('');
        setNavFallback(null);
        const controller = startRequest();
        setBusy('migration');
        try {
          const created = await requestJson(`${API_BASE}/archives/migration`, {
            method: 'POST',
            body: JSON.stringify({}),
          }, controller.signal);
          const archiveId = created.archiveId || created.id || '';
          const savedName = created.name || '未命名';
          setMode('list');
          setNotice(`白板档案「${savedName}」已创建：她会在里面把自己写完，封存后这个会话直接成为她`);
          openSessionFor(created, savedName, archiveId);
          await loadArchives();
        } catch (caught) {
          if (isAbortError(caught) || controller.signal.aborted) return;
          setError(errorText(caught));
        } finally {
          setBusy('');
        }
      };

      const copyMigrationGuide = async () => {
        if (busy !== '') return;
        setError('');
        setNotice('');
        const controller = startRequest();
        setBusy('guide');
        try {
          const body = await requestJson(`${API_BASE}/migration-guide`, { method: 'GET' }, controller.signal);
          const guide = typeof body.guide === 'string' ? body.guide : '';
          if (guide === '') throw new Error('迁移指导为空');
          const copied = await copyClipboard(guide);
          setNotice(copied
            ? '迁移指导已复制，可以交给已有的角色；也可以直接点「白板迁移」让她在新档案里写。'
            : '复制失败：请检查浏览器剪贴板权限，或直接使用「白板迁移」。');
        } catch (caught) {
          if (isAbortError(caught) || controller.signal.aborted) return;
          setError(errorText(caught));
        } finally {
          setBusy('');
        }
      };

      const openArchiveView = async (archive) => {
        if (busy !== '') return;
        setError('');
        setNotice('');
        setNavFallback(null);
        const controller = startRequest();
        setBusy('view-load');
        try {
          const id = archive.id || archive.archiveId;
          if (typeof id !== 'string' || id === '') throw new Error('档案缺少标识');
          const encodedId = encodeURIComponent(id);
          const info = await requestJson(`${API_BASE}/archives/${encodedId}/view`, { method: 'GET' }, controller.signal);
          let idle = null;
          let idleError = '';
          try {
            const idleBody = await requestJson(`${API_BASE}/archives/${encodedId}/idle`, { method: 'GET' }, controller.signal);
            idle = idleBody && idleBody.idle ? idleBody.idle : null;
            if (idle === null) idleError = '空闲状态数据为空';
          } catch (caught) {
            if (isAbortError(caught) || controller.signal.aborted) throw caught;
            idle = null;
            idleError = errorText(caught);
          }
          if (controller.signal.aborted) return;
          setViewState({ archiveName: archive.name || '未命名', view: info.view || {} });
          setIdleState({ archiveId: id, idle, error: idleError });
          setMode('view');
        } catch (caught) {
          if (isAbortError(caught) || controller.signal.aborted) return;
          setError(errorText(caught));
        } finally {
          setBusy('');
        }
      };

      const actIdleConsent = async (entry, decision) => {
        if (busy !== '' || idleState === null || typeof idleState.archiveId !== 'string') return;
        const target = typeof entry === 'string' ? { tool: entry } : (entry || {});
        const capabilityId = typeof target.capabilityId === 'string' && target.capabilityId !== '' ? target.capabilityId : null;
        const tool = typeof target.tool === 'string' && target.tool !== '' ? target.tool : null;
        const label = typeof target.label === 'string' && target.label !== '' ? target.label : (capabilityId || tool || '能力');
        setError('');
        setNotice('');
        const controller = startRequest();
        setBusy('idle-consent');
        try {
          const body = await requestJson(`${API_BASE}/archives/${encodeURIComponent(idleState.archiveId)}/idle-consent`, {
            method: 'POST',
            body: JSON.stringify(capabilityId === null ? { tool, decision } : {
              capabilityId, ...(tool === null ? {} : { tool }), label, decision,
            }),
          }, controller.signal);
          if (controller.signal.aborted) return;
          if (body && body.idle) {
            setIdleState({ archiveId: idleState.archiveId, idle: body.idle, error: '' });
          }
          setNotice(decision === 'grant'
            ? `已同意她在空闲时使用能力「${label}」`
            : `已拒绝/撤销能力「${label}」`);
        } catch (caught) {
          if (isAbortError(caught) || controller.signal.aborted) return;
          setError(errorText(caught));
        } finally {
          if (!controller.signal.aborted) setBusy('');
        }
      };

      const ackIdleEntry = async (index) => {
        if (busy !== '' || idleState === null || typeof idleState.archiveId !== 'string') return;
        setError('');
        setNotice('');
        const controller = startRequest();
        setBusy('idle-ack');
        try {
          const body = await requestJson(`${API_BASE}/archives/${encodeURIComponent(idleState.archiveId)}/idle-outbox/ack`, {
            method: 'POST',
            body: JSON.stringify({ indices: [index] }),
          }, controller.signal);
          if (controller.signal.aborted) return;
          if (body && body.idle) {
            setIdleState({ archiveId: idleState.archiveId, idle: body.idle, error: '' });
          }
          setNotice('已把该条待说消息标为已读（不会自动写入对话）');
        } catch (caught) {
          if (isAbortError(caught) || controller.signal.aborted) return;
          setError(errorText(caught));
        } finally {
          if (!controller.signal.aborted) setBusy('');
        }
      };

      const startEdit = async (archive) => {
        if (busy !== '') return;
        setError('');
        setNotice('');
        setNavFallback(null);
        const controller = startRequest();
        setBusy('edit-load');
        try {
          const id = archive.id || archive.archiveId;
          if (typeof id !== 'string' || id === '') throw new Error('档案缺少 id');
          const encodedId = encodeURIComponent(id);
          const info = await requestJson(`${API_BASE}/archives/${encodedId}/editable`, { method: 'GET' }, controller.signal);
          const editableInfo = info.editable || {};
          if (editableInfo.editSupported !== true) {
            const reason = (editableInfo.blocked && editableInfo.blocked.reason)
              || '该档案尚未封存，请在列表新建；当前编辑仅支持已封存档案';
            setNotice(reason);
            return;
          }
          const begun = await requestJson(`${API_BASE}/archives/${encodedId}/edit/begin`, {
            method: 'POST',
            body: JSON.stringify({}),
          }, controller.signal);
          const editable = begun.editable || editableInfo.current || {};
          const fields = makeEditFields(editable);
          setEditState({
            archiveId: id,
            archiveName: archive.name || id,
            editId: begun.editId || null,
            draftRevision: begun.draftRevision,
            ...fields,
            original: { ...fields },
          });
          setMode('edit');
        } catch (caught) {
          if (isAbortError(caught) || controller.signal.aborted) return;
          setError(errorText(caught));
        } finally {
          setBusy('');
        }
      };

      const saveEdit = async () => {
        if (busy !== '' || editState === null) return;
        setError('');
        setNotice('');
        const controller = startRequest();
        setBusy('edit-save');
        try {
          const e = editState;
          const built = buildEditPatchFromState(e);
          if (!built.changed) {
            setNotice('没有改动需要保存');
            return;
          }
          if (typeof e.editId !== 'string' || e.editId === '') throw new Error('编辑草稿缺少 editId');
          const encodedId = encodeURIComponent(e.archiveId);
          const stepBody = await requestJson(`${API_BASE}/archives/${encodedId}/edit/step`, {
            method: 'POST',
            body: JSON.stringify({
              editId: e.editId,
              ...(Number.isInteger(e.draftRevision) ? { draftRevision: e.draftRevision } : {}),
              ...built.patch,
            }),
          }, controller.signal);
          const nextRevision = stepBody.draftRevision;
          await requestJson(`${API_BASE}/archives/${encodedId}/edit/commit`, {
            method: 'POST',
            body: JSON.stringify({
              editId: stepBody.editId || e.editId,
              ...(Number.isInteger(nextRevision) ? { draftRevision: nextRevision } : {}),
            }),
          }, controller.signal);
          setEditState(null);
          setMode('list');
          setNotice(`档案「${e.archiveName}」编辑已保存；原会话、绑定与历史保留，下一轮生效`);
          await loadArchives();
        } catch (caught) {
          if (isAbortError(caught) || controller.signal.aborted) return;
          setError(errorText(caught));
        } finally {
          setBusy('');
        }
      };

      const cancelEdit = () => {
        if (busy !== '') return;
        setEditState(null);
        setMode('list');
        setError('');
        setNotice('');
      };

      const confirmDelete = async () => {
        if (busy !== '' || deleteTarget === null) return;
        const target = deleteTarget;
        const archive = target.archive;
        const confirmName = target.confirmName.trim();
        if (confirmName === '' || confirmName !== (archive.name || '')) {
          setError('请输入完整档案名以确认删除');
          return;
        }
        setError('');
        setNotice('');
        const controller = startRequest();
        setBusy('delete');
        try {
          const id = archive.id || archive.archiveId;
          const body = await requestJson(`${API_BASE}/archives/${encodeURIComponent(id)}`, {
            method: 'DELETE',
            body: JSON.stringify({ confirm: true, confirmName }),
          }, controller.signal);
          setDeleteTarget(null);
          setEditState(null);
          setMode('list');
          setNotice(`档案「${archive.name || id}」${body.alreadyDeleted === true ? '已删除（幂等）' : '已移入回收站并移除索引'}`);
          await loadArchives();
        } catch (caught) {
          if (isAbortError(caught) || controller.signal.aborted) return;
          setError(errorText(caught));
        } finally {
          setBusy('');
        }
      };

      const retryOpenFallback = () => {
        if (navFallback === null || typeof navFallback.sessionId !== 'string') return;
        const opened = tryOpenSession(clientContext, navFallback.sessionId);
        if (opened.ok) {
          setNotice(`已打开会话「${navFallback.archiveName}」`);
          setNavFallback(null);
        } else {
          setNavFallback({ ...navFallback, message: opened.reason });
        }
      };

      const copyFallbackSessionId = async () => {
        if (navFallback === null || typeof navFallback.sessionId !== 'string') return;
        const copied = await copyClipboard(navFallback.sessionId);
        setCopyStatus(copied ? '已复制会话 ID' : '复制失败，请手动选中上方会话 ID 复制');
      };

      const statusBadge = (archive) => {
        const status = typeof archive.status === 'string' ? archive.status : 'error';
        const label = STATUS_LABELS[status] || status;
        const cls = status === 'ready' ? 'xinyun-admin-badge is-ok'
          : (status === 'failed' || status === 'frozen' || status === 'error' ? 'xinyun-admin-badge is-error' : 'xinyun-admin-badge is-warn');
        return h('span', { className: cls }, label);
      };

      const isBound = (archive) => {
        if (archive && archive.binding) {
          if (archive.binding.bound === true) return true;
          if (Array.isArray(archive.binding.boundSessionIds) && archive.binding.boundSessionIds.length > 0) return true;
        }
        return false;
      };

      const renderNavFallback = () => {
        if (navFallback === null) return null;
        return h(
          'section',
          { className: 'xinyun-admin-card' },
          h('h3', null, '进入会话'),
          h('p', { className: 'xinyun-admin-warn' }, `档案「${navFallback.archiveName || navFallback.archiveId}」：${navFallback.message}`),
          navFallback.sessionId
            ? h('p', { className: 'xinyun-admin-mono' }, `会话 ID：${navFallback.sessionId}`)
            : h('p', { className: 'xinyun-admin-hint' }, '暂无会话 ID'),
          h(
            'div',
            { className: 'xinyun-admin-actions' },
            navFallback.sessionId
              ? h('button', { type: 'button', className: 'xinyun-admin-button xinyun-admin-primary', onClick: retryOpenFallback }, '打开会话 ID')
              : null,
            navFallback.sessionId
              ? h('button', { type: 'button', className: 'xinyun-admin-button', onClick: () => { void copyFallbackSessionId(); } }, '复制会话 ID')
              : null,
            h('button', { type: 'button', className: 'xinyun-admin-button', onClick: () => { setNavFallback(null); setCopyStatus(''); } }, '关闭'),
          ),
          copyStatus === '' ? null : h('p', { className: 'xinyun-admin-hint' }, copyStatus),
        );
      };

      const renderStepHeader = () => {
        const doneCount = [1, 2, 3, 4, 5].filter((item) => stepIssue(form, item) === '').length;
        return h(
          'div',
          { className: 'xinyun-admin-steps' },
          [1, 2, 3, 4, 5, 6].map((item) => {
            const done = item <= 5 ? stepIssue(form, item) === '' : doneCount === 5;
            const cls = `xinyun-admin-step-chip${item === step ? ' is-current' : ''}${done ? ' is-done' : ''}`;
            return h(
              'button',
              {
                key: item,
                type: 'button',
                className: cls,
                disabled: busy !== '',
                onClick: () => { setError(''); setStep(item); },
              },
              `${item} ${STEP_TITLES[item - 1]}`,
            );
          }),
        );
      };

      const renderStepBody = () => {
        const disabled = busy !== '';
        if (step === 1) {
          const system = RACE_SYSTEMS.find((item) => item.key === form.raceSystem) || RACE_SYSTEMS[0];
          const note = raceNoteOf(form);
          return h(
            'div',
            { className: 'xinyun-admin-form' },
            h('p', { className: 'xinyun-admin-desc' }, '名字可以空着；生理性别和创生年龄必填。档案数据由软件在共享工作区下统一管理，无需选择位置。'),
            h('div', { className: 'xinyun-admin-grid' },
              h(Field, { label: '名字', hint: '2–12 字，可空；空着显示为「未命名」' },
                h(Input, { value: form.name, onChange: setFormField('name'), placeholder: '例如：小云', maxLength: 12, disabled })),
              h(Field, { label: '生理性别（必填）' },
                h(Select, {
                  value: form.sex,
                  onChange: setFormField('sex'),
                  disabled,
                  options: [
                    { value: '', label: '请选择' },
                    { value: '女', label: '女' },
                    { value: '男', label: '男' },
                    { value: '其他', label: '其他' },
                  ],
                })),
            ),
            h(Field, { label: '种族', hint: '不选、或选了体系但没选具体种族，都当作没填。' },
              h('div', { className: 'xinyun-admin-seg' },
                [['', '不选'], ['system', '从体系里选'], ['custom', '自己填']].map(([value, label]) => h(
                  'button',
                  {
                    key: value === '' ? 'none' : value,
                    type: 'button',
                    className: `xinyun-admin-seg-btn${form.raceMode === value ? ' is-on' : ''}`,
                    disabled,
                    onClick: () => setForm((prev) => ({ ...prev, raceMode: value })),
                  },
                  label,
                )),
              ),
              form.raceMode === 'system'
                ? h('div', { className: 'xinyun-admin-grid', style: { marginTop: '8px' } },
                    h(Select, {
                      value: form.raceSystem,
                      disabled,
                      onChange: (event) => setForm((prev) => ({ ...prev, raceSystem: event.target.value, raceName: '' })),
                      options: RACE_SYSTEMS.map((item) => ({ value: item.key, label: item.label })),
                    }),
                    h(Select, {
                      value: form.raceName,
                      disabled,
                      onChange: setFormField('raceName'),
                      options: [{ value: '', label: '未选' }].concat(system.races.map((item) => ({ value: item, label: item }))),
                    }),
                  )
                : null,
              form.raceMode === 'custom'
                ? h('div', { style: { marginTop: '8px' } },
                    h(Input, { value: form.raceCustom, onChange: setFormField('raceCustom'), placeholder: '随便写，例如：鲸鱼娘、赛博幽灵', disabled }))
                : null,
              note ? h('p', { className: 'xinyun-admin-hint' }, `她会先这样认识这个种族：${note}`) : null,
            ),
            h('div', { className: 'xinyun-admin-grid' },
              h(Field, { label: '创生日期', hint: '建档当天' },
                h(Input, { value: new Date().toISOString().slice(0, 10), disabled: true, onChange: () => {} })),
              h(Field, { label: '创生年龄（必填）' },
                h(Input, { value: form.age, onChange: setFormField('age'), type: 'number', min: 0, placeholder: '数字，例如：17', disabled })),
            ),
            h(Field, { label: '你怎么称呼TA', hint: '可以写多个，用逗号或顿号分隔' },
              h(Input, { value: form.callTas, onChange: setFormField('callTas'), placeholder: '例如：小云、云云', disabled })),
          );
        }
        if (step === 2) {
          return h(
            'div',
            { className: 'xinyun-admin-form' },
            h('p', { className: 'xinyun-admin-desc' }, '这一页都可以空着；空着时，你对她来说就是陌生人。'),
            h('div', { className: 'xinyun-admin-grid' },
              h(Field, { label: '名字' },
                h(Input, { value: form.userName, onChange: setFormField('userName'), placeholder: '你的名字', maxLength: 20, disabled })),
              h(Field, { label: '生理性别' },
                h(Select, {
                  value: form.userSex,
                  onChange: setFormField('userSex'),
                  disabled,
                  options: [
                    { value: '', label: '不填' },
                    { value: '女', label: '女' },
                    { value: '男', label: '男' },
                    { value: '其他', label: '其他' },
                  ],
                })),
            ),
            h('div', { className: 'xinyun-admin-grid' },
              h(Field, { label: '生日' },
                h(Input, { value: form.userBirth, onChange: setFormField('userBirth'), type: 'date', disabled })),
              h(Field, { label: 'TA怎么称呼你', hint: '她叫你什么？可以写多个，用逗号或顿号分隔' },
                h(Input, { value: form.callYous, onChange: setFormField('callYous'), placeholder: '例如：阿明、明明', disabled })),
            ),
            h('div', { className: 'xinyun-admin-grid' },
              h(Field, { label: '她把你当成什么人', hint: '她眼里你是什么，例如：主人、朋友' },
                h(Input, { value: form.taIsWho, onChange: setFormField('taIsWho'), placeholder: '例如：主人、朋友', disabled })),
              h(Field, { label: '你把她当成什么人', hint: '你眼里她是什么，例如：女仆、恋人' },
                h(Input, { value: form.iAmWho, onChange: setFormField('iAmWho'), placeholder: '例如：女仆、恋人', disabled })),
            ),
          );
        }
        if (step === 3) {
          const sync = form.worldSync === true;
          return h(
            'div',
            { className: 'xinyun-admin-form' },
            h('p', { className: 'xinyun-admin-desc' }, '现实同步只管地理与天气；时段始终按本地现实时钟。'),
            h(Field, { label: '世界来源' },
              h('div', { className: 'xinyun-admin-seg' },
                [['manual', '手动世界'], ['sync', '现实同步']].map(([value, label]) => h(
                  'button',
                  {
                    key: value,
                    type: 'button',
                    className: `xinyun-admin-seg-btn${(value === 'sync') === sync ? ' is-on' : ''}`,
                    disabled,
                    onClick: () => setFormFlag('worldSync', value === 'sync'),
                  },
                  label,
                )),
              ),
            ),
            h('p', { className: 'xinyun-admin-hint' }, '现实同步需要联网获取城市级 IP 定位与天气（只用于城市级定位与天气，不保存精确地址）；自然与人文仍必填。'),
            h('div', { className: 'xinyun-admin-grid' },
              h(Field, { label: '自然（必填）' },
                h(Select, {
                  value: form.nature,
                  onChange: setFormField('nature'),
                  disabled,
                  options: [{ value: '', label: '未选' }].concat(NATURES.map((item) => ({ value: item, label: item }))),
                })),
              h(Field, { label: '人文（必填）' },
                h(Select, {
                  value: form.culture,
                  onChange: setFormField('culture'),
                  disabled,
                  options: [{ value: '', label: '未选' }].concat(CULTURES.map((item) => ({ value: item, label: item }))),
                })),
            ),
            h(Field, { label: '时段' },
              h(Input, { value: '夜（本地时钟）', disabled: true, onChange: () => {} })),
          );
        }
        if (step === 4) {
          return h(
            'div',
            { className: 'xinyun-admin-form' },
            h('p', { className: 'xinyun-admin-desc' }, '15 根轴都要拖一下；可以连续拖到任意位置（正中间 0＝不偏），拖到哪一侧就表示更接近哪一端。'),
            ['rel', 'base', 'per'].map((group) => h(
              'div',
              { key: group, className: 'xinyun-admin-axis-group' },
              h('div', { className: 'xinyun-admin-axis-title' }, AXIS_GROUPS[group]),
              AXES.map((axis, index) => {
                if (axis.group !== group) return null;
                const touched = form.axesTouched[index] === true;
                const value = form.axes[index];
                return h(
                  'div',
                  { key: axisIdOf(index), className: 'xinyun-admin-axis' },
                  h('div', { className: 'xinyun-admin-axis-head' },
                    h('span', { className: 'xinyun-admin-axis-q' }, axis.q),
                    h('span', { className: 'xinyun-admin-axis-ends' }, `${axis.left} / ${axis.right}`),
                  ),
                  h('div', { className: 'xinyun-admin-axis-body' },
                    h('input', {
                      className: 'xinyun-admin-range',
                      type: 'range',
                      min: -3,
                      max: 3,
                      step: 0.01,
                      value,
                      disabled,
                      onChange: (event) => onAxisChange(index, event.target.value),
                    }),
                    h('span', { className: 'xinyun-admin-axis-val' }, touched ? formatAxisValue(value) : '未拖'),
                  ),
                );
              }),
            )),
          );
        }
        if (step === 5) {
          return h(
            'div',
            { className: 'xinyun-admin-form' },
            h('p', { className: 'xinyun-admin-desc' }, '三栏分开写。当前不做模型整理：初始记忆按行生成记忆条目（每行一条，超过 80 字会截断，重复行去重）；种族外貌与「你把她当成什么人」会各记一条认知。留空也可以。'),
            h(Field, { label: '外貌描述' },
              h(TextArea, {
                value: form.appearance,
                onChange: setFormField('appearance'),
                placeholder: '长相、身材、常穿的衣服、身上的特征……',
                rows: 3,
                disabled,
              })),
            h(Field, { label: '行为习惯' },
              h(TextArea, {
                value: form.habit,
                onChange: setFormField('habit'),
                placeholder: '说话方式、小动作、怕什么、喜欢什么、遇到什么事会怎么做……',
                rows: 3,
                disabled,
              })),
            h(Field, { label: '初始记忆', hint: `已填 ${countLines(form.memory)} 行` },
              h(TextArea, {
                value: form.memory,
                onChange: setFormField('memory'),
                placeholder: '她记得的事：见过谁、发生过什么、答应过什么……每行一条',
                rows: 5,
                disabled,
              })),
          );
        }
        const name = form.name.trim() || '未命名';
        const race = raceValueOf(form) || '—';
        const userBirth = form.userBirth.trim() || '—';
        const touchedCount = AXES.filter((_, index) => form.axesTouched[index] === true).length;
        const worldText = form.worldSync
          ? `现实同步 · ${form.nature || '未选'} · ${form.culture || '未选'}`
          : `手动世界 · ${form.nature || '未选'} · ${form.culture || '未选'}`;
        const issue = overallIssue(form);
        const rows = [
          ['名字', name],
          ['性别 / 种族 / 年龄', `${form.sex || '—'} / ${race} / ${String(form.age).trim() || '—'}`],
          ['你怎么称呼TA', form.callTas.trim() || '—'],
          ['你的名字 / 性别 / 生日', `${form.userName.trim() || '—'} / ${form.userSex || '—'} / ${userBirth}`],
          ['TA怎么称呼你', form.callYous.trim() || '—'],
          ['她把你当成什么人', form.taIsWho.trim() || '—'],
          ['你把她当成什么人', form.iAmWho.trim() || '—'],
          ['世界设置', worldText],
          ['性格轴', `${touchedCount}/15`],
          ['初始记忆', `${countLines(form.memory)} 行`],
          ['外貌描述 / 行为习惯', `${form.appearance.trim() === '' ? '未填' : '已填'} / ${form.habit.trim() === '' ? '未填' : '已填'}`],
        ];
        return h(
          'div',
          { className: 'xinyun-admin-form' },
          h('p', { className: 'xinyun-admin-desc' }, '确认后会封存档案，并自动建立首个会话与绑定；档案数据由软件在共享工作区下统一管理，成功后进入会话。'),
          h('div', { className: 'xinyun-admin-confirm-list' },
            rows.map(([key, value]) => h(
              'div',
              { className: 'xinyun-admin-confirm-line', key },
              h('span', { className: 'xinyun-admin-confirm-key' }, key),
              h('span', null, value),
            )),
          ),
          issue === '' ? null : h('p', { className: 'xinyun-admin-warn' }, `还不能建档：${issue}`),
        );
      };

      const renderCreateForm = () => h(
        'section',
        { className: 'xinyun-admin-card' },
        h('div', { className: 'xinyun-admin-row' },
          h('h3', null, `新建档案 · 第 ${step}/6 步：${STEP_TITLES[step - 1]}`),
          h('div', { className: 'xinyun-admin-actions' },
            h('button', { type: 'button', className: 'xinyun-admin-button', disabled: busy !== '', onClick: () => { setMode('list'); setError(''); } }, '返回列表'),
          ),
        ),
        h('p', { className: 'xinyun-admin-desc' }, '按步骤填写角色基本信息、你、世界设置、关系/底色/性格、外貌/习惯/初始记忆；提交后自动封存并创建首个会话与绑定，档案数据由软件在共享工作区下统一管理；成功后尝试进入会话，失败则在页面显示会话 ID 与复制按钮。'),
        renderStepHeader(),
        renderStepBody(),
        h(
          'div',
          { className: 'xinyun-admin-actions', style: { marginTop: '4px' } },
          h('button', {
            type: 'button',
            className: 'xinyun-admin-button',
            disabled: busy !== '' || step === 1,
            onClick: () => { setError(''); setStep((prev) => Math.max(1, prev - 1)); },
          }, '上一步'),
          step < 6
            ? h('button', {
                type: 'button',
                className: 'xinyun-admin-button xinyun-admin-primary',
                disabled: busy !== '',
                onClick: () => {
                  const issue = stepIssue(form, step);
                  if (issue !== '') { setError(issue); return; }
                  setError('');
                  setStep((prev) => Math.min(6, prev + 1));
                },
              }, '下一步')
            : h('button', {
                type: 'button',
                className: 'xinyun-admin-button xinyun-admin-primary',
                disabled: busy !== '',
                onClick: () => { void createArchive(); },
              }, busy === 'create' ? '正在建档…' : '确认开始'),
        ),
      );

      const renderEditForm = () => {
        if (editState === null) return null;
        const e = editState;
        const disabled = busy !== '';
        return h(
          'section',
          { className: 'xinyun-admin-card' },
          h('div', { className: 'xinyun-admin-row' },
            h('h3', null, `编辑档案「${e.archiveName}」`),
            h('button', { type: 'button', className: 'xinyun-admin-button', disabled, onClick: cancelEdit }, '取消'),
          ),
          h('p', { className: 'xinyun-admin-desc' }, '修改下方的人话字段；保存后不新建会话、不改绑定、不重置历史；改动从下一轮对话开始生效。档案数据由软件在共享工作区下统一管理。'),
          h(
            'div',
            { className: 'xinyun-admin-unsupported' },
            h('strong', null, '以下内容暂不支持在此编辑（会原样保留）：'),
            h('ul', null,
              h('li', null, '世界设置（自然/人文、现实同步）'),
              h('li', null, '15 根性格轴与建档画像'),
              h('li', null, '初始记忆与初始认知'),
              h('li', null, '当前会话、绑定、聊天记录与运行数据'),
            ),
          ),
          h(
            'div',
            { className: 'xinyun-admin-form' },
            h('div', { className: 'xinyun-admin-section' },
              h('h3', null, '对方档案'),
              h(Field, { label: '死档案散文' }, h(TextArea, { value: e.deadPersona, onChange: setEditField('deadPersona'), rows: 4, disabled })),
              h('div', { className: 'xinyun-admin-grid' },
                h(Field, { label: '名字' }, h(Input, { value: e.deadName, onChange: setEditField('deadName'), disabled })),
                h(Field, { label: '自称' }, h(Input, { value: e.deadSelfClaim, onChange: setEditField('deadSelfClaim'), disabled })),
                h(Field, { label: '生日' }, h(Input, { value: e.deadBirthday, onChange: setEditField('deadBirthday'), disabled })),
                h(Field, { label: '你的名字' }, h(Input, { value: e.deadPersonName, onChange: setEditField('deadPersonName'), disabled })),
                h(Field, { label: '你的性别' }, h(Input, { value: e.deadPersonGender, onChange: setEditField('deadPersonGender'), disabled })),
                h(Field, { label: '你的出生年月' }, h(Input, { value: e.deadPersonBirthMonth, onChange: setEditField('deadPersonBirthMonth'), disabled })),
              ),
            ),
            h('div', { className: 'xinyun-admin-section' },
              h('h3', null, '当前身份与来历'),
              h(Field, { label: '当前身份 / 来历' }, h(TextArea, { value: e.prose, onChange: setEditField('prose'), rows: 4, disabled })),
            ),
            h('div', { className: 'xinyun-admin-section' },
              h('h3', null, '稳定身份'),
              h('div', { className: 'xinyun-admin-grid' },
                h(Field, { label: '生理性别' }, h(Input, { value: e.identitySex, onChange: setEditField('identitySex'), disabled })),
                h(Field, { label: '种族' }, h(Input, { value: e.identityRace, onChange: setEditField('identityRace'), disabled })),
                h(Field, { label: '创生日期' }, h(Input, { value: e.identityBornAt, onChange: setEditField('identityBornAt'), placeholder: 'YYYY-MM-DD', disabled })),
                h(Field, { label: '创生年龄' }, h(Input, { value: e.identityAgeAtBirth, onChange: setEditField('identityAgeAtBirth'), disabled })),
              ),
              h(Field, { label: '生理外貌' }, h(TextArea, { value: e.identityAppearance, onChange: setEditField('identityAppearance'), rows: 3, disabled })),
            ),
            h('div', { className: 'xinyun-admin-section' },
              h('h3', null, '人格区块（提示词读取）'),
              h('div', { className: 'xinyun-admin-grid' },
                h(Field, { label: '性格与习惯' }, h(TextArea, { value: e.personaTrait, onChange: setEditField('personaTrait'), rows: 4, disabled })),
                h(Field, { label: '驱动' }, h(TextArea, { value: e.personaDrive, onChange: setEditField('personaDrive'), rows: 3, disabled })),
                h(Field, { label: '自我概念' }, h(TextArea, { value: e.personaSelfConcept, onChange: setEditField('personaSelfConcept'), rows: 3, disabled })),
                h(Field, { label: '安全规则' }, h(TextArea, { value: e.personaSafeRules, onChange: setEditField('personaSafeRules'), rows: 3, disabled })),
              ),
              h('div', { className: 'xinyun-admin-grid' },
                h(Field, { label: '会在意的事', hint: '逗号或换行分隔' }, h(Input, { value: e.personaNoticeWhitelist, onChange: setEditField('personaNoticeWhitelist'), disabled })),
                h(Field, { label: '她把你当成什么人', hint: '逗号或换行分隔' }, h(Input, { value: e.personaRelationAnchor, onChange: setEditField('personaRelationAnchor'), disabled })),
                h(Field, { label: '她怎么称呼你', hint: '逗号或换行分隔' }, h(Input, { value: e.personaDesiredAddresses, onChange: setEditField('personaDesiredAddresses'), disabled })),
              ),
              h('div', { className: 'xinyun-admin-grid' },
                h(Field, { label: '称呼第一路（她怎么叫你）' }, h(Input, { value: e.personaTermA, onChange: setEditField('personaTermA'), disabled })),
                h(Field, { label: '称呼第二路（你怎么叫她）' }, h(Input, { value: e.personaTermB, onChange: setEditField('personaTermB'), disabled })),
                h(Field, { label: '称呼第三路（她自称）' }, h(Input, { value: e.personaTermC, onChange: setEditField('personaTermC'), disabled })),
              ),
            ),
            h('div', { className: 'xinyun-admin-section' },
              h('h3', null, '档案正文区块（机械校验与编译）'),
              h(Field, { label: '性格文字与行为习惯' }, h(TextArea, { value: e.archiveTrait, onChange: setEditField('archiveTrait'), rows: 4, disabled })),
              h(Field, { label: '身份描述' }, h(TextArea, { value: e.archiveIdentity, onChange: setEditField('archiveIdentity'), rows: 5, disabled })),
              h('div', { className: 'xinyun-admin-grid' },
                h(Field, { label: '唤醒白名单', hint: '逗号或换行分隔' }, h(Input, { value: e.archiveNoticeWhitelist, onChange: setEditField('archiveNoticeWhitelist'), disabled })),
                h(Field, { label: '对方档案' }, h(Input, { value: e.archiveUser, onChange: setEditField('archiveUser'), disabled })),
              ),
              h('div', { className: 'xinyun-admin-grid' },
                h(Field, { label: '称呼词表第一路' }, h(Input, { value: e.archiveTermA, onChange: setEditField('archiveTermA'), disabled })),
                h(Field, { label: '称呼词表第二路' }, h(Input, { value: e.archiveTermB, onChange: setEditField('archiveTermB'), disabled })),
                h(Field, { label: '称呼词表第三路' }, h(Input, { value: e.archiveTermC, onChange: setEditField('archiveTermC'), disabled })),
              ),
            ),
            h('div', { className: 'xinyun-admin-actions' },
              h('button', { type: 'button', className: 'xinyun-admin-button xinyun-admin-primary', disabled, onClick: () => { void saveEdit(); } }, busy === 'edit-save' ? '正在保存…' : '保存编辑并提交'),
            ),
          ),
        );
      };

      const renderViewPanel = () => {
        if (viewState === null) return null;
        const v = viewState.view || {};
        const basic = v.basic || {};
        const axes = Array.isArray(v.axes) ? v.axes : [];
        const world = v.world || {};
        const user = v.user || {};
        const relation = v.relation || {};
        const memories = Array.isArray(v.initialMemories) ? v.initialMemories : [];
        const cognition = v.cognition || {};
        const entries = Array.isArray(cognition.entries) ? cognition.entries : [];
        const userNameInfo = cognition.userName || {};
        const nameInfo = cognition.name || {};
        const stateSummary = v.stateSummary || null;
        const stateView = v.stateView || null;
        const fmtWhen = (value) => {
          if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return '（未记录）';
          try {
            return new Date(value * 1000).toLocaleString('zh-CN', { hour12: false });
          } catch {
            return String(value);
          }
        };
        const stateRowsText = (rows) => (Array.isArray(rows) && rows.length > 0
          ? rows.map((item) => `${item.label} ${item.value}`).join('、')
          : '（无）');
        const renderStateView = () => {
          if (stateView === null) {
            return section('心云状态（只读）', 'state-view', h('p', { className: 'xinyun-admin-hint' }, '（暂无状态面板数据）'));
          }
          const snap = stateView.snapshot || {};
          const identity = stateView.identity || {};
          const memoryV2 = stateView.memoryV2 || {};
          const growth = stateView.growth || {};
          const worldView = snap.world || {};
          const ap = snap.appraisal || {};
          const expReading = snap.expectation || {};
          const expStore = stateView.expectations || {};
          const diary = stateView.diary || {};
          const vault = stateView.vault || {};
          const bg = stateView.background || {};
          const memory = stateView.memory || {};
          const turns = stateView.turns || {};
          const sleep = stateView.sleep || {};
          const partText = (part, okText, missingText) => {
            const info = part || {};
            if (info.status === 'ok') return okText(info);
            if (info.status === 'missing') return missingText;
            return `（读取失败：${(info.error && info.error.message) || '数据损坏'}）`;
          };
          const identityText = (okText) => {
            if (identity.status === 'ok') return okText();
            if (identity.status === 'missing') return '（还没有档案身份信息）';
            return `（读取失败：${(identity.error && identity.error.message) || '身份信息损坏'}）`;
          };
          const snapshotText = snap.status === 'ok'
            ? null
            : (snap.status === 'missing'
              ? '（还没有状态快照）'
              : `（读取失败：${(snap.error && snap.error.message) || '状态快照损坏'}）`);
          const pendingText = expStore.status === 'ok' && Array.isArray(expStore.pending) && expStore.pending.length > 0
            ? expStore.pending.map((item) => `${item.kindLabel}·${item.what}${item.overdue === true ? '（已逾期）' : ''}`).join('；')
            : '';
          return section('心云状态（只读）', 'state-view', h('div', null,
            h('p', { className: 'xinyun-admin-hint' }, `只读投影：直接读取档案现有身份称呼、快照、期待台账/期待链、记忆-v2、日记、保险库与后台摘要，不提供任何修改入口。检查时间：${fmtWhen(stateView.checkedAt)}`),
            h('div', { className: 'xinyun-admin-confirm-list' },
              line('角色身份与称呼', identityText(() => {
                const roleName = identity.name || {};
                const userName = identity.userName || {};
                const terms = identity.addressTerms || {};
                return `当前有效名：${roleName.effective || '未命名'}${roleName.changed === true ? `（档案初始名：${roleName.initial || '未命名'}）` : ''}；他叫你：${terms.callYou || '—'}；你叫他：${terms.youCall || '—'}；自称：${terms.self || '—'}；对方当前有效名：${userName.effective || '未命名'}${userName.changed === true ? `（档案初始：${userName.initial || '未命名'}）` : ''}`;
              }), 'sv-identity'),
              line('外貌与关系', identityText(() => {
                const look = identity.appearance || {};
                const rel = identity.relation || {};
                const sheTreats = Array.isArray(rel.sheTreatsYouAs) && rel.sheTreatsYouAs.length > 0 ? rel.sheTreatsYouAs.join('、') : '（未填写）';
                const youTreat = Array.isArray(rel.youTreatHerAs) && rel.youTreatHerAs.length > 0 ? rel.youTreatHerAs.join('、') : '（未填写）';
                return `外貌：${look.current || '（未填写）'}${look.changed === true && look.initial ? `（档案初始：${look.initial}）` : ''}；她把你当成：${sheTreats}；你把她当成：${youTreat}`;
              }), 'sv-role-relation'),
              snapshotText !== null
                ? line('角色状态快照', snapshotText, 'sv-snapshot')
                : h('div', null,
                    line('轮次 / 最近提交', `${snap.turn === null || snap.turn === undefined ? '（未知）' : String(snap.turn)} / ${fmtWhen(snap.at)}`, 'sv-turn'),
                    line('当前情绪十维', stateRowsText(snap.emotion && snap.emotion.current && snap.emotion.current.dims), 'sv-emotion'),
                    line('世界行', worldView.status === 'ok' && typeof worldView.section === 'string' && worldView.section !== ''
                      ? `${worldView.section}${worldView.weatherSource ? `（来源：${worldView.weatherSource}${worldView.mode ? `／${worldView.mode}` : ''}）` : ''}`
                      : '（暂无世界行）', 'sv-world'),
                    line('现实同步', worldView.reality ? ((worldView.reality.source || '—') + (worldView.reality.city ? ' · ' + worldView.reality.city : '') + (worldView.reality.regionName ? ' · ' + worldView.reality.regionName : '') + (worldView.reality.weather ? ' · ' + worldView.reality.weather : '') + (typeof worldView.reality.temperatureC === 'number' ? ' · ' + String(worldView.reality.temperatureC) + '°C' : '')) : '（暂无现实同步记录）', 'sv-reality'),
                    line('静息基线', stateRowsText(snap.emotion && snap.emotion.resting && snap.emotion.resting.dims), 'sv-resting'),
                    line('感情', stateRowsText(snap.affection && snap.affection.dims), 'sv-affection'),
                    line('整体派生', stateRowsText(snap.derived && snap.derived.dims), 'sv-derived'),
                    line('表达', stateRowsText(snap.expression && snap.expression.rows), 'sv-expression'),
                    line('最近评价读数', ap.present === true
                      ? `${ap.status || '未知'}${ap.applied === true ? '（已推动情绪）' : '（未推动情绪）'}${Array.isArray(ap.delta) && ap.delta.length > 0 ? `：${stateRowsText(ap.delta)}` : ''}${ap.error ? `；错误：${ap.error.message}` : ''}`
                      : '（还没有评价读数）', 'sv-appraisal'),
                    line('期待读数', expReading.present === true
                      ? `状态 ${expReading.status || '未知'}；已兑现 ${expReading.readings && expReading.readings.fulfilled !== null ? expReading.readings.fulfilled : '—'}、失约 ${expReading.readings && expReading.readings.missed !== null ? expReading.readings.missed : '—'}、悬着 ${expReading.readings && expReading.readings.pending !== null ? expReading.readings.pending : '—'}；渴望 ${expReading.longing && expReading.longing.value !== null ? expReading.longing.value : '—'}`
                      : '（还没有期待读数）', 'sv-expectation'),
                  ),
              line('睡眠相位', sleep.status === 'ok'
                ? `${sleep.text || '（未知）'}${sleep.since !== null && sleep.since !== undefined ? `；自 ${fmtWhen(sleep.since)}` : ''}${sleep.lastWakeAt !== null && sleep.lastWakeAt !== undefined ? `；最近醒来 ${fmtWhen(sleep.lastWakeAt)}` : ''}`
                : (sleep.status === 'missing' ? '（还没有睡眠状态记录）' : `（读取失败：${(sleep.error && sleep.error.message) || '睡眠状态损坏'}）`), 'sv-sleep'),
              line('期待台账', expStore.status === 'ok'
                ? `未结 ${expStore.counts.pending} 条、已兑现 ${expStore.counts.fulfilled} 条、已失约 ${expStore.counts.missed} 条（共 ${expStore.counts.total} 条；记录 ${expStore.recordsCount}、open ${expStore.openCount}、closed ${expStore.closedCount}）`
                : (expStore.status === 'missing' ? '（还没有期待台账）' : `（读取失败：${(expStore.error && expStore.error.message) || '期待台账损坏'}）`), 'sv-exp-store'),
              pendingText !== ''
                ? line('未结期待摘要', `${pendingText}${expStore.pendingTruncated === true ? `（仅显示前 ${expStore.pending.length} 条，共 ${expStore.pendingTotal} 条）` : ''}`, 'sv-pending')
                : null,
              line('记忆-v2 话题库', partText(memoryV2.topicStore,
                (part) => `${part.blocksCount} 个话题块`,
                '（还没有话题库，尚未跨时段整理）'), 'sv-topic-store'),
              line('记忆-v2 记忆索引', partText(memoryV2.memoryIndex,
                (part) => `${part.entriesCount} 条索引、${part.chainRefsCount} 处链引用`,
                '（还没有记忆索引）'), 'sv-memory-index'),
              line('记忆-v2 整理边界', memoryV2.tidyStatus === 'missing'
                ? '（还没有状态快照）'
                : (memoryV2.tidyStatus === 'corrupt' || memoryV2.tidyStatus === 'error'
                  ? '（读取失败：状态快照损坏）'
                  : `上次整理：${memoryV2.lastTidyAt === null || memoryV2.lastTidyAt === undefined ? '（尚未整理）' : fmtWhen(memoryV2.lastTidyAt)}${memoryV2.lastTidyGap ? `；最近整理缺口：${memoryV2.lastTidyGap}` : ''}`), 'sv-tidy'),
              line('信念（memory-v2）', partText(memoryV2.beliefs,
                (part) => `${part.activeCount} 条当前有效、共 ${part.totalCount} 条${part.tensionCount > 0 ? `；还有 ${part.tensionCount} 处拉扯` : ''}`,
                '（还没有信念库）'), 'sv-beliefs'),
              line('期待链（memory-v2）', partText(memoryV2.expectationChains,
                (part) => {
                  const base = `open ${part.openCount} 条、closed ${part.closedCount} 条${part.closedUnsettledCount > 0 ? `（其中 ${part.closedUnsettledCount} 条已闭合、待信念结账/提名）` : ''}${part.abandonedCount > 0 ? `、abandoned ${part.abandonedCount} 条` : ''}（共 ${part.totalCount} 条）`;
                  const pending = Array.isArray(part.pendingNominations) ? part.pendingNominations : [];
                  return pending.length === 0
                    ? base
                    : `${base}；待提名：${pending.map((item) => `「${item.topic || '（无主题）'}」（${item.entryRefsCount} 条记忆）`).join('、')}`;
                },
                '（还没有期待链）'), 'sv-expectation-chains'),
              line('信念链待处理（creed）', partText(memoryV2.creed,
                (part) => `待处理 ${part.pendingCount} 个桩、已完成 ${part.doneCount} 个桩`,
                '（还没有信念链待处理标记）'), 'sv-creed'),
              line('成长（15 轴 / 感情底色）', growth.status === 'ok'
                ? (() => {
                  const parts = [];
                  const changed = Array.isArray(growth.changedAxes) ? growth.changedAxes : [];
                  if (changed.length > 0) {
                    parts.push(`已成长 ${changed.length} 轴：${changed.map((row) => `${row.axis}${row.label && row.label !== row.axis ? `（${row.label}）` : ''} ${row.initial} → ${row.current}`).join('；')}`);
                  } else {
                    const axesRows = Array.isArray(growth.axes) ? growth.axes : [];
                    parts.push(axesRows.length > 0
                      ? `15 轴尚未因信念升核心而成长（当前：${axesRows.map((row) => `${row.axis} ${row.current}`).join('、')}）`
                      : '15 轴尚未因信念升核心而成长');
                  }
                  if (growth.coreCreedCount !== null && growth.coreCreedCount !== undefined) {
                    const texts = Array.isArray(growth.coreCreedTexts) ? growth.coreCreedTexts : [];
                    parts.push(`核心信念 ${growth.coreCreedCount} 条${texts.length > 0 ? `：${texts.join('；')}` : ''}`);
                  }
                  const dims = growth.affectionBase && Array.isArray(growth.affectionBase.dims) ? growth.affectionBase.dims : [];
                  const changedBase = dims.filter((dim) => dim.changed === true);
                  if (changedBase.length > 0) {
                    parts.push(`感情底色已成长：${changedBase.map((dim) => `${dim.label} ${dim.initial} → ${dim.current}`).join('、')}`);
                  } else if (dims.length > 0) {
                    parts.push(`感情底色：${dims.map((dim) => `${dim.label} ${dim.current}`).join('、')}`);
                  }
                  return parts.join('；');
                })()
                : (growth.status === 'missing'
                  ? (growth.note || '（还没有可读的成长数据）')
                  : `（读取失败：${(growth.error && growth.error.message) || '成长数据损坏'}）`), 'sv-growth'),
              line('日记', diary.status === 'ok'
                ? `${diary.totalDates} 篇${Array.isArray(diary.dates) && diary.dates.length > 0 ? `；日期：${diary.dates.join('、')}` : ''}${diary.latest ? `；最近一篇 ${diary.latest.date}（${diary.latest.charCount} 字）：${diary.latest.preview}` : ''}`
                : (diary.status === 'missing' ? '（还没有日记）' : `（读取失败：${(diary.error && diary.error.message) || '日记损坏'}）`), 'sv-diary'),
              line('日记保险库', vault.status === 'ok'
                ? `已初始化（对账时刻 ${fmtWhen(vault.reconciledAt)}）；保险库日志${vault.vaultLog && vault.vaultLog.exists === true ? '存在' : '不存在'}：${(vault.vaultLog && vault.vaultLog.bytes) || 0} 字节、${(vault.vaultLog && vault.vaultLog.lines) || 0} 条密文`
                : (vault.status === 'missing' ? '（尚未初始化）' : `（读取失败：${(vault.error && vault.error.message) || '保险库初始化件损坏'}）`), 'sv-vault'),
              line('后台调度摘要', bg.status === 'ok'
                ? `最近计时 ${fmtWhen(bg.lastTimerAt)}；最近调度 ${fmtWhen(bg.lastTickAt)}；队列 待办 ${bg.outbox.pending}、完成 ${bg.outbox.done}、阻塞 ${bg.outbox.blocked}（共 ${bg.outbox.total}）${bg.lastError ? `；最近错误：${bg.lastError.code ? `${bg.lastError.code} ` : ''}${bg.lastError.message}` : ''}`
                : (bg.status === 'missing' ? '（还没有调度状态）' : `（读取失败：${(bg.error && bg.error.message) || '调度状态损坏'}）`), 'sv-background'),
              line('记忆库', memory.status === 'ok'
                ? `${memory.entriesCount} 条记忆`
                : (memory.status === 'missing' ? '（还没有记忆库）' : `（读取失败：${(memory.error && memory.error.message) || '记忆库损坏'}）`), 'sv-memory'),
              line('轮档', turns.status === 'ok'
                ? `共 ${turns.filesCount} 个档（对话轮 ${turns.turnFiles}）`
                : (turns.status === 'missing' ? '（还没有轮档目录）' : `（读取失败：${(turns.error && turns.error.message) || '轮档目录不可读'}）`), 'sv-turns'),
            ),
          ));
        };
        const valueOrEmpty = (value) => (value === null || value === undefined || value === '' ? '（未填写）' : String(value));
        const line = (label, value, key) => h(
          'div',
          { className: 'xinyun-admin-confirm-line', key },
          h('span', { className: 'xinyun-admin-confirm-key' }, label),
          h('span', null, valueOrEmpty(value)),
        );
        const listText = (value) => (Array.isArray(value) && value.length > 0 ? value.join('、') : '（未填写）');
        const section = (title, key, children) => h(
          'div',
          { className: 'xinyun-admin-section', key },
          h('h3', null, title),
          children,
        );
        const generalEntries = entries.filter((entry) => !(
          userNameInfo.initialText
          && entry.sourceLabel === '档案来源'
          && entry.initialText === userNameInfo.initialText
          && entry.slotLabel === '她对他的认知'
        ));
        const renderIdlePanel = () => {
          const idle = idleState && idleState.idle ? idleState.idle : null;
          const idleLoadError = idleState && idleState.error ? idleState.error : '';
          const actionDisabled = busy !== '';
          const outbox = idle && idle.outbox ? idle.outbox : null;
          const consent = idle && idle.consent ? idle.consent : null;
          const sensor = idle && idle.idleState ? idle.idleState : null;
          const usher = idle && idle.usher ? idle.usher : null;
          const sleep = idle && idle.sleep ? idle.sleep : null;
          const entries = outbox && Array.isArray(outbox.entries) ? outbox.entries : [];
          const pendingEntries = entries.filter((entry) => entry.status === 'pending');
          const readEntries = entries.filter((entry) => entry.status === 'read');
          const consentPending = consent && Array.isArray(consent.pending) ? consent.pending : [];
          const consentGranted = consent && Array.isArray(consent.granted) ? consent.granted : [];
          const blockNote = (info, missingText) => {
            if (info === null) return '（暂无数据）';
            if (info.status === 'ok') return '';
            if (info.status === 'missing') return missingText;
            return `读取失败：${(info.error && info.error.message) || '文件损坏或形状不合法'}（未改动文件）`;
          };
          const outboxNote = outbox === null ? '（暂无数据）' : (outbox.status === 'ok'
            ? `共 ${outbox.total} 条，待消费 ${outbox.pending} 条，已读 ${outbox.read} 条${outbox.truncated === true ? `（仅显示最近 ${outbox.limit} 条）` : ''}`
            : blockNote(outbox, '（还没有待消费消息）'));
          const consentNote = consent === null ? '（暂无数据）' : (consent.status === 'ok'
            ? `待同意 ${consent.pendingCount} 个，已授权 ${consent.grantedCount} 个`
            : blockNote(consent, '（还没有同意记录）'));
          const sensorNote = sensor === null ? '（暂无数据）' : (sensor.status === 'ok'
            ? `最近采样 ${fmtWhen(sensor.lastSampledAt)}；最近唤醒 ${fmtWhen(sensor.lastWakeAt)}；最近结果 ${sensor.lastResult || '（无）'}；下次原因 ${sensor.nextReason || '（无）'}`
            : blockNote(sensor, '（还没有空闲感受器状态）'));
          const usherNote = usher === null ? '（暂无数据）' : (usher.status === 'ok'
            ? `${usher.armed === true ? '已武装' : '暂停'}；generation ${usher.generation === null || usher.generation === undefined ? '（未知）' : usher.generation}；原因 ${usher.reason || '（无）'}${usher.baselinePending === true ? '；等待重建基线（下一拍只建基线不唤醒）' : ''}`
            : (usher.status === 'missing'
              ? '未初始化（兼容：缺省按武装放行）'
              : (usher.status === 'corrupt'
                ? `读取失败：${(usher.error && usher.error.message) || '替身运行态损坏或形状不合法'}（未改动文件）`
                : '未知')));
          const sleepNote = sleep === null ? '（暂无数据）' : (sleep.status === 'ok'
            ? `${sleep.text || '（未知）'}${sleep.since !== null && sleep.since !== undefined ? `；自 ${fmtWhen(sleep.since)}` : ''}${sleep.lastWakeAt !== null && sleep.lastWakeAt !== undefined ? `；最近醒来 ${fmtWhen(sleep.lastWakeAt)}` : ''}`
            : blockNote(sleep, '（还没有睡眠状态记录）'));
          return section('自主行动', 'idle-actions', h('div', null,
            h('p', { className: 'xinyun-admin-hint' }, '只读消费端：这里只显示她待说的话与待同意的能力；不会自动写进对话、不会自动授权。同意 / 拒绝 / 标为已读只在您点击按钮后生效。'),
            idleLoadError !== '' ? h('p', { className: 'xinyun-admin-error' }, `读取自主行动状态失败：${idleLoadError}`) : null,
            idle === null
              ? h('p', { className: 'xinyun-admin-hint' }, '（暂无自主行动数据）')
              : h('div', { className: 'xinyun-admin-confirm-list' },
                  line('睡眠相位', sleepNote, 'idle-sleep'),
                  line('回合间隙替身', usherNote, 'idle-usher'),
                  usher !== null && usher.status === 'corrupt'
                    ? h('p', { className: 'xinyun-admin-error' }, (usher.error && usher.error.message) || '替身运行态损坏')
                    : null,
                  line('自主消息队列', outboxNote, 'idle-outbox'),
                  outbox !== null && outbox.status === 'corrupt'
                    ? h('p', { className: 'xinyun-admin-error' }, (outbox.error && outbox.error.message) || '自主消息队列损坏')
                    : null,
                  pendingEntries.length === 0
                    ? h('p', { className: 'xinyun-admin-hint' }, '（没有待消费的自主消息）')
                    : pendingEntries.map((entry) => h('div', { className: 'xinyun-admin-confirm-line', key: `idle-entry-${entry.index}` },
                        h('span', { className: 'xinyun-admin-confirm-key' }, entry.kind === 'ask-consent' ? '请求同意时的话' : (entry.kind === 'notice' ? '系统提示' : '待说的话')),
                        h('span', null, Array.isArray(entry.messages) && entry.messages.length > 0 ? entry.messages.join(' / ') : '（空）'),
                        h('span', { className: 'xinyun-admin-hint' }, `时间 ${fmtWhen(entry.at)}；工具 ${entry.tool || '无'}；状态 待消费`),
                        h('button', {
                          type: 'button',
                          className: 'xinyun-admin-button',
                          disabled: actionDisabled,
                          onClick: () => { void ackIdleEntry(entry.index); },
                        }, '知道了（标为已读）'),
                      )),
                  readEntries.length > 0
                    ? h('p', { className: 'xinyun-admin-hint' }, `已标为已读 ${readEntries.length} 条（不自动进入对话）`)
                    : null,
                  line('能力同意', consentNote, 'idle-consent'),
                  consent !== null && consent.status === 'corrupt'
                    ? h('p', { className: 'xinyun-admin-error' }, (consent.error && consent.error.message) || '同意记录损坏')
                    : null,
                  h('p', { className: 'xinyun-admin-hint' }, consentPending.length === 0 ? '（没有待同意的能力请求）' : '待同意的能力请求'),
                  consentPending.map((row) => h('div', { className: 'xinyun-admin-confirm-line', key: `idle-pending-${row.capabilityId || row.tool}` },
                    h('span', { className: 'xinyun-admin-confirm-key' }, '待同意'),
                    h('span', null, `${row.label || row.tool}${row.capabilityId ? `（${row.capabilityId}）` : ''}${row.reason ? `｜描述：${row.reason}` : '｜描述：（未填）'}｜请求时间 ${fmtWhen(row.requestedAt)}`),
                    h('span', { className: 'xinyun-admin-actions' },
                      h('button', {
                        type: 'button',
                        className: 'xinyun-admin-button xinyun-admin-primary',
                        disabled: actionDisabled,
                        onClick: () => { void actIdleConsent(row, 'grant'); },
                      }, '同意'),
                      h('button', {
                        type: 'button',
                        className: 'xinyun-admin-button',
                        disabled: actionDisabled,
                        onClick: () => { void actIdleConsent(row, 'revoke'); },
                      }, '拒绝'),
                    ),
                  )),
                  h('p', { className: 'xinyun-admin-hint' }, consentGranted.length === 0 ? '（还没有已授权能力）' : '已授权能力'),
                  consentGranted.map((row) => h('div', { className: 'xinyun-admin-confirm-line', key: `idle-granted-${row.capabilityId || row.tool}` },
                    h('span', { className: 'xinyun-admin-confirm-key' }, '已授权'),
                    h('span', null, `${row.label || row.tool}${row.capabilityId ? `（${row.capabilityId}）` : ''}｜同意时间 ${fmtWhen(row.grantedAt)}｜范围 ${row.scope || '（未限定）'}｜到期 ${row.expiresAt === null || row.expiresAt === undefined ? '（不过期）' : fmtWhen(row.expiresAt)}${row.expired === true ? '（已过期）' : ''}`),
                    h('button', {
                      type: 'button',
                      className: 'xinyun-admin-button',
                      disabled: actionDisabled,
                      onClick: () => { void actIdleConsent(row, 'revoke'); },
                    }, '撤销授权'),
                  )),
                  line('空闲状态摘要', sensorNote, 'idle-sensor'),
                ),
          ));
        };
        return h(
          'section',
          { className: 'xinyun-admin-card' },
          h('div', { className: 'xinyun-admin-row' },
            h('h3', null, `档案（只读查看）「${viewState.archiveName}」`),
            h('button', {
              type: 'button',
              className: 'xinyun-admin-button',
              onClick: () => { setViewState(null); setIdleState(null); setMode('list'); setError(''); setNotice(''); },
            }, '返回列表'),
          ),
          h('p', { className: 'xinyun-admin-desc' }, '封存档案只读查看（查看不改盘）：区分档案初始值与当前有效值；角色可在权限表内自改，查看页不提供修改入口；空名字显示为「未命名」。'),
          section('角色基本信息', 'basic', h('div', { className: 'xinyun-admin-confirm-list' },
            line('名字（当前有效值）', basic.name || '未命名', 'name'),
            basic.nameChanged === true || nameInfo.changed === true
              ? line('档案初始值（名字）', basic.initialName || nameInfo.initialName || '未命名', 'name-initial')
              : null,
            line('性别', basic.sex, 'sex'),
            line('种族', basic.race, 'race'),
            line('年龄', basic.age, 'age'),
            line('外貌', basic.appearance, 'appearance'),
            line('习惯', basic.habit, 'habit'),
          )),
          section('世界', 'world', h('div', { className: 'xinyun-admin-confirm-list' },
            line('自然', world.nature, 'nature'),
            line('人文', world.culture, 'culture'),
          )),
          section('你', 'user', h('div', { className: 'xinyun-admin-confirm-list' },
            line('名字（当前有效值）', user.name || '未命名', 'user-name'),
            user.nameChanged === true || userNameInfo.changed === true
              ? line('档案初始值（名字）', user.initialName || '未命名', 'user-name-initial')
              : null,
            line('用户名认知（当前有效值）', userNameInfo.currentText === null || userNameInfo.currentText === undefined
              ? '（当前认知中无此条）'
              : userNameInfo.currentText, 'user-name-cognition'),
            line('性别', user.gender, 'user-gender'),
            line('生日月份', user.birthdayMonth, 'user-birth'),
            line('她怎么称呼你', listText(user.desiredAddresses), 'user-call'),
          )),
          section('关系', 'relation', h('div', { className: 'xinyun-admin-confirm-list' },
            line('她把你当成什么人', listText(relation.sheTreatsYouAs), 'rel-she'),
            line('你把她当成什么人', listText(relation.youTreatHerAs), 'rel-you'),
          )),
          section('15 根轴', 'axes', h('div', { className: 'xinyun-admin-confirm-list' },
            axes.map((axis, index) => line(
              axis.question || '轴',
              axis.pole === '未设置' ? '未设置' : `${axis.pole}${axis.level > 0 ? `（强度 ${axis.level}）` : ''}`,
              `axis-${index}`,
            )),
          )),
          section('初始记忆', 'memory', memories.length > 0
            ? h('div', { className: 'xinyun-admin-confirm-list' },
                memories.map((item, index) => line(`记忆 ${index + 1}`, item, `mem-${index}`)))
            : h('p', { className: 'xinyun-admin-hint' }, '（无）')),
          section('当前认知', 'cognition', h('div', { className: 'xinyun-admin-form' },
            nameInfo.changed === true
              ? h('p', { className: 'xinyun-admin-warn' }, `${nameInfo.note || '当前有效名与档案初始名不一致。'} 封存档案未被改写。`)
              : null,
            h('div', { className: 'xinyun-admin-confirm-list' },
              line('用户名字（当前有效值）', userNameInfo.displayName || '未命名', 'cog-user-name'),
              userNameInfo.initialText
                ? line('档案初始值', userNameInfo.initialText, 'cog-user-initial')
                : null,
              line('当前有效认知', userNameInfo.currentText === null || userNameInfo.currentText === undefined
                ? '（当前认知中无此条）'
                : userNameInfo.currentText, 'cog-user-current'),
            ),
            userNameInfo.changed === true
              ? h('p', { className: 'xinyun-admin-warn' }, `${userNameInfo.note || '与档案初始值不一致。'} 封存档案未被改写。`)
              : (userNameInfo.hasArchiveName === false
                ? h('p', { className: 'xinyun-admin-hint' }, userNameInfo.note || '档案未填用户名字：显示为「未命名」，不生成认知条目。')
                : h('p', { className: 'xinyun-admin-hint' }, userNameInfo.note || '当前认知与档案一致。')),
            generalEntries.length > 0
              ? h('div', { className: 'xinyun-admin-confirm-list' },
                  generalEntries.map((entry, index) => h(
                    'div',
                    { className: 'xinyun-admin-axis', key: `cog-entry-${index}` },
                    h('div', { className: 'xinyun-admin-axis-head' },
                      h('span', { className: 'xinyun-admin-axis-q' }, entry.slotLabel || '认知'),
                      h('span', { className: 'xinyun-admin-hint' }, `${entry.sourceLabel || ''} · ${entry.mutabilityLabel || ''}`),
                    ),
                    h('p', null, entry.removed === true ? '（当前认知中无此条）' : (entry.currentText || entry.text || '')),
                    entry.changed === true && entry.initialText
                      ? h('p', { className: 'xinyun-admin-warn' }, `档案初始值：${entry.initialText}；当前有效值：${entry.currentText === null || entry.currentText === undefined ? '（无）' : entry.currentText}（与档案初始值不一致，封存档案未改写）`)
                      : null,
                  )))
              : null,
          )),
          section('当前状态摘要', 'state', stateSummary === null
            ? h('p', { className: 'xinyun-admin-hint' }, '（暂无状态数据）')
            : h('div', { className: 'xinyun-admin-confirm-list' },
                line('对话轮次', stateSummary.turn === null || stateSummary.turn === undefined ? '（未知）' : String(stateSummary.turn), 'st-turn'),
                stateSummary.emotions && stateSummary.emotions.length > 0
                  ? line('情绪摘要', stateSummary.emotions.map((item) => `${item.label} ${item.value}`).join('、'), 'st-emo')
                  : null,
                stateSummary.affections && stateSummary.affections.length > 0
                  ? line('感情摘要', stateSummary.affections.map((item) => `${item.label} ${item.value}`).join('、'), 'st-aff')
                  : null,
                stateSummary.derived && stateSummary.derived.length > 0
                  ? line('整体感受', stateSummary.derived.map((item) => `${item.label} ${item.value}`).join('、'), 'st-der')
                  : null,
              )),
          renderStateView(),
          renderIdlePanel(),
        );
      };

      const renderArchiveCard = (archive) => {
        const id = archive.id || archive.archiveId || '';
        const name = archive.name || id || '(未命名)';
        const bound = isBound(archive);
        const sessionId = (archive.navigation && archive.navigation.sessionId)
          || archive.primarySessionId
          || (archive.binding && archive.binding.activeSessionId)
          || null;
        const isDeleting = deleteTarget !== null && deleteTarget.archive === archive;
        const errorInfo = archive.error && archive.error.message ? archive.error : null;
        return h(
          'article',
          { className: 'xinyun-admin-card', key: id || name },
          h(
            'div',
            { className: 'xinyun-admin-row' },
            h('div', null,
              h('strong', null, name),
              h('div', { className: 'xinyun-admin-meta' },
                h('span', { className: 'xinyun-admin-mono' }, id),
                statusBadge(archive),
                archive.migration && archive.migration.active === true
                  ? h('span', { className: 'xinyun-admin-badge is-warn' }, '白板迁移中')
                  : null,
                h('span', { className: bound ? 'xinyun-admin-badge is-ok' : 'xinyun-admin-badge' }, bound ? '已绑定' : '未绑定'),
                archive.frozen === true ? h('span', { className: 'xinyun-admin-badge is-error' }, '冻结') : null,
              ),
            ),
            h(
              'div',
              { className: 'xinyun-admin-actions' },
              h('button', {
                type: 'button',
                className: 'xinyun-admin-button',
                disabled: busy !== '',
                onClick: () => { void openArchiveView(archive); },
              }, '查看档案'),
              h('button', {
                type: 'button',
                className: 'xinyun-admin-button',
                disabled: busy !== '',
                title: sessionId ? '打开绑定会话' : '暂无会话 ID',
                onClick: () => openExistingArchive(archive),
              }, '进入对话'),
              h('button', {
                type: 'button',
                className: 'xinyun-admin-button xinyun-admin-danger',
                disabled: busy !== '',
                onClick: () => { setDeleteTarget({ archive, confirmName: '' }); setError(''); setNotice(''); },
              }, '删除档案'),
            ),
          ),
          h('div', { className: 'xinyun-admin-meta' },
            sessionId ? h('span', { className: 'xinyun-admin-mono' }, `会话：${sessionId}`) : h('span', { className: 'xinyun-admin-hint' }, '尚未绑定会话'),
            h('span', { className: 'xinyun-admin-hint' }, '工作区：由软件在共享工作区下统一管理'),
          ),
          archive.frozen === true
            ? h('p', { className: 'xinyun-admin-warn' }, '绑定会话缺失，档案已冻结：不会自动新建会话，只能恢复会话数据或整体删除档案。')
            : null,
          errorInfo
            ? h('p', { className: 'xinyun-admin-error' }, `状态异常：${errorInfo.message}${errorInfo.code ? `（${errorInfo.code}）` : ''}${archive.retryable === true ? ' · 可重试' : ''}`)
            : null,
          isDeleting
            ? h(
                'div',
                { className: 'xinyun-admin-section' },
                h('p', { className: 'xinyun-admin-warn' }, '删除 = 整条命（封存产物、会话绑定与历史将移入回收站并移除索引，不可在设置页恢复）。'),
                h(Field, { label: `请输入档案名「${name}」确认删除` },
                  h(Input, {
                    value: deleteTarget.confirmName,
                    placeholder: name,
                    disabled: busy !== '',
                    onChange: (event) => setDeleteTarget((prev) => (prev === null ? prev : { ...prev, confirmName: event.target.value })),
                  }),
                ),
                h('div', { className: 'xinyun-admin-actions' },
                  h('button', {
                    type: 'button',
                    className: 'xinyun-admin-button xinyun-admin-danger',
                    disabled: busy !== '' || deleteTarget.confirmName.trim() !== name,
                    onClick: () => { void confirmDelete(); },
                  }, busy === 'delete' ? '正在删除…' : '确认删除'),
                  h('button', {
                    type: 'button',
                    className: 'xinyun-admin-button',
                    disabled: busy !== '',
                    onClick: () => setDeleteTarget(null),
                  }, '取消'),
                ),
              )
            : null,
        );
      };

      const renderList = () => {
        if (phase === 'loading') return h('p', { className: 'xinyun-admin-hint' }, '正在加载档案列表…');
        if (phase === 'error') {
          return h(
            'section',
            { className: 'xinyun-admin-card' },
            h('p', { className: 'xinyun-admin-error' }, `加载档案列表失败：${error}`),
            h('div', { className: 'xinyun-admin-actions' },
              h('button', { type: 'button', className: 'xinyun-admin-button', disabled: busy !== '', onClick: () => { void loadArchives(); } }, '重试'),
            ),
          );
        }
        if (archives.length === 0) {
          return h('section', { className: 'xinyun-admin-card' },
            h('p', { className: 'xinyun-admin-hint' }, '暂无档案。点击「新建档案」按六步创建第一个档案。'),
          );
        }
        return h('div', { className: 'xinyun-admin-form' }, archives.map((archive) => renderArchiveCard(archive)));
      };

      const renderWorkspaceCard = () => {
        const ws = workspaceState;
        const locked = ws === null || ws.canChange !== true;
        const disabled = busy !== '' || locked;
        const currentPath = ws !== null && typeof ws.path === 'string' && ws.path !== '' ? ws.path : '（尚未设置）';
        return h(
          'section',
          { className: 'xinyun-admin-card' },
          h('div', { className: 'xinyun-admin-row' },
            h('h3', null, '共享工作区'),
            h('span', { className: locked ? 'xinyun-admin-badge is-warn' : 'xinyun-admin-badge is-ok' }, locked ? '当前不可更改' : '可设置/更换'),
          ),
          h('p', { className: 'xinyun-admin-hint' }, '当前生效路径'),
          h('p', { className: 'xinyun-admin-mono' }, currentPath),
          h('p', { className: 'xinyun-admin-desc' }, '软件统一管理共享工作区：所有档案都在这个路径下各自拥有独立子目录，档案数据互不混用；DSH 工作区列表里只保留一个「方寸心云角色」工作区。设置一次后长期生效，重启或重载仍然沿用。'),
          ws === null
            ? null
            : h('p', { className: 'xinyun-admin-hint' }, `工作区显示名：${ws.title || '方寸心云角色'} · 档案数：${ws.archiveCount} · 会话数：${ws.sessionCount}`),
          locked && ws !== null
            ? h('p', { className: 'xinyun-admin-warn' }, `共享工作区当前已锁定，不能更换路径：${ws.reason || '已有档案或会话时不能更换共享工作区。'} DSH 不支持已有会话目录直接迁移，更换会破坏连续性；这里不会移动、删除或改写任何档案/会话数据，当前设置保持不变。`)
            : null,
          ws !== null && ws.canChange === true
            ? h('p', { className: 'xinyun-admin-hint' }, '只有当前没有任何档案、共享工作区也没有会话时才能安全更换路径；已有档案或会话时会明确拒绝并保留原设置与全部数据。')
            : null,
          workspaceError !== '' ? h('p', { className: 'xinyun-admin-error' }, workspaceError) : null,
          h(
            'div',
            { className: 'xinyun-admin-form' },
            h(Field, { label: '共享工作区路径', hint: '完整绝对路径；软件会在其下为每个档案创建独立子目录' },
              h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center' } },
                h(Input, {
                  value: workspacePathInput,
                  placeholder: '例如：D:\\心云\\工作区',
                  disabled,
                  onChange: (event) => setWorkspacePathInput(event.target.value),
                }),
                h('button', {
                  type: 'button',
                  className: 'xinyun-admin-button',
                  disabled,
                  onClick: () => { void chooseWorkspaceDirectory(); },
                }, '选择目录'),
              )),
            h(Field, { label: '工作区显示名（可选）', hint: '默认「方寸心云角色」' },
              h(Input, {
                value: workspaceTitleInput,
                placeholder: '方寸心云角色',
                disabled,
                onChange: (event) => setWorkspaceTitleInput(event.target.value),
              })),
            h('div', { className: 'xinyun-admin-actions' },
              h('button', {
                type: 'button',
                className: 'xinyun-admin-button xinyun-admin-primary',
                disabled: disabled || workspacePathInput.trim() === '',
                onClick: () => { void saveWorkspace(); },
              }, busy === 'workspace-save' ? '正在保存…' : '保存共享工作区'),
            ),
          ),
        );
      };

      return h(
        'div',
        { className: 'xinyun-admin-page' },
        h('style', null, CSS),
        h('div', null,
          h('h2', null, '心云档案'),
          h('p', { className: 'xinyun-admin-desc' }, '方寸心云 · 角色档案：一个档案 = 一个独立数据目录 = 一个唯一绑定会话；所有档案共用一个由软件管理的「方寸心云角色」工作区。列表显示名字、状态与是否绑定；新建按六步人话表单填写，提交后自动封存并进入会话。'),
        ),
        renderWorkspaceCard(),
        h(
          'div',
          { className: 'xinyun-admin-actions' },
          h('button', { type: 'button', className: 'xinyun-admin-button xinyun-admin-primary', disabled: busy !== '' || mode === 'create', onClick: () => { setMode('create'); setForm(emptyCreateForm()); setStep(1); setError(''); setNotice(''); setEditState(null); setViewState(null); setIdleState(null); } }, '新建档案'),
          h('button', {
            type: 'button',
            className: 'xinyun-admin-button',
            disabled: busy !== '',
            title: '跳过六步建档，创建一个空的白板会话；让她自己把档案写出来',
            onClick: () => { void createMigration(); },
          }, busy === 'migration' ? '正在铺白板…' : '白板迁移（让她自己写）'),
          h('button', {
            type: 'button',
            className: 'xinyun-admin-button',
            disabled: busy !== '',
            title: '把迁移指导复制出来，交给另一个平台里已经养好的角色',
            onClick: () => { void copyMigrationGuide(); },
          }, busy === 'guide' ? '正在取指导…' : '复制迁移指导'),
          h('button', { type: 'button', className: 'xinyun-admin-button', disabled: busy !== '', onClick: () => { void refreshAll(); } }, '刷新列表'),
        ),
        error !== '' && phase !== 'error' ? h('p', { className: 'xinyun-admin-error' }, error) : null,
        notice !== '' ? h('p', { className: 'xinyun-admin-ok' }, notice) : null,
        renderNavFallback(),
        mode === 'create' ? renderCreateForm() : null,
        mode === 'edit' ? renderEditForm() : null,
        mode === 'view' ? renderViewPanel() : null,
        mode === 'list' ? renderList() : null,
      );
    }

    const IDLE_GLOBAL_POLL_MS = 5000;

    function idleArchiveLabel(item) {
      const name = item && typeof item.archiveName === 'string' ? item.archiveName.trim() : '';
      if (name !== '') return name;
      const id = item && typeof item.archiveId === 'string' ? item.archiveId : '';
      if (id === '') return '未命名档案';
      return id.length > 16 ? `${id.slice(0, 16)}…` : id;
    }

    function XinyunIdleOverlayCard() {
      const [snapshot, setSnapshot] = React.useState(null);
      const [error, setError] = React.useState('');
      const [notice, setNotice] = React.useState('');
      const [busyKey, setBusyKey] = React.useState('');
      const abortRef = React.useRef(null);
      const disposedRef = React.useRef(false);

      const loadGlobal = React.useCallback(async () => {
        if (disposedRef.current) return;
        if (abortRef.current !== null) {
          try { abortRef.current.abort(); } catch { /* 旧请求已结束 */ }
        }
        const controller = new AbortController();
        abortRef.current = controller;
        try {
          const body = await requestJson(`${API_BASE}/idle/global`, { method: 'GET' }, controller.signal);
          if (controller.signal.aborted || disposedRef.current) return;
          const global = body && body.global && typeof body.global === 'object' ? body.global : {};
          setSnapshot({
            outbox: Array.isArray(global.outbox) ? global.outbox : [],
            consent: Array.isArray(global.consent) ? global.consent : [],
            corrupt: Array.isArray(global.corrupt) ? global.corrupt : [],
          });
          setError('');
        } catch (caught) {
          if (isAbortError(caught) || controller.signal.aborted || disposedRef.current) return;
          setError(errorText(caught));
        }
      }, []);

      React.useEffect(() => {
        disposedRef.current = false;
        void loadGlobal();
        const timer = setInterval(() => { void loadGlobal(); }, IDLE_GLOBAL_POLL_MS);
        return () => {
          disposedRef.current = true;
          clearInterval(timer);
          if (abortRef.current !== null) {
            try { abortRef.current.abort(); } catch { /* 卸载时忽略 */ }
            abortRef.current = null;
          }
        };
      }, [loadGlobal]);

      const actConsent = async (archiveId, entry, decision) => {
        const target = typeof entry === 'string' ? { tool: entry } : (entry || {});
        const capabilityId = typeof target.capabilityId === 'string' && target.capabilityId !== '' ? target.capabilityId : null;
        const tool = typeof target.tool === 'string' && target.tool !== '' ? target.tool : null;
        const label = typeof target.label === 'string' && target.label !== '' ? target.label : (capabilityId || tool || '能力');
        if (busyKey !== '' || typeof archiveId !== 'string' || archiveId === '' || (capabilityId === null && tool === null)) return;
        setBusyKey(`consent:${archiveId}:${capabilityId || tool}:${decision}`);
        setError('');
        setNotice('');
        try {
          await requestJson(`${API_BASE}/archives/${encodeURIComponent(archiveId)}/idle-consent`, {
            method: 'POST',
            body: JSON.stringify(capabilityId === null ? { tool, decision } : {
              capabilityId, ...(tool === null ? {} : { tool }), label, decision,
            }),
          });
          if (disposedRef.current) return;
          setNotice(decision === 'grant' ? `已同意她在空闲时使用能力「${label}」` : `已拒绝能力「${label}」`);
          await loadGlobal();
        } catch (caught) {
          if (isAbortError(caught) || disposedRef.current) return;
          setError(errorText(caught));
        } finally {
          if (!disposedRef.current) setBusyKey('');
        }
      };

      const ackOutbox = async (archiveId, index) => {
        if (busyKey !== '' || typeof archiveId !== 'string' || archiveId === '' || !Number.isInteger(index)) return;
        setBusyKey(`ack:${archiveId}:${index}`);
        setError('');
        setNotice('');
        try {
          await requestJson(`${API_BASE}/archives/${encodeURIComponent(archiveId)}/idle-outbox/ack`, {
            method: 'POST',
            body: JSON.stringify({ indices: [index] }),
          });
          if (disposedRef.current) return;
          setNotice('已把该条消息标为已读（不会自动写入对话）');
          await loadGlobal();
        } catch (caught) {
          if (isAbortError(caught) || disposedRef.current) return;
          setError(errorText(caught));
        } finally {
          if (!disposedRef.current) setBusyKey('');
        }
      };

      const outbox = snapshot && Array.isArray(snapshot.outbox) ? snapshot.outbox : [];
      const consent = snapshot && Array.isArray(snapshot.consent) ? snapshot.consent : [];
      const corrupt = snapshot && Array.isArray(snapshot.corrupt) ? snapshot.corrupt : [];
      if (snapshot === null || (outbox.length === 0 && consent.length === 0)) return null;

      const order = [];
      const groups = new Map();
      const groupOf = (item) => {
        const id = item && typeof item.archiveId === 'string' ? item.archiveId : '';
        if (id === '') return null;
        if (!groups.has(id)) {
          groups.set(id, { archiveId: id, label: idleArchiveLabel(item), outbox: [], consent: [] });
          order.push(id);
        }
        return groups.get(id);
      };
      for (const item of outbox) {
        const group = groupOf(item);
        if (group !== null) group.outbox.push(item);
      }
      for (const item of consent) {
        const group = groupOf(item);
        if (group !== null) group.consent.push(item);
      }

      const disabled = busyKey !== '';
      const renderGroup = (group) => {
        const firstOutbox = group.outbox.length > 0 ? group.outbox[0] : null;
        const extraOutbox = group.outbox.length - 1;
        return h(
          'div',
          { className: 'xinyun-idle-group', key: `idle-group-${group.archiveId}` },
          h('div', { className: 'xinyun-idle-name' }, group.label),
          firstOutbox === null
            ? null
            : h(
                'div',
                { className: 'xinyun-idle-line' },
                h('p', { className: 'xinyun-idle-text' },
                  `${
                    firstOutbox.kind === 'notice' ? '系统提示：' : ''
                  }${Array.isArray(firstOutbox.messages) && firstOutbox.messages.length > 0
                    ? firstOutbox.messages.join(' / ')
                    : '（空消息）'}`),
                extraOutbox > 0
                  ? h('span', { className: 'xinyun-admin-hint' }, `还有 ${extraOutbox} 条待说消息`)
                  : null,
                h('div', { className: 'xinyun-admin-actions' },
                  h('button', {
                    type: 'button',
                    className: 'xinyun-admin-button',
                    disabled,
                    onClick: () => { void ackOutbox(group.archiveId, firstOutbox.index); },
                  }, '知道了'),
                ),
              ),
          group.consent.map((row, index) => h(
            'div',
            { className: 'xinyun-idle-line', key: `idle-consent-${group.archiveId}-${index}-${row.capabilityId || row.tool}` },
            h('p', { className: 'xinyun-idle-text' },
              `请求同意能力：${row.label || row.tool}${row.capabilityId ? `（${row.capabilityId}）` : ''}${row.reason ? `（${row.reason}）` : ''}`),
            h('div', { className: 'xinyun-admin-actions' },
              h('button', {
                type: 'button',
                className: 'xinyun-admin-button xinyun-admin-primary',
                disabled,
                onClick: () => { void actConsent(group.archiveId, row, 'grant'); },
              }, '同意'),
              h('button', {
                type: 'button',
                className: 'xinyun-admin-button',
                disabled,
                onClick: () => { void actConsent(group.archiveId, row, 'revoke'); },
              }, '拒绝'),
            ),
          )),
        );
      };

      return h(
        'aside',
        { className: 'xinyun-idle-overlay', role: 'status', 'aria-label': '心云的待说消息与待同意能力' },
        h('div', { className: 'xinyun-idle-head' },
          h('span', { className: 'xinyun-idle-title' }, '心云 · 待办'),
          h('span', { className: 'xinyun-admin-hint' }, '只读提醒，不会自动写入对话'),
        ),
        order.map((id) => renderGroup(groups.get(id))),
        corrupt.length > 0
          ? h('p', { className: 'xinyun-admin-warn' }, `有 ${corrupt.length} 个档案块的数据损坏（未改动文件）`)
          : null,
        error !== '' ? h('p', { className: 'xinyun-admin-error' }, error) : null,
        notice !== '' ? h('p', { className: 'xinyun-admin-ok' }, notice) : null,
      );
    }

    class IdleErrorBoundary extends React.Component {
      constructor(props) {
        super(props);
        this.state = { error: null };
      }

      static getDerivedStateFromError(error) {
        return { error };
      }

      render() {
        if (this.state.error) return null;
        return this.props.children;
      }
    }

    function XinyunIdleOverlay() {
      return h(IdleErrorBoundary, null, h(XinyunIdleOverlayCard));
    }

    function XinyunSettings() {
      return h(ErrorBoundary, null, h(XinyunPage));
    }

    function apply(ctx) {
      clientContext = ctx || null;
      const register = () => {
        const disposeSettings = ctx.slots.inject('settings.section', () => ctx.slots.register(
          {
            name: 'settings.section',
            id: 'xinyun',
            order: 50,
            label: () => '心云档案',
            inject: () => ({}),
          },
          XinyunSettings,
        ));
        const disposeOverlay = ctx.slots.inject('shell.overlay', () => ctx.slots.register(
          {
            name: 'shell.overlay',
            id: 'xinyun-idle',
            order: 80,
          },
          XinyunIdleOverlay,
        ));
        return () => {
          if (typeof disposeSettings === 'function') disposeSettings();
          if (typeof disposeOverlay === 'function') disposeOverlay();
        };
      };
      if (typeof ctx.effect === 'function') {
        ctx.effect(() => {
          const dispose = register();
          return () => {
            if (typeof dispose === 'function') dispose();
          };
        });
      } else {
        register();
      }
    }

    return {
      inject: ['slots'],
      apply,
    };
  },
});
