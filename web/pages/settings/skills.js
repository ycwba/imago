/* 设置页域：Skill 卡（场景 / 清单 / 新建编辑） —— 由 settings.js 按卡片域机械拆出（纯搬移，不改逻辑与文案）。
   跨域依赖只走 createSettingsSkills(deps) 递入；后建域的函数由装配层给转发、调用时现取，
   与拆分前同一闭包里函数声明提升同义。注册表与环境密钥住 state.js。 */
import { ref, reactive, computed, nextTick } from '../../../vue.runtime.esm-browser.prod.js';

export function createSettingsSkills(deps) {
  const {
    q,
  } = deps;

  /* ---------- Skill：按「使用场景」组织 ----------
     一级菜单 = 场景（分组与场景声明在 TextAI.SKILL_SCENE_GROUPS / SKILL_SCENES；
     场景名与「用在哪」沿用 PROMPTS —— 那是这条指令的唯一说明处）。
     点一个场景 → 右边给两件事：
       ① 这一步会拿到什么：变量表（TextAI.SKILL_VARS，按 contract 声明 —— **场景级**，
          不跟着某一份 Skill 走：换一份写法，喂料方式不变）
       ② 这个场景的 Skill：这一 contract 下的每一份，谁在生效、有没有冲突、怎么接管
     全量清单退到「全部 Skill」一个二级入口 —— 原来它与一级菜单并排，是那处重复的来源。
     解析与写盘全在代理的 skills-store。「复制为我的」「导出」两条已整族删除：
     要自己写一份就在浏览器里新建（下面那张 skillForm 表单）。 */
  const SKILL_FILTERS = [['all', '全部'], ['enabled', '已启用'], ['disabled', '已停用'], ['builtin', '内置'], ['user', '我的']];
  const skillItems = ref([]);
  const skillReady = ref(false);
  const skillMsg = ref('');
  const skillBusy = ref(false);
  const skillFileEl = ref(null);
  const skillChipsEl = ref(null);
  const skillPreEl = ref(null);
  /* 场景轨选中哪一个 / 右栏当前是「场景详情」「全部 Skill」还是「新建（编辑）Skill」 */
  const skillSceneKey = ref('');
  const skillMode = ref('scene');
  const skillQ = ref('');
  const skillAllQ = ref('');
  const skillAllFilter = ref('all');
  const skillSelId = ref('');        /* 展开了正文的那一份 */
  const skillActive = ref(null);     /* 当前场景里正在生效的那一份（正文用来查占位符） */
  const skillFiles = ref([]);
  const skillFilePath = ref('');
  const skillFileNote = ref('');
  let skillExpectedHash = '';
  let skillImportTarget = '';        /* 「导入同 id 更新」针对哪一份 */
  let skillFormHash = '';            /* 编辑时那份的当前 hash（更新要拿它对账） */
  /* 新建 / 编辑：浏览器里直接写一份 SKILL.md（frontmatter 由表单生成，正文自己敲） */
  const skillForm = reactive({
    mode: 'create', id: '', name: '', description: '', contract: '',
    triggers: '', pages: [], body: '', version: 1,
  });
  /* 页面能勾的页面（Skill 的 pages 字段只收页面文件名）：从路由表现取，不另抄一份 */
  const skillPages = computed(() => {
    const pages = (window.WB_ROUTES && window.WB_ROUTES.pages) || [];
    return pages.filter(p => p && p.file).map(p => p.file);
  });

  /* 场景表：分组 + 每组里的场景。场景名与「用在哪」从 PROMPTS 取（唯一说明处），
     SKILL_SCENES 里自带的那两条（助手、拆分镜素材判定）是 PROMPTS 没有的。 */
  const skillSceneTree = computed(() => {
    const TA = window.TextAI || {};
    const meta = {};
    (TA.PROMPTS || []).forEach(g => (g.items || []).forEach(it => { meta[it.key] = it; }));
    const groups = (TA.SKILL_SCENE_GROUPS || []).map(g => ({ id: g.id, name: g.name, note: g.note || '', scenes: [] }));
    const byId = {};
    groups.forEach(g => { byId[g.id] = g; });
    (TA.SKILL_SCENES || []).forEach(sc => {
      const g = byId[sc.group];
      if (!g) return;
      const pm = meta[sc.key] || null;
      g.scenes.push({
        key: sc.key, group: sc.group, assistant: !!sc.assistant,
        contract: (TA.SKILL_CONTRACT || {})[sc.key] || '',
        label: sc.label || (pm && pm.label) || sc.key,
        used: sc.used || (pm && pm.used) || '',
      });
    });
    return groups.filter(g => g.scenes.length);
  });

  /* 场景轨的搜索：场景名 / 说明 / 这一场景下的 Skill 名与 id 都算命中 */
  const skillTree = computed(() => {
    const kw = String(skillQ.value || '').trim().toLowerCase();
    if (!kw) return skillSceneTree.value;
    return skillSceneTree.value.map(g => ({
      id: g.id, name: g.name, note: g.note,
      scenes: g.scenes.filter(sc => {
        const hay = [sc.label, sc.used, sc.contract].concat(
          skillSceneState(sc).list.map(x => x.id + ' ' + x.name)
        ).join(' ').toLowerCase();
        return hay.indexOf(kw) >= 0;
      }),
    })).filter(g => g.scenes.length);
  });

  const skillScene = computed(() => {
    const tree = skillSceneTree.value;
    for (const g of tree) for (const sc of g.scenes) if (sc.key === skillSceneKey.value) return sc;
    /* 还没选过时落在第一个「占固定位」的场景上 —— 助手那一项不占位，不该是落点 */
    for (const g of tree) for (const sc of g.scenes) if (!sc.assistant) return sc;
    return tree.length ? (tree[0].scenes[0] || null) : null;
  });

  /* 这个场景里的 Skill 与槽位状态。服务端口径（skills-store）：占 contract 的场景
     **恰好一份启用** —— 停掉最后一份被拒、卸载最后一份把内置顶回来、开机修老状态，
     所以「谁在生效」就是启用中的那一份；没有 conflict 一说。 */
  function skillSceneState(sc) {
    const items = skillItems.value || [];
    if (!sc) return { list: [], active: null, lamp: 'empty', text: '空档' };
    if (sc.assistant) {
      const on = items.filter(x => x && x.enabled);
      return { list: on, active: null, lamp: 'asst', text: on.length + ' 份已启用' };
    }
    const list = items.filter(x => x && x.contract === sc.contract);
    const active = list.find(x => x.enabled) || null;
    return {
      list, active,
      lamp: active ? (active.source === 'user' ? 'mine' : 'builtin') : 'empty',
      text: active ? (active.source === 'user' ? '我的' : '内置') : '空档',
    };
  }
  const skillSceneNow = computed(() => skillSceneState(skillScene.value));
  function isSceneActive(s) {
    const st = skillSceneNow.value;
    return !!(st.active && st.active.id === s.id);
  }
  /* 这份 Skill 是它场景里最后一份启用的 → 停用按钮就地压住（服务端也会拒）。
     助手那些不占 contract 的不受限。 */
  function isLastEnabled(s) {
    if (!s || !s.enabled || !s.contract) return false;
    return !(skillItems.value || []).some(x => x && x.enabled && x.contract === s.contract && x.id !== s.id);
  }
  /* 这一步会拿到什么（变量表）：场景级 —— TextAI.SKILL_VARS 按 contract 声明 */
  const skillSceneVars = computed(() => {
    const sc = skillScene.value;
    if (!sc || !sc.contract) return [];
    const TA = window.TextAI || {};
    return (TA.SKILL_VARS || {})[sc.contract] || [];
  });
  /* 生效中的那份正文用了场景说明里没登记的占位符 → 提醒（程序不会填这个位置） */
  const skillSceneUnknown = computed(() => {
    const act = skillActive.value;
    if (!act || !act.body) return [];
    const known = skillSceneVars.value.map(v => v.name);
    const names = (window.TplVars && TplVars.names) ? TplVars.names(act.body) : [];
    return names.filter(n => known.indexOf(n) < 0);
  });
  /* 「全部 Skill」里的清单（筛选 + 搜索） */
  const skillAllFiltered = computed(() => {
    const kw = String(skillAllQ.value || '').trim().toLowerCase();
    return (skillItems.value || []).filter(it => {
      if (skillAllFilter.value === 'enabled' && !it.enabled) return false;
      if (skillAllFilter.value === 'disabled' && it.enabled) return false;
      if (skillAllFilter.value === 'builtin' && it.source !== 'builtin') return false;
      if (skillAllFilter.value === 'user' && it.source !== 'user') return false;
      if (!kw) return true;
      const hay = [it.id, it.name, it.description, (it.triggers || []).join(' '), it.contract].join(' ').toLowerCase();
      return hay.indexOf(kw) >= 0;
    });
  });
  const skillCntText = computed(() => skillAllFiltered.value.length + ' / ' + (skillItems.value || []).length + ' 份 Skill');
  /* 这份 Skill 归哪个场景（全量清单里那一列） */
  function skillSceneNameOf(contract) {
    if (!contract) return '—';
    const tree = skillSceneTree.value;
    for (const g of tree) for (const sc of g.scenes) if (sc.contract === contract) return sc.label;
    return contract;
  }

  /* 点一个场景 = 右边换成这个场景的详情（变量表 + 这一场景的 Skill）。 */
  function pickSkillScene(sc) {
    if (!sc) return;
    skillSceneKey.value = sc.key;
    skillMode.value = 'scene';
    skillSelId.value = '';
    skillFiles.value = [];
    skillFilePath.value = '';
    if (skillPreEl.value) skillPreEl.value.textContent = '';
    loadSceneActive(sc);
  }
  /* 当前场景里正在生效的那一份的正文 —— 用来查它用了哪些占位符 */
  async function loadSceneActive(sc) {
    const key = sc && sc.key;
    skillActive.value = null;
    const st = skillSceneState(sc);
    if (!st.active) return;
    try {
      const d = await window.WbSkills.full(st.active.id);
      /* 等这一趟的功夫里可能已经切到别的场景了 —— 别把上一格的正文按到这一格上 */
      if (key && skillScene.value && skillScene.value.key !== key) return;
      skillActive.value = d;
    } catch (e) { /* 读不出来就不提占位符那一条，别的照常 */ }
  }
  function openSkillAll() {
    skillMode.value = 'all';
    nextTick(() => paintSkillChips());
  }
  function closeSkillAll() {
    skillMode.value = 'scene';
  }

  function paintSkillChips() {
    if (!window.Chips || !skillChipsEl.value) return;
    window.Chips.render(skillChipsEl.value, SKILL_FILTERS, skillAllFilter.value, v => {
      skillAllFilter.value = v;
      paintSkillChips();
    });
  }
  function onSkillSearch(e) { skillQ.value = e.target.value; }
  function onSkillAllSearch(e) { skillAllQ.value = e.target.value; }

  async function reloadSkills(force) {
    if (!window.WbSkills) { skillMsg.value = 'Skill 客户端没有加载'; return; }
    skillBusy.value = true;
    try {
      skillItems.value = await window.WbSkills.list(!!force);
      if (skillSelId.value && !skillItems.value.some(x => x.id === skillSelId.value)) {
        skillSelId.value = '';
        skillFiles.value = [];
        skillFilePath.value = '';
        if (skillPreEl.value) skillPreEl.value.textContent = '';
      } else if (skillSelId.value) {
        await loadSkillDetail(skillSelId.value, true);
      }
      paintSkillChips();
      /* 当前场景里生效的那一份可能换人了（启停 / 卸载 / 装新的一份）→ 重读它的正文 */
      const sc = skillScene.value;
      if (sc) await loadSceneActive(sc);
    } catch (e) {
      skillMsg.value = '读不到 Skill 清单：' + errText(e);
    } finally {
      skillReady.value = true;
      skillBusy.value = false;
    }
  }

  async function loadSkillDetail(id, quiet) {
    const s = await window.WbSkills.full(id);
    const f = await window.WbSkills.files(id);
    skillFiles.value = f.files || [];
    if (!s.contentHash && f.hash) s.contentHash = f.hash;
    /* 变量表不跟着这一份走 —— 它跟着**场景**走（TextAI.SKILL_VARS 按 contract 声明）。
       这一份的正文只用来预览，以及算「它用了哪些占位符」那条提醒。 */
    const main = skillFiles.value.find(x => x.path === 'SKILL.md') || skillFiles.value[0];
    await openSkillFile(main ? main.path : '');
    if (!quiet) await nextTick();
  }

  /* 展开一份 Skill 的正文（文件树 + 预览）。同一时刻只展开一份。 */
  async function toggleSkillOpen(id) {
    if (!id) return;
    if (skillSelId.value === id) {
      skillSelId.value = '';
      skillFiles.value = [];
      skillFilePath.value = '';
      if (skillPreEl.value) skillPreEl.value.textContent = '';
      return;
    }
    skillSelId.value = id;
    skillBusy.value = true;
    try {
      await loadSkillDetail(id);
    } catch (e) {
      skillFiles.value = [];
      Toast.err('读不到这份 Skill：' + errText(e));
    } finally {
      skillBusy.value = false;
    }
  }

  /* 预览那一块 <pre> 在列表行里（v-for），普通 ref 会收成数组 —— 用函数 ref 拿准那一个。 */
  function setSkillPreEl(el) { skillPreEl.value = el; }

  async function openSkillFile(path) {
    skillFilePath.value = path || '';
    skillFileNote.value = '';
    await nextTick();
    if (!path) {
      if (skillPreEl.value) skillPreEl.value.textContent = '';
      return;
    }
    try {
      const text = await window.WbSkills.readFile(skillSelId.value, path);
      if (skillPreEl.value) skillPreEl.value.textContent = text;
      const n = text ? text.split(/\r?\n/).length : 0;
      skillFileNote.value = n + ' 行 · ' + text.length + ' 字';
    } catch (e) {
      if (skillPreEl.value) skillPreEl.value.textContent = '读不到这个文件：' + errText(e);
      skillFileNote.value = '读取失败';
    }
  }

  /* 启停：按行来（行上那一颗按钮），不再走「选中哪一份」那套。 */
  async function toggleSkillEnabled(id) {
    const it = (skillItems.value || []).filter(x => x.id === id)[0];
    if (!it) return;
    const on = !it.enabled;
    skillBusy.value = true;
    try {
      const r = await window.WbSkills.setEnabled(id, on);
      /* 同 contract 的原来那份被服务端**直接停掉**了 —— 回执里要点名，
         不然界面上突然少了一份在用，人会以为出错了。 */
      const dis = (r && r.displaced) || [];
      const tail = dis.length ? '（原来的 ' + dis.join('、') + ' 已自动停用）' : '';
      skillMsg.value = '✓ ' + (on ? '已启用 ' : '已停用 ') + id + tail + '：下一轮助手请求生效';
      await reloadSkills(true);
    } catch (e) {
      Toast.err(errText(e) || '切换失败');
    } finally {
      skillBusy.value = false;
    }
  }

  /* ---------- 新建 / 编辑：在浏览器里直接写一份 Skill ----------
     「添加新 Skill」开的是空白表单（contract 预填当前场景）；「编辑正文」开的是已有那一份。
     frontmatter 由表单生成，正文自己敲 —— 落盘走 /skills/install（新建）或 /skills/:id/update（改）。
     ⚠ 内置 Skill 只读：改不了内置那一份。要改就自己新建一份占同一个 contract
       （服务端会把同 contract 的内置那份自动停用）。 */
  function skillFormReset(sc) {
    skillForm.mode = 'create';
    skillForm.id = '';
    skillForm.name = '';
    skillForm.description = '';
    skillForm.contract = (sc && sc.contract) || (skillScene.value && skillScene.value.contract) || '';
    skillForm.triggers = '';
    skillForm.pages = [];
    skillForm.body = '';
    skillForm.version = 1;
    skillFormHash = '';
  }
  function openSkillNew() {
    const sc = skillScene.value;
    if (!sc || !sc.contract) {
      Toast.err('助手那一项不占固定位');
      return;
    }
    skillFormReset(sc);
    skillMode.value = 'new';
  }
  async function openSkillEdit(id) {
    const it = (skillItems.value || []).filter(x => x.id === id)[0];
    if (!it || it.source === 'builtin') { Toast.err('内置 Skill 是只读的 —— 要改就自己新建一份'); return; }
    skillBusy.value = true;
    try {
      const d = await window.WbSkills.full(id);
      skillForm.mode = 'edit';
      skillForm.id = d.id;
      skillForm.name = d.name || '';
      skillForm.description = d.description || '';
      skillForm.contract = d.contract || '';
      skillForm.triggers = (d.triggers || []).join('、');
      skillForm.pages = (d.pages || []).slice();
      skillForm.body = d.body || '';
      skillForm.version = d.version || 1;
      skillFormHash = d.contentHash || '';
      skillMode.value = 'new';
    } catch (e) {
      Toast.err('读不到这份 Skill：' + errText(e));
    } finally {
      skillBusy.value = false;
    }
  }
  /* frontmatter 由表单生成：id / name / description / triggers / pages / contract / version。
     正文原样接在后面 —— 那是这份 Skill 真正的内容。 */
  function skillFormFiles() {
    const trig = String(skillForm.triggers || '').split(/[、,，\s]+/).map(s => s.trim()).filter(Boolean);
    const pages = (skillForm.pages || []).filter(Boolean);
    const q = s => '"' + String(s || '').replace(/"/g, '').replace(/[\r\n]/g, ' ') + '"';
    const fm = ['---',
      'id: ' + String(skillForm.id || '').trim(),
      'name: ' + String(skillForm.name || '').replace(/[\r\n]/g, ' '),
      'description: ' + String(skillForm.description || '').replace(/[\r\n]/g, ' '),
      'triggers: [' + trig.map(q).join(', ') + ']',
      'pages: [' + pages.map(q).join(', ') + ']',
      'contract: ' + skillForm.contract,
      'version: ' + (skillForm.version || 1),
      '---', ''].join('\n');
    return [{ path: 'SKILL.md', text: fm + '\n' + String(skillForm.body || '') }];
  }
  async function saveSkillNew() {
    const id = String(skillForm.id || '').trim();
    if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(id)) { Toast.err('id 只能用小写字母、数字与连字符（2–41 个字符）'); return; }
    if (!String(skillForm.name || '').trim()) { Toast.err('给它起个名字'); return; }
    if (!String(skillForm.description || '').trim()) { Toast.err('写一句它管什么'); return; }
    if (!String(skillForm.body || '').trim()) { Toast.err('正文是空的'); return; }
    const wasEdit = skillForm.mode === 'edit';
    skillBusy.value = true;
    try {
      const files = skillFormFiles();
      if (wasEdit) {
        /* 更新是整目录换：不带上 references 等附属文件，它们会跟着没掉 —— 一并带回去。 */
        const extra = [];
        try {
          const fl = await window.WbSkills.files(id);
          for (const f of (fl.files || [])) {
            if (f.path === 'SKILL.md') continue;
            try { extra.push({ path: f.path, text: await window.WbSkills.readFile(id, f.path) }); }
            catch (e) { /* 读不到的那一个附属文件就跳过：只更新 SKILL.md 也算数 */ }
          }
        } catch (e) { /* 读不到附属文件就只更新 SKILL.md */ }
        await window.WbSkills.update(id, files.concat(extra), skillFormHash);
        skillMsg.value = '✓ 已更新 ' + id;
      } else {
        const r = await window.WbSkills.install(files, { enable: true });
        const s = r.skill || {};
        /* 装上去就等于「启用这一份」：同 contract 的原来那份**直接让位**（服务端干的），
           回执里点名是谁让的位。 */
        const dis = (r && r.displaced) || [];
        const tail = dis.length ? '（并已启用：原来的 ' + dis.join('、') + ' 已自动停用）' : '（并已启用）';
        skillMsg.value = '✓ 已新建 ' + s.id + tail;
      }
      skillMode.value = 'scene';
      await reloadSkills(true);
      if (wasEdit) await toggleSkillOpen(id);
    } catch (e) {
      Toast.err('保存失败：' + errText(e));
    } finally {
      skillBusy.value = false;
    }
  }
  function cancelSkillNew() {
    skillMode.value = 'scene';
    skillFormReset(null);
  }

  /* 「复制为我的 Skill」这条整族删掉了：内置只读，要自己写一份就用上面那张表单新建。 */

  function pickSkillFile(mode, id) {
    skillImportTarget = mode === 'update' ? (id || '') : '';
    if (skillImportTarget) {
      const it = (skillItems.value || []).filter(x => x.id === skillImportTarget)[0];
      if (!it || it.source === 'builtin') { skillImportTarget = ''; return; }
      /* 更新要拿当前 hash 对账：现场读一次（清单里没有 hash） */
      window.WbSkills.full(skillImportTarget).then(d => {
        skillExpectedHash = d.contentHash || '';
        if (skillFileEl.value) skillFileEl.value.click();
      }).catch(e => Toast.err('读不到这一份的当前版本：' + errText(e)));
      return;
    }
    skillExpectedHash = '';
    if (skillFileEl.value) skillFileEl.value.click();
  }

  async function skillFilesFromPick(file) {
    if (/\.zip$/i.test(file.name)) {
      if (!window.ZipRead) await window.__spaLoadScript('web/domain/zip-read.js', () => window.ZipRead);
      const r = await window.ZipRead.read(file);
      return r.files;
    }
    if (!/\.md$/i.test(file.name)) throw new Error('只接受 .md 或 .zip');
    if (file.size > 1024 * 1024) throw new Error('SKILL.md 超过 1MB');
    return [{ path: 'SKILL.md', text: await file.text() }];
  }

  async function onImportSkillFile(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    skillBusy.value = true;
    const target = skillImportTarget;
    try {
      const next = await skillFilesFromPick(file);
      if (target) {
        await window.WbSkills.update(target, next, skillExpectedHash);
        skillMsg.value = '✓ 已更新 ' + target;
        await reloadSkills(true);
      } else {
        const r = await window.WbSkills.importBundle(next, { enable: false });
        const s = r.skill || {};
        skillMsg.value = '✓ 已导入 ' + s.id + '（默认停用）';
        await reloadSkills(true);
      }
    } catch (err) {
      const msg = errText(err);
      if (err && err.currentHash) Toast.err('Skill 已经变了（当前 hash ' + String(err.currentHash).slice(0, 12) + '），刷新后再更新');
      else Toast.err('导入失败：' + msg);
      if (/已经变了/.test(msg)) { try { await reloadSkills(true); } catch (e2) {} }
    } finally {
      skillImportTarget = '';
      skillExpectedHash = '';
      skillBusy.value = false;
    }
  }

  /* 「导出」这条整族删掉了：Skill 不再往外发文件；要留一份就用「编辑正文」把内容拷走。 */

  async function removeSkill(id, e) {
    const it = (skillItems.value || []).filter(x => x.id === id)[0];
    if (!it) return;
    const btn = e && e.currentTarget;
    if (window.Confirm && Confirm.arm && btn) {
      if (window.Confirm.arm(btn, '确认卸载', {
        key: id,
        note: '卸载后 .skills/' + id + ' 的文件与启用状态都会被删除。',
      })) return;
    }
    skillBusy.value = true;
    try {
      const d = (await window.WbSkills.remove(id)) || {};
      /* 删的是场景里最后那份启用时，服务端已把内置份顶回来 —— 回执要点名。 */
      const tail = d.restored ? '（内置 ' + d.restored + ' 已顶回来）' : '';
      skillMsg.value = '✓ 已卸载 ' + id + tail;
      if (skillSelId.value === id) {
        skillSelId.value = '';
        skillFiles.value = [];
        skillFilePath.value = '';
        if (skillPreEl.value) skillPreEl.value.textContent = '';
      }
      await reloadSkills(true);
    } catch (err) {
      Toast.err('卸载失败：' + errText(err));
    } finally {
      skillBusy.value = false;
    }
  }

  function fmtSkillSize(n) {
    return window.fmtBytes(Number(n) || 0);
  }

  return {
    skillItems, skillBusy, skillMsg, skillFileEl, skillChipsEl, skillMode, skillTree,
    skillScene, skillSceneNow, skillSceneVars, skillSceneUnknown, skillSceneState,
    isSceneActive, isLastEnabled, pickSkillScene, openSkillAll, closeSkillAll,
    skillSceneNameOf, skillQ, skillAllQ, skillAllFiltered, skillSelId, skillFiles,
    skillFilePath, skillFileNote, skillCntText, skillPages, onSkillSearch,
    onSkillAllSearch, toggleSkillOpen, setSkillPreEl, openSkillFile, toggleSkillEnabled,
    pickSkillFile, onImportSkillFile, removeSkill, fmtSkillSize, skillForm,
    openSkillNew, openSkillEdit, saveSkillNew, cancelSkillNew, paintSkillChips, reloadSkills,
  };
}
