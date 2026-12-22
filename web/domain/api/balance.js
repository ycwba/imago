/* 接口层 · Api 余额解析与列表来源，门面装配见 ../api.js（经典脚本，排在门面之前加载）。 */
function createApiBalance(S) {
  return {
    /* 同一家刚报过余额不足：记一次。
       十分钟内再点合成，按钮上先把这句话说在前面 —— 让用户再发一次请求去换同一句拒
       虽然不扣费，但要白等一整轮，而这一条是刚刚才确认过的。合成成功就清掉。 */
    balOut: {
      KEY: 'sk_bal_out_',
      mark(provId) { try { localStorage.setItem('sk_bal_out_' + String(provId || ''), String(Date.now())); } catch (e) {} },
      clear(provId) { try { localStorage.removeItem('sk_bal_out_' + String(provId || '')); } catch (e) {} },
      recent(provId) {
        try {
          const t = Number(localStorage.getItem('sk_bal_out_' + String(provId || '')) || 0);
          return !!t && (Date.now() - t) < 10 * 60 * 1000;
        } catch (e) { return false; }
      },
    },
    balance(prov, raw) {
      const style = (prov && prov.balance && prov.balance.style) || 'micros';
      if (style === 'field') {
        /* GET /v1/account → { balance_cny: 27.103 }：金额直接是人民币元（不是 micros），
           字段名与单位都由 registry 的 balance.field / balance.unit 声明，页面不按平台 id 分支。
           `field` 支持点路径（响应嵌在 data 里时用 data.balance_cny）。 */
        const field = (prov && prov.balance && prov.balance.field) || 'balance';
        const v = Number(this.pickPath(raw, field));
        const ok = Number.isFinite(v);
        return { unit: ((prov && prov.balance && prov.balance.unit) || ''), available: ok ? v : '?', frozen: 0,
          ok: ok, err: ok ? '' : ('平台没返回 ' + field) };
      }
      if (style === 'wallet-credits') {
        const entry = Array.isArray(raw) ? raw[0] : ((raw && raw.data ? raw.data[0] : raw) || {});
        return { unit: '积分', available: entry.available ?? '?', frozen: entry.reserved ?? 0,
          note: entry.status || '', ok: entry.available != null };
      }
      if (style === 'openrouter-credits') {
        /* GET /api/v1/credits → { data: { total_credits, total_usage } }
           平台**没有「余额」字段**，只给累计充值与累计花费，两数相减才是剩下的；
           而且只有**管理密钥**能问（普通 API key 回 403）—— 问不到不等于余额是 0，err 要说清。 */
        const d = (raw && raw.data) || {};
        const bought = Number(d.total_credits), used = Number(d.total_usage);
        const ok = Number.isFinite(bought) && Number.isFinite(used);
        const r2 = v => Math.round(v * 1e4) / 1e4;
        return { unit: 'USD', available: ok ? r2(bought - used) : '?', frozen: 0,
          spent: Number.isFinite(used) ? r2(used) : null,
          note: '累计充值 ' + bought + ' − 累计花费 ' + used,
          ok: ok, err: ok ? '' : '没读到余额字段（这家要用「管理密钥」才能问余额，普通 API key 会被拒）' };
      }
      if (style === 'deepseek-balance') {
        /* GET /user/balance → { is_available, balance_infos:[{ currency, total_balance, granted_balance, topped_up_balance }] }
           total_balance 是**字符串**（"110.00"），不 Number 一下侧栏会拿它做字符串拼接。 */
        const list = (raw && raw.balance_infos) || (Array.isArray(raw) ? raw : []);
        const b = list[0] || {};
        const v = Number(b.total_balance);
        const ok = Number.isFinite(v);
        return { unit: b.currency || '', available: ok ? v : '?', frozen: 0,
          note: ok && b.currency ? ('单位 ' + b.currency + '（含赠金 ' + (b.granted_balance || 0) + '）') : '',
          ok: ok, err: ok ? '' : '平台没返回 balance_infos' };
      }
      if (style === 'moonshot-balance') {
        /* GET /v1/users/me/balance → { code, data: { available_balance, voucher_balance, cash_balance } }
           单位是**人民币元**（官方文档明说 available ≤ 0 就拒绝推理）。 */
        const d = (raw && raw.data) || {};
        const v = Number(d.available_balance);
        const ok = Number.isFinite(v);
        return { unit: ok ? 'CNY' : '', available: ok ? v : '?', frozen: 0,
          note: ok ? ('代金券 ' + (d.voucher_balance ?? 0) + ' + 现金 ' + (d.cash_balance ?? 0)) : '',
          ok: ok, err: ok ? '' : '平台没返回 data.available_balance' };
      }
      const entry = Array.isArray(raw) ? raw[0] : ((raw && raw.data ? raw.data[0] : raw) || {});
      const pick = v => (typeof v === 'object' && v ? (v.amount_micros ?? 0) : (v ?? 0));
      const yuan = v => Number(pick(v)) / 1e6;
      return { unit: '', available: yuan(entry.availableMicros ?? entry.available),
        frozen: yuan(entry.reservedMicros ?? entry.frozen ?? 0),
        spent: entry.spentMicros != null ? yuan(entry.spentMicros) : null,
        ok: entry.availableMicros != null || entry.available != null };
    },
    /* 取对象点路径（'parameters.quality'）—— 列表/轮询解析共用 */
    pick(raw, path) {
      if (!path) return undefined;
      return String(path).split('.').reduce((v, k) => (v == null ? undefined : v[k]), raw);
    },
    /* 把「列表条目 / 轮询响应」按 registry 的 list.map 解析成标准字段
       （轮询响应与列表条目同构，所以共用一份映射；平台差异全部在 REGISTRY 里） */
    parseItem(prov, raw) {
      if (!raw || typeof raw !== 'object') return null;
      const spec = (prov && prov.list) || {};
      const m = spec.map || {};
      const g = k => this.pick(raw, m[k]);
      const outsDecl = g('outputs');
      /* 产物两种写法：列表行给 output_asset_ids（id 串数组），详情端点给 outputs:[{asset_id}] ——
         只认声明字段的话，走详情的轮询永远拿不到产物号（卡片已完成却没图，占位卡也解不了）。 */
      const outsRaw = Array.isArray(outsDecl) ? outsDecl : (Array.isArray(raw.outputs) ? raw.outputs : []);
      const outIds = outsRaw.map(a => (typeof a === 'string' ? a : (a && (a.asset_id || a.assetId || a.id)) || '')).filter(Boolean);
      const firstOut = outIds[0] || null;
      const cRaw = g('credits');
      const credits = cRaw == null ? null
        : (typeof cRaw === 'object' ? (cRaw.charged ?? cRaw.held ?? null) : cRaw);
      const pm = g('priceMicros');
      const rawStatus = g('status') || '';
      /* 三档判定只有 classifyStatus 一份（见文件顶部）：认不出的状态不当终局，
         平台在产物字段写全之前常常先回一个空/陌生的状态串（SparkCine 的 statusMap 只声明了
         succeeded，中间态全落在这类）。把它算成 failed 会让卡片显示「生成失败」、轮询提前结掉，
         而真任务还在跑 —— 用户按「重试」就是重复扣费。 */
      const st = classifyStatus(spec, rawStatus);
      const isDone = st === 'done';
      const isFail = st === 'failed';
      /* 产物落本机：**放在 parseItem 里**（唯一被所有轮询路径共用的那一份解析），不在
         pollTask / pollMany / 各页各写一遍 —— 少一个入口就意味着「某个平台的产物永远不落盘」。
         offer 只是入队（真正下载在队列里异步做），所以同步这里调它不影响返回速度。 */
      if (isDone && window.AssetLocal) {
        /* 字节来源有两种给法：平台直接给产物外链（VGENV / MiniMax），或**只给产物号**
           （SparkCine 那一族，取字节靠代理的 /asset/<号> 换成最新签名地址）。
           以前只认前者 —— 于是「任务完成那一刻」这一族一条都排不上镜像，界面上就是
           「自动存本机开了也没用」，要等下一次列表加载由 normalize 造出 dl 才被 scan 补上
           （而用户多半早就切走了页）。列表那一路早就认四种来源（见 byteSrcOf），
           轮询这一路漏了资产号那一种。
           多产物时每个号各排一条：以前只镜像 outs[0]，一次出 3 张就只有第 1 张落本机。 */
        const up = g('outputUrl') || raw.__url || '';
        /* 每一条都要同时给出「产物号」和「取字节的地址」两样：镜像记录的键优先按**产物号**算
           （keyOf 的 `|a:` 那一档），而列表那一路（normalize → scan）递过去的一直是裸的产物号。
           这里要是把 `/asset/<号>` 整条地址当产物号递过去，算出来的键就是 `|a:/asset/<号>` ——
           同一个文件两份记录，列表加载时再下一遍（表现为「自动存本机存了双份」）。 */
        const srcs = up ? [{ id: firstOut, url: up }]
          : outIds.map(a => ({ id: a, url: assetSrc(a) }));
        for (const s of srcs) AssetLocal.offer(prov && prov.id, {
          /* provider 要跟着递：runOne 落盘时把它写进本机资产条目（「这条是本机哪一家生成的」
             是资产库列表与筛选的读数）。这一族在任务完成那一刻就先排上镜像，不给 provider 的话
             本机那一条就是空平台名，而列表那一路（scan）递的条目本来带 provider —— 两边口径得一致。 */
          provider: (prov && prov.id) || '',
          assetId: s.id, genId: g('id'), url: s.url, model: g('model'),
          /* 这一次请求出了几份产物 —— 镜像那一边要靠它判「能不能按任务号认本机那一份」：
             多图任务（outCount>1）按任务号认会把第二张也当成「已存过」而永远不再排。
             列表那一路（assetlib 的 normalize）早就带着这枚字段，轮询这一路以前没带，
             于是「刚生成完就存本机」的那几条在下次开机时认不回身份，整份重排一遍。 */
          outCount: outIds.length || 1,
          prompt: g('prompt') || (window.Api ? window.Api.promptFor(prov && prov.id, g('id')) : ''),
          duration: g('duration') ?? null, tier: g('tier'), res: g('res'), ar: g('ar'),
          count: g('count'), quality: g('quality'), format: g('format'),
          credits, priceMicros: pm, currency: g('currency') || '',
          gstatus: rawStatus, created: g('created'), completed: g('completed'),
        }, s.url);
      }
      // 上游没给 prompt 时用本机记录兜底（例如 VGENV 的列表与详情都不返回它），并标注来源
      const rawPrompt = g('prompt') || '';
      const localPrompt = rawPrompt ? '' : (window.Api ? window.Api.promptFor(prov.id, g('id')) : '');
      return {
        prompt: rawPrompt || localPrompt || '',
        promptLocal: !rawPrompt && !!localPrompt,
        raw,
        genId: g('id'),              // 任务号也按 list.map 声明取（创建响应把 id 嵌在别处时，靠 d.id 猜会拿不到）
        status: rawStatus,            // 原样状态（页面展示用）
        done: isDone,            // 通用判定：成功 / 进行中 / 失败（各平台措辞不同，看这三个就够）
        running: !isDone && !isFail,   // 认不出的状态归到「进行中」，由调用方继续等
        failed: isFail,
        progress: (raw.progress ?? 0),
        duration: g('duration') ?? null,
        assetId: firstOut || null,
        url: g('outputUrl') || raw.__url || null,     // __url = retrieve 环节换回来的真实地址
        expires: g('expires') ?? null,        // 签名地址的过期时间（registry 里声明 expires 才有）
        credits, priceMicros: pm != null ? Number(pm) : null, currency: g('currency') || null,
        error: g('error') || null,
        model: g('model'), tier: g('tier'), res: g('res'), ar: g('ar'),
        quality: g('quality'), count: g('count'), format: g('format'),
        created: g('created'), completed: g('completed'),
      };
    },
    /* 费用文案：按 list.priceStyle 决定「积分」还是「¥」（sparkcine 积分 / vgenv 金额） */
    priceText(prov, p) {
      if (!p) return '';
      const style = (prov && prov.list && prov.list.priceStyle) || 'micros';
      if (style === 'credits') return p.credits == null ? '' : (p.credits + ' 积分');
      return p.priceMicros == null ? '' : ('¥' + (p.priceMicros / 1e6).toFixed(4));
    },
    /* 一个余额数字的唯一写法：平台给了 unit（「积分」/「次」）就当量数报（千分位、单位跟在后面），
       没给 unit 就是 micros 折来的元（¥ + 两位小数）。读不出数的原样报出来，不折成 ¥0.00 骗人。 */
    balNum(v, unit) {
      const u = String(unit || '').trim();
      const n = Number(v);
      if (isNaN(n)) return String(v == null ? '' : v);
      return u ? n.toLocaleString('zh-CN') : '¥' + n.toFixed(2);
    },
    /* 一整个余额句子（数字 + 单位 + 可选冻结）。三处各写一套，
       「积分要不要千分位」「单位放前还是放后」三个页面三个答案 —— 口径只从这里出。 */
    balText(b, opts) {
      if (!b || b.available == null || b.available === '') return '';
      const u = String(b.unit || '').trim();
      let t = u ? this.balNum(b.available, u) + ' ' + u : this.balNum(b.available, '');
      if (!(opts && opts.frozen === false)) {
        const f = Number(b.frozen);
        if (b.frozen && !isNaN(f) && f > 0) t += ' · 冻结 ' + this.balNum(f, u) + (u ? ' ' + u : '');
      }
      return t;
    },
    /* 列表来源：按 relay + list 端点去重（同一上游只拉一次） */
    listSources(filter) {
      const out = [], seen = new Set();
      const kinds = (filter && filter.kinds) || null;      // 只要某几类来源（如语音工作台只要 audio）
      const ids = (filter && filter.ids) || null;
      this.providers().forEach(p => {
        if (!p.list || !p.endpoints || !p.endpoints.list) return;
        if (kinds && !kinds.includes(p.kind)) return;
        if (ids && !ids.includes(p.id)) return;
        /* 本机资产库是**多家供应商共用的一条列表**（语音 / 生图 / 自定义各家都声明它）：
           relay 各家不同，读回的却是同一份索引 —— 按 relay+端点去重会把它算成三个来源，
           于是一屏产物被读三遍、请求发三遍、条目解析三遍（每遍都 emit 一次，界面就跟着多画几次，
           这是「一闪一闪」里被重复劳动放大的那一半）。这一族只按端点去重。 */
        const k = /^local:/.test(p.endpoints.list) ? p.endpoints.list : p.relay + '|' + p.endpoints.list;
        if (seen.has(k)) return;
        seen.add(k);
        out.push({ key: p.id, prov: p, spec: p.list });
      });
      return out;
    },
  };
}
