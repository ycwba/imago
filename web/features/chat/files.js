/* 助手域：附件队列 —— 由 chat.js 按域机械拆出（纯搬移，不改逻辑与文案）。
   跨域状态住 state.js（活绑定读、setter 写），跨域函数经 deps 递入
   （后建域先给转发、调用时现取，与拆分前同一闭包里函数声明提升同义）。 */
import { K_FILES, TEXT_EXT, LOCAL_SRC, READ_MAX, REG, files, setFiles, roundFiles, setRoundFiles, el, esc, cap } from './state.js';

export function createChatFiles(deps) {
  const {
    push, note,
  } = deps;

  /* ---------- 附件 ---------- */
  /* 附件的类型：媒体三档读公共层（ui-pure.js 的 mediaKindFrom），文本是助手特有的一档。 */
  function kindOf(f) {
    const k = window.mediaKindFrom(f);
    if (k === 'image') return '图片';
    if (k === 'video') return '视频';
    if (k === 'audio') return '音频';
    if (String(f.type || '').startsWith('text/') || TEXT_EXT.test(String(f.name || ''))) return '文本';
    return '其他';
  }

  async function addFiles(list) {
    const arr = Array.from(list || []).filter(Boolean);
    if (!arr.length) return { added: 0, want: 0 };
    const fresh = [];                       // 这一次真的推进队列的那几条（末尾按上限截断后要回数）
    for (const f of arr) {
      if (window.AssetTransfer && f.size > AssetTransfer.MAX_BYTES) {
        push('step', '没收「' + (f.name || '未命名') + '」：' + window.fmtBytes(f.size) + ' 超过本机附件上限 ' + window.fmtBytes(AssetTransfer.MAX_BYTES));
        continue;
      }
      const rec = { name: f.name || '未命名', size: f.size || 0, mime: f.type || '', kind: kindOf(f), file: f, src: '', objUrl: '', la: '', txt: '', note: '' };
      try { rec.objUrl = URL.createObjectURL(f); rec.src = rec.objUrl; } catch (e) {}
      /* 附件**不落本机资产库**：模型读图用的是内存里的 File（`attachMedia` 的 `f.file` 优先），
         视频/音频按型号能力随消息附上（不支持时在附件回执里说明）；文本早就有「只存快照不进资产库」的先例。
         落盘只会多占磁盘、在资产库里多出几条「AI 助手附件」—— 刻意不落。
         代价：刷新后字节不在了 → 卡片走「字节已不在，要让人重新拖」那条降级路（照实说，不假装还在）。 */
      if (rec.kind === '图片' || rec.kind === '视频' || rec.kind === '音频') {
        /* 字节只活在内存（blob:）。会话期间 fileBytes / 识图都读得到。 */
      } else if (rec.kind === '文本') {
        try { rec.txt = cap(await f.text(), READ_MAX); }
        catch (e) { rec.note = '读不出文本：' + cap(errText(e), 90); }
      }
      files.push(rec);
      fresh.push(rec);
    }
    /* 上限**在写侧也生效**：以前只在 loadFiles 读回来时 slice(-20)，
       于是拖进 21 个附件时内存里 21 个、落盘 21 个、刷新后只剩后20 个 ——
       序号整体前移一位，于是卡片上写着「参考图 ← 附件第 0 个（猫.png）」，
       点执行却报「第0 个（卡片上原本是…）」。存与取必须用同一个上限（FILES_MAX）。
       截掉哪几个要当场说清，不能让人以为 21 个都在。 */
    const dropped = [];
    while (files.length > FILES_MAX) {
      const f = files.shift();
      if (!f) continue;
      dropped.push(f.name || '未命名');
      const held = (roundFiles || []).some(r => r.src && r.src === f.src);
      if (!held && f.src && f.src.startsWith('blob:')) { try { URL.revokeObjectURL(f.src); } catch (e) {} }
    }
    saveFiles();
    paintFiles();
    if (dropped.length) push('step', '附件最多留 ' + FILES_MAX + ' 个，挤掉了最早加的那几个：'
      + dropped.join('、') + '。要留它们就别一次拖这么多，或者先发一轮。');
    /* 这一句写在 addFiles 里，不写在三个入口（选文件 / 拖到抽屉 / 拖到窗口）各一份：
       三份文案一模一样而「带进来 N 个」的 N 以前抄的是 `list.length`（用户拖了几个），
       于是超上限被没收的那几个也一起报进数 —— 界面说「带进来 3 个」，输入框里只有 1 个，
       这正是「选好了这句话配着一个空结果」那一类。回数的只能是**最后真的留在队列里的那几条**。 */
    const added = fresh.filter(x => files.includes(x)).length;
    const want = arr.length;
    if (added === want) note('带进来 ' + added + ' 个附件');
    else if (added > 0) note('带进来 ' + added + ' 个，另有 ' + (want - added) + ' 个没收（原因在上面那行）', 'warn');
    else note('一个附件都没带进来（原因在上面那行）', 'warn');
    return { added, want };
  }
  /* 附件个数上限 —— **存与取共用这一个数**（见 addFiles 末尾那段注释：
     只在读侧截会让序号整体漂移，卡片上的附件序号与实际递进去的对不上）。 */
  const FILES_MAX = 20;
  /* 附件的「身份」落盘：File 句柄过不了 JSON；附件不落本机资产库（没有 la），
     所以只记 name/kind 让气泡序号与「带了什么」有据可查 —— 字节不记、地址不记（blob: 过不了 JSON）。
     刷新后字节不在了 → 卡片照实标「字节已不在」，让人重新拖。 */
  let filesSaveWarned = false;    // 写盘失败只报一次，别一句接一句
  function saveFiles() {
    /* 走公共的 Store.write —— 前面那句 `try { localStorage.setItem } catch {}` 绕开了它，
       于是存储满时**全程静默**：这一轮带出去的附件（连同它们的序号）刷新后全没了，
       而用户已经按「执行」把生成任务提交出去了。同一份持久化有两份可靠性是这一类错的温床。
       Store 自己有配额提示与节流，这里只把它返回的失败照实说一句（每轮最多一次，
       不然写盘失败会变成一句接一句的 toast）。 */
    try {
      const r = Store.write(K_FILES, files.map(f => ({ name: f.name,
        kind: f.kind, txt: f.kind === '文本' ? cap(f.txt || '', READ_MAX) : '', note: f.note || '',
        /* 批注是纯数据 + 一张编号图 PNG，没有 File 句柄，能跟着附件清单一起存。
           字节本体仍不落盘（blob: 过不了 JSON），刷新后照旧要重新拖。 */
        annots: f.annots ? { doc: f.annots, png: f.mask || '' } : null })),
        { label: 'AI 助手的附件清单' });
      if (r && r.ok === false && !filesSaveWarned) {
        filesSaveWarned = true;
        push('step', '附件清单没能存下来：' + (r.error || '存储写不进去')
          + '。刷新之后这些附件（和它们的序号）会丢 —— 生成卡片上的附件序号会指错东西。');
      } else if (r && r.ok !== false) filesSaveWarned = false;
    } catch (e) {
      if (!filesSaveWarned) { filesSaveWarned = true; push('step', '附件清单没能存下来：' + cap(errText(e), 120)); }
    }
  }
  function loadFiles() {
    /* 读也走 Store.read（与 saveFiles 那一次 write 同源）：裸 localStorage.getItem 在
       换端口/换源时读不到，而 Store 会按本项目的键规则处理 ——
       两边各用一套就会出现「写进去了、读回来是空的」。
       附件只落 name/kind（字节不落盘）→ 读回来的 src 为空 = 字节已不在，照实标出来。 */
    let arr = [];
    try {
      const v = (window.Store && Store.read) ? Store.read(K_FILES, []) : JSON.parse(localStorage.getItem(K_FILES) || '[]');
      arr = v || [];
    } catch (e) { arr = []; }
    if (!Array.isArray(arr)) arr = [];
    setFiles(arr.filter(x => x && typeof x === 'object' && x.name).slice(-FILES_MAX).map(x => {
      const raw = x.annots && typeof x.annots === 'object' ? x.annots : null;
      const docRaw = raw && raw.doc ? raw.doc : raw;
      const doc = docRaw ? (window.TextAI && TextAI.readAnnots ? TextAI.readAnnots(docRaw) : docRaw) : null;
      return {
        name: String(x.name), size: Number(x.size) || 0, mime: String(x.mime || ''), kind: String(x.kind || '其他'),
        src: String(x.src || ''), la: '', txt: String(x.txt || ''), note: String(x.note || ''),
        annots: doc, mask: raw && raw.png ? String(raw.png) : '', file: null,
      };
    }));
  }
  /* 字节来源：内存里的 File 优先，其次 blob:（附件只活在内存，不落本机资产库），
     最后才是本机资产地址（老会话记录里可能还有 /asset/ 的历史条目）。 */
  async function fileBytes(rec) {
    if (rec.file) return rec.file;
    const s = rec.src || '';
    if (s.startsWith('blob:') && window.Net) {
      try { return await Net.blob(s); } catch (e) { return null; }
    }
    if (!LOCAL_SRC.test(s) || !window.Net) return null;
    try { return await Net.blob(s); } catch (e) { return null; }
  }
  /* 发出去的那一刻拍一份快照，并顺手拼出能落盘的那份摘要（File 句柄与 blob: 地址过不了 JSON，
     气泡上画的就是这份摘要 —— 它也是清空输入框之后「这一条带了什么」的唯一凭据）。 */
  function shotFiles() {
    setRoundFiles(files.map(f => Object.assign({}, f)));
    return roundFiles.map(f => ({
      kind: f.kind, name: f.name, size: f.size,
      ok: !!f.file || (f.src || '').startsWith('blob:') || LOCAL_SRC.test(f.src || '') || (f.kind === '文本' && !!f.txt),
      note: f.note || '',
    }));
  }
  /* 清空输入框上的那排芯片。**只断引用，不删 .assets 里的文件** ——
     那是本机资产库，删东西要用户自己在资产库/收藏页里来。
     blob 地址只收 roundFiles 没在用的那几份：这一轮发出去的图字节就只剩它，不能误收。 */
  function clearFiles() {
    if (!files.length) return;
    const held = new Set((roundFiles || []).map(r => r.src).filter(Boolean));
    for (const f of files) {
      if (f.src && f.src.startsWith('blob:') && !held.has(f.src)) {
        try { URL.revokeObjectURL(f.src); } catch (e) {}
      }
    }
    setFiles([]);
    saveFiles();
    paintFiles();
  }
  /* 「重新问一次」时把当初那些附件放回输入框。
     判据与 addFiles 一致（name/kind/size 齐全的才收），字节已经不在的照实标出来，
     **绝不拿别的东西替用户提交** —— 一条「图不见了」比一条错的图安全得多。 */
  function restoreFiles(list) {
    const back = [];
    for (const f of (list || [])) {
      if (!f || !f.name) continue;
      const ok = !!(f.src || f.assetId || f.asset);
      back.push(Object.assign({}, f, { ok: ok, note: ok ? (f.note || '') : '字节已不在（那条没发出去）' }));
    }
    if (!back.length) return;
    setFiles(back.slice(-FILES_MAX));
    saveFiles();
    paintFiles();
  }
  /* 移出只断掉这一轮的引用，不删 .assets 里的文件（那是用户的资产库，删东西要他自己来） */
  function dropFile(i) {
    const rec = files[i];
    if (!rec) return;
    if (rec.src && rec.src.startsWith('blob:')) { try { URL.revokeObjectURL(rec.src); } catch (e) {} }
    files.splice(i, 1);
    saveFiles();
    paintFiles();
  }
  function fileBlock() {
    const list = roundFiles || [];
    if (!list.length) return '';
    return '【这次附带的文件】\n' + list.map((f, i) =>
      i + ' = ' + f.name + '｜' + f.kind + '｜' + window.fmtBytes(f.size) + '｜'
      + (f.file ? '本次拖进来的 File' : LOCAL_SRC.test(f.src || '') ? f.src : f.txt ? '本机存的文本快照' : '字节已不在，要让人重新拖')
      + (f.mask ? '｜附编号批注图（紧随其后那张图：白底红字圆点 = 编号，框 / 线 / 箭头 = 区域，黑 = 不动；文案见本条批注）' : '')
      + (window.TextAI && f.annots && TextAI.annotText ? '｜' + TextAI.annotText(f.annots) : '')).join('\n') + '\n\n';
  }
  /* 随消息附上的素材：图片 / 视频 / 音频**都按当前文字型号的能力声明**决定带不带
     （与工作台润色同一条链路 TextAI.prepareMedia；型号行上的 图 / 音 / 视 小标说了算）。
     带不了的逐条给出原因，别让用户以为拖进去就一定被模型看到了。 */
  async function attachMedia(prov, model) {
    const list = roundFiles || [];
    const items = [];
    list.forEach((f, i) => {
      const kind = f.kind === '图片' ? 'image' : f.kind === '视频' ? 'video' : f.kind === '音频' ? 'audio' : '';
      if (!kind || !(f.file || f.src)) return;
      const label = f.name || (kind === 'image' ? '附件' + i : (kind === 'video' ? '视频' : '音频') + i);
      items.push({ kind, label, src: f.file || f.src, mask: kind === 'image' ? (f.mask || '') : '' });
    });
    if (!items.length || !window.TextAI) return { media: [], note: '' };
    try {
      const r = await TextAI.prepareMedia(REG, items, { prov, model });
      return { media: r.media || [], note: r.note || '' };
    } catch (e) { return { media: [], note: '随附素材这一步没成：' + cap(errText(e), 120) }; }
  }
  /* 点开一条附件：看图 / 放视频 / 听声音；图片上还能画编号批注（随图发给文字 AI）。
     批注文档与编号图随附件清单落盘，刷新后还能接着画；字节本体仍只在内存。
     **递进去的必须是地址串**：附件条目上 `file` 是真 File（addFiles 同时给了 blob: 的 `src` / `objUrl`），
     灯箱要的是地址串，直接递 File 会被字符串化成「[object File]」，图必然读不出来。 */
  async function openFileView(f) {
    if (!f || f.kind === '文本' || !(f.file || f.src)) return;
    const kind = f.kind === '图片' ? 'image' : f.kind === '视频' ? 'video' : 'audio';
    let src = String(f.src || f.objUrl || '');
    if (!src && f.file) { try { src = URL.createObjectURL(f.file); } catch (e) { src = ''; } }
    if (!src) { Toast.err('这一条没有可显示的地址，要重新拖一次'); return; }
    if (!window.Wb) { Toast.err('灯箱没加载起来'); return; }
    Wb.lightbox.init({
      keyOf: it => (it && it.src) || '', srcOf: it => (it && it.src) || '',
      kindOf: it => (it && it.kind) || 'image', list: () => [],
      nameOf: it => (it && it.label) || 'ref', info: it => [it.label || ''],
    });
    Wb.lightbox.open({ src, label: f.name || '', kind }, [{ src, label: f.name || '', kind }]);
    if (kind !== 'image' || !window.__spaLoadScript) return;
    const ok = await window.__spaLoadScript('web/ui/lb-mask.js', () => window.LbMask)
      .then(() => !!window.LbMask).catch(() => false);
    if (ok) LbMask.enter((url, doc) => {
      f.mask = url || '';
      f.annots = doc || null;
      saveFiles();
      paintFiles();
    }, { existing: f.annots || f.mask });
  }
  function paintFiles() {
    if (!el.files) return;
    const readable = f => !!f.file || (f.src || '').startsWith('blob:') || LOCAL_SRC.test(f.src || '') || (f.kind === '文本' && !!f.txt);
    el.files.innerHTML = files.map((f, i) =>
      '<span class="ac-fi' + (f.note || !readable(f) ? ' warn' : '') + '" data-fi="' + i + '" title="' + esc((f.mime || '') + (f.note ? ' · ' + f.note : '') + (readable(f) ? '（点开查看' + (f.kind === '图片' ? ' / 画掩码' : '') + '）' : ' · 字节已不在，要重新拖')) + '">'
      + esc(f.kind) + '·' + esc(cap(f.name, 18)) + ((f.mask || f.annots) ? ' · 已批注' : '')
      + '<button type="button" data-i="' + i + '" title="从这一轮移开">×</button></span>').join('');
    el.files.querySelectorAll('button').forEach(b => { b.onclick = () => dropFile(Number(b.dataset.i)); });
    el.files.querySelectorAll('.ac-fi').forEach(c => {
      c.onclick = e => {
        if (e.target.closest('button')) return;
        const f = files[Number(c.dataset.fi)];
        if (f && f.kind !== '文本' && readable(f)) openFileView(f);
      };
    });
    el.files.hidden = !files.length;
  }


  return {
    kindOf, addFiles, FILES_MAX, filesSaveWarned, saveFiles, loadFiles, fileBytes, shotFiles, clearFiles, restoreFiles, dropFile, fileBlock, attachMedia, openFileView, paintFiles,
  };
}
