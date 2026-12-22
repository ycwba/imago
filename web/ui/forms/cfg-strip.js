/* 表单族 · CfgStrip 型号与配置条，门面装配见 ../forms.js。 */
/* ============================================================================
   CfgStrip —— 「型号与配置」那一条的画法 / 接线 / 重画，全站只有这一份。
   拆分镜审阅弹窗与「生成全部分镜」范围弹窗都调它；它自己不认识型号目录、也不认识任何
   配置键 —— 画什么 / 写哪儿全问调用方递的适配器 A：
     A.catalog / A.fields(row) / A.advDecls(row) / A.advHTML(row)
     A.start(row) / A.setModel(row,key) / A.setParam(row,key,value)
     A.readAdv(row,root) / A.toggleTopBool(row,key)
   opt: { u, model:false 不画型号, sparse:true 空值=不统一 }。
   hooks: { touch(), changed(kind,key), repaint(), note(text,bad) }。
   ========================================================================== */
window.CfgStrip = (function () {
  const modelKeyOf = (row, A) => {
    const c = (row && (row.cfg || row.base)) || null;
    if (!c) return '';
    if (c.modelKey) return c.modelKey;
    const mid = String(c.model || '');
    if (!mid) return '';
    const bare = mid.slice(mid.lastIndexOf('/') + 1);
    const hit = A && A.catalog && A.catalog.byId ? A.catalog.byId.get(bare) : null;
    return hit ? hit.key : mid;
  };
  function cfgStripHTML(row, A, opt) {
    if (!A) return '';
    const o = opt || {}, id = o.u === undefined ? (row && row.u) : o.u;
    const sparse = !!o.sparse;
    const modelOpts = (() => {
      const cat = A.catalog || { list: [] };
      const cur = modelKeyOf(row, A);
      const groups = new Map();
      (cat.list || []).forEach(e => {
        const g = groups.get(e.providerName) || [];
        g.push(e); groups.set(e.providerName, g);
      });
      /* 「按程序默认」只在还没选过型号的行上给：已经定了型号的行摆一个空选项，
         选了它又回落到底稿上那个型号，看着像点了没反应。批量顶部把空值当「不统一」。 */
      let out = cur ? '' : '<option value="">' + (sparse ? '（不统一）' : '（按程序默认）') + '</option>';
      let hit = !cur;
      groups.forEach((list, name) => {
        out += '<optgroup label="' + window.esc(name) + '">' + list.map(e => {
          if (e.key === cur) hit = true;
          return '<option value="' + window.esc(e.key) + '"' + (e.key === cur ? ' selected' : '') + '>'
            + window.esc(e.name) + '</option>';
        }).join('') + '</optgroup>';
      });
      if (!hit && cur) out += '<option value="' + window.esc(cur) + '" selected>' + window.esc(cur) + '（当前）</option>';
      return out;
    })();
    const flds = ((A.fields && A.fields(row)) || []).filter(f => f && f.draw !== false);
    const cells = flds.map(f => {
      const val = f.value === undefined || f.value === null ? '' : String(f.value);
      const head = '<span class="bcfg-i"><i>' + window.esc(f.label) + '</i>';
      if (f.kind === 'int' || f.kind === 'number') {
        return head + '<input class="ui-inp bcfg-in" type="number" step="'
          + (f.kind === 'int' ? '1' : 'any') + '" data-cfg="' + window.esc(f.key) + '" data-u="' + window.esc(id)
          + '" value="' + window.esc(val) + '"'
          + (f.min !== undefined && Number.isFinite(Number(f.min)) ? ' min="' + f.min + '"' : '')
          + (f.max !== undefined && Number.isFinite(Number(f.max)) ? ' max="' + f.max + '"' : '')
          + '></span>';
      }
      return head + '<select class="bcfg-sel" data-native data-cfg="' + window.esc(f.key)
        + '" data-u="' + window.esc(id) + '">'
        + (sparse ? '<option value=""' + (val === '' ? ' selected' : '') + '>不统一</option>' : '')
        + (f.list || []).map(v => '<option value="' + window.esc(v) + '"'
          + (String(v) === val ? ' selected' : '') + '>' + window.esc(v) + '</option>').join('')
        + '</select></span>';
    }).join('');
    const adv = (A.advDecls && A.advDecls(row)) || { count: 0 };
    const advBtn = adv.count
      ? '<button type="button" class="chip sm bcfg-adv" data-adv="' + window.esc(id) + '">高级 (' + adv.count + ')</button>' : '';
    const advBox = adv.count
      ? '<div class="bcfg-advbox" data-advbox="' + window.esc(id) + '" hidden>'
        + ((A.advHTML && A.advHTML(row)) || '') + '</div>' : '';
    const modelCell = o.model === false ? ''
      : '<span class="bcfg-i bcfg-m"><i>型号</i><select class="bcfg-sel bcfg-model" data-native'
        + ' data-model="' + window.esc(id) + '">' + modelOpts + '</select></span>';
    return '<div class="bcfg-row">' + modelCell + cells + advBtn + '</div>' + advBox;
  }
  function bindCfgStrip(box, row, A, hooks) {
    if (!box || !A) return;
    const h = hooks || {}, touch = () => { if (h.touch) h.touch(); };
    const changed = (kind, key) => { if (h.changed) h.changed(kind, key); };
    const sel = box.querySelector('.bcfg-model');
    if (sel) sel.onchange = () => {
      touch();
      if (A.setModel) A.setModel(row, sel.value);
      changed('model');
      if (h.repaint) h.repaint();
    };
    box.querySelectorAll('[data-cfg]').forEach(el => {
      /* 一律在 change 上落值：数值格打一半（空串 / 只有负号）不该被当成一个取值。 */
      el.onchange = () => { touch(); if (A.setParam) A.setParam(row, el.dataset.cfg, el.value); changed('param', el.dataset.cfg); };
    });
    const advBtn = box.querySelector('.bcfg-adv'), advBox = box.querySelector('.bcfg-advbox');
    if (!advBtn || !advBox) return;
    advBtn.onclick = () => { advBox.hidden = !advBox.hidden; advBtn.classList.toggle('on', !advBox.hidden); };
    const syncAdv = () => {
      touch();
      if (A.readAdv) {
        const got = A.readAdv(row, advBox);
        if (got && row.cfg) {
          row.cfg.adv = { bools: got.bools || {}, topBools: got.topBools || {}, shape: got.shape || {} };
          if (got.bad && got.bad.length && h.note) h.note(got.bad.join('、'), true);
        }
      }
      changed('adv');
    };
    advBox.querySelectorAll('[data-bool],[data-sf]').forEach(el => { el.onchange = syncAdv; });
    advBox.querySelectorAll('[data-tb]').forEach(btn => {
      btn.onclick = () => {
        touch();
        if (A.toggleTopBool) A.toggleTopBool(row, btn.getAttribute('data-tb'));
        changed('adv');
        if (h.repaint) h.repaint();
      };
    });
  }
  function paint(box, row, A, hooks, opt) {
    if (!box) return;
    const wasOpen = (() => {
      const b = box.querySelector('.bcfg-advbox');
      return !!(b && !b.hidden);
    })();
    box.innerHTML = cfgStripHTML(row, A, opt);
    if (wasOpen) {
      const b = box.querySelector('.bcfg-advbox');
      if (b) b.hidden = false;
      const btn = box.querySelector('.bcfg-adv');
      if (btn) btn.classList.add('on');
    }
    bindCfgStrip(box, row, A, hooks);
  }
  return { html: cfgStripHTML, bind: bindCfgStrip, paint: paint, modelKeyOf: modelKeyOf };
})();
