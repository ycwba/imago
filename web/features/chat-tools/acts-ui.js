/* 助手工具目录 · UI 原语动作（填 / 点），门面装配见 ../chat-tools.js。 */
export function createChatToolsActsUi(S) {
  const { cap, findUI, labelOf, notForAi, riskyOf, uiInventory, zoneOf } = S;
  /* ---------- UI 原语的校验与执行 ----------
     `check` 返回的东西会**原样画在确认卡片上**（与 generate / set_setting 同一张卡），
     所以字段名是给人看的（「在哪一块 / 现在是什么 / 要改成什么」），不是给机器解析的。 */
  /* 参数别名只在这里归一一次：check 与 run 以前各读各的（check 认 within/在哪/块，
     run 只认 within），模型照着报错换成「在哪」再提交，执行侧就拿到空块名 ——
     同名控件一多就可能点错那一颗。 */
  function uiArgs(a, kind) {
    a = a && typeof a === 'object' ? a : {};
    const zhName = kind === 'button' ? a.按钮 : a.控件;
    return {
      name: String(a.name || zhName || a.label || '').trim(),
      within: String(a.within || a.在哪 || a.块 || '').trim(),
      value: a.value === undefined || a.value === null ? '' : String(a.value),
    };
  }
  function fillCheck(a) {
    if (!a || typeof a !== 'object') return { err: 'fill 的参数要是一个 JSON 对象：{"name":"控件名","value":"要填的内容"}' };
    const { name, value, within } = uiArgs(a, 'input');
    if (!name) return { err: '要给 name（控件上看得见的文字）。先 page_state 看清单，别凭印象猜。' };
    const r = findUI(name, 'input', within);
    if (!r.hit) {
      const near = uiInventory('input', 40).列出.filter(x => String(x.名字).indexOf(name.slice(0, 2)) >= 0).slice(0, 8);
      return { err: '这一页找不到叫「' + name + '」的输入框'
        + (within ? '（限定在「' + within + '」那一块里找）' : '')
        + '。相近的有：' + (near.length ? near.map(x => '「' + x.名字 + '」').join('、') : '（这一页当前没有可填的输入框 —— 可能要先切到那一步，或者它在别的页面上，用 go 先跳过去）') };
    }
    const el = r.hit;
    const tag = (el.tagName || '').toLowerCase();
    /* 下拉要选的是一个**存在的选项**：给一个表里没有的值，页面照写进去就是「界面上不认的那个值」 */
    if (tag === 'select') {
      const opts = Array.from(el.options || []).map(o => String(o.value));
      if (value && opts.indexOf(value) < 0) {
        return { err: '「' + name + '」这个下拉里没有「' + value + '」这一项。只能选：' + (opts.slice(0, 20).join(' / ') || '（空）') };
      }
    }
    /* 人话是**卡片上一行行的正文**（runNode 按数组逐行画），所以字段名要说给人听。 */
    const 现在 = String(el.value || '').slice(0, 80);
    return { 说明: '往「' + zoneOf(el) + '」的' + (tag === 'select' ? '下拉' : tag === 'textarea' ? '多行输入框' : '输入框') + '里填一段字（不提交）',
      人话: ['控件：' + cap(labelOf(el), 60),
        '位置：' + zoneOf(el),
        '现在：' + (现在 || '（空）'),
        '要填：' + (value ? cap(value, 200) : '（清空这一栏）'),
        '之后：只是填好，等你自己按按钮'],
      说: '只填不点：填完不会自动提交（提交/生成那一类按钮一律要用户自己按）' };
  }
  async function runFill(a, pin) {
    const { name, within, value } = uiArgs(a, 'input');
    const r = findUI(name, 'input', within);
    if (!r.hit) return { ok: false, text: '那个输入框已经不在页面上了（可能重画过）—— 再查一次 page_state' };
    const el = r.hit;
    /* 页面大多靠 input/change 事件把值落盘（bindText 那一路），所以两个都要发。
       只发 input 会让「存盘」那条路拿不到值 —— 填了字一刷新就没。 */
    try {
      if (el.tagName === 'SELECT') {
        el.value = value;
        if (window.Dropdowns && Dropdowns.sync) Dropdowns.sync(el);
      } else {
        /* 原生 setter 绕开框架的 value 追踪（React 之类），本项目是原生但仍走这一份最稳 */
        const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value');
        if (setter && setter.set) setter.set.call(el, value); else el.value = value;
      }
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      try { if (window.focusQuiet) window.focusQuiet(el); else el.focus(); } catch (e) {}
      if (typeof pin === 'function') pin();
      return { ok: true, text: '已经填好「' + cap(labelOf(el), 30) + '」：' + cap(value, 60)
        + '（等你自己按提交按钮）' };
    } catch (e) {
      return { ok: false, text: '填不进去：' + errText(e) };
    }
  }
  function clickCheck(a) {
    if (!a || typeof a !== 'object') return { err: 'click 的参数要是一个 JSON 对象：{"name":"按钮上的文字"}' };
    const { name, within } = uiArgs(a, 'button');
    if (!name) return { err: '要给 name（按钮上看得见的文字）。先 page_state 看清单。' };
    const r = findUI(name, 'button', within);
    if (!r.hit) {
      const near = uiInventory('button', 40).列出.filter(x => String(x.名字).indexOf(name.slice(0, 2)) >= 0).slice(0, 8);
      return { err: '这一页找不到叫「' + name + '」的按钮'
        + (within ? '（限定在「' + within + '」那一块里找）' : '')
        + '。相近的有：' + (near.length ? near.map(x => '「' + x.名字 + '」').join('、') : '（这一页当前没有可点的按钮 —— 可能要先切到那一步，或者它在别的页面上，用 go 先跳过去）') };
    }
    const el = r.hit;
    /* 同名多个 → **不说「找到了哪一颗」**，直说「有几颗、用 within 限定」。
       随手挑一个就是替用户在三个「重拍」里赌一个（页面里同名按钮一抓一把）。
       判据是**这一页里可见控件中逐字等于这个名字的个数**，不是「匹配得分最高的那几个」——
       用后者会漏掉那些文字更长的（它们得分低但仍然是同一个按钮）。 */
    const same = Array.from(document.querySelectorAll('button,[role=button],a.btn,.ui-linkbtn'))
      .filter(x => x.offsetParent && !x.disabled && !notForAi(x) && labelOf(x).trim() === name);
    if (same.length > 1) {
      const wh = Array.from(new Set(same.map(x => zoneOf(x)))).filter(Boolean);
      return { err: '这一页有 ' + same.length + ' 个按钮都叫「' + name + '」'
        + (wh.length ? '，分别在「' + wh.slice(0, 4).join('」「') + '」' : '') + '。'
        + '用 within 指定在哪一块找（{"name":"' + name + '","within":"' + (wh[0] || '') + '"}）' };
    }
    const risky = riskyOf(labelOf(el));
    return { 说明: '点一下「' + zoneOf(el) + '」里的「' + cap(labelOf(el), 40) + '」'
        + (risky ? '（这一颗是' + risky + '类动作）' : ''),
      人话: ['按钮：' + cap(labelOf(el), 60),
        '位置：' + zoneOf(el),
        risky ? '注意：这是一件' + risky + '的事，可能会花钱或删掉本机数据 —— 真正点下去之前还会再问你一次'
          : '之后：点完界面会自己重画',
        '之后：点了之后发生了什么，你自己看一眼确认'],
      危险动作: risky || '',
      说: risky ? ('这一颗是「' + risky + '」类动作 —— 真执行前请再确认一次：它可能花钱或删掉本机数据')
        : '点下去之后界面会自己重画；助手不会替你再点别的' };
  }
  async function runClick(a, pin) {
    const { name, within } = uiArgs(a, 'button');
    const r = findUI(name, 'button', within);
    if (!r.hit) return { ok: false, text: '那个按钮已经不在页面上了（可能重画过）—— 再查一次 page_state' };
    const el = r.hit, nm = labelOf(el);
    /* 危险动作要**第二次**确认：用户点的是「执行」这一下，
       而这一下等于替他点了一颗会花钱/会删数据的按钮 —— 那不该由一次点击就生效。
       二次确认摆的是那颗按钮自己的文字与所在块，不是我们编的说法。 */
    const risky = riskyOf(nm);
    if (risky && window.Confirm && Confirm.ask) {
      const ok = await Confirm.ask({
        title: '确定要点「' + nm + '」？',
        body: '它在「' + zoneOf(el) + '」那一块。这是一颗' + risky + '类的动作，可能会花钱或删掉本机数据 —— 要助手替你点下去吗？',
        okLabel: '点它', danger: true,
      });
      if (!ok) return { ok: false, text: '没有点（你取消了）' };
    }
    try {
      el.click();
      if (typeof pin === 'function') pin();
      return { ok: true, text: '点了「' + cap(nm, 40) + '」。界面已经自己更新 —— 这一步之后发生了什么，你自己看一眼确认' };
    } catch (e) {
      return { ok: false, text: '点不动：' + errText(e) };
    }
  }

  return { uiArgs, fillCheck, runFill, clickCheck, runClick };
}
