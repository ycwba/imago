/* 工作台公共任务层 · 本地历史与大文件存储：规格/瘦身/IndexedDB 出口，门面装配。 */
/* 条数上限：2026-10 用户要求「各种功能都不要加限制」，从 200 提到 2000。
   它仍然不是「随便定的一个数」：localStorage 总共只有 5MB，而列表是**整批重新序列化**
   写回去的，一条不受限地堆下去，迟早撞配额 —— 那时的表现是所有历史一起写不进去。
   所以这里留一个很宽的上限，同时保留下面的降级路径（写不下就砍半、再只留最近 20 条，
   并且**返回真正存下来的那一段**，不让调用方以为全存上了）。
   上限只对「本机历史」这一类**冗余记录**有意义：真正的产物在平台上、在 .assets 里，
   这里丢的是索引不是东西。
   注意：视频/图像两类任务卡片全部来自平台接口，本地不留任务记录（只有首屏缓存），
   只有**同步合成的语音**例外 —— 上游没有任务号，本机记录就是它唯一的凭据。
   image 这一条是三个工作台合并成 studio.html 之前留下的键（sparkcine_gallery）：
   新页面不再写它，但用户的 localStorage 里还有，所以规格留着 —— 设置页「清缓存」那一节
   按这张表渲染，直接删掉这一条会让这份用户数据既没人写、也没人能清。 */
const HISTORY = {
  image: { key: 'sparkcine_gallery', cap: 2000, label: '生图历史（已不再写入）',
    strip: it => { const o = { ...it }; delete o._blob; return o; } },
  audio: { key: 'audio_tasks', cap: 2000, label: '语音任务',
    // 参考音频的 base64 有十几 MB，绝不能进 localStorage（以前就是它把整批历史写崩的）
    strip: t => { const o = { ...t }; delete o.voiceRef; return o; } },
};

/* ---------- 历史落盘的通用瘦身 ----------
   单条记录里出现「内联二进制」（dataURL / 超长 base64）时绝不能进 localStorage：
   一条参考音频就有十几 MB，写一次就把整批历史顶掉。
   以前靠每个台在 strip 里手工 delete 字段，新加一个字段漏了就再炸一次
   （历史上真发生过：语音台参考音频把整批历史写崩）。这里按**体积特征**兜底，
   与字段名无关 —— 以后新加的字段不会再踩同一个坑。 */
const SLIM_TEXT = 20000;      // 短于此的字符串直接当正常文本留下；再长还要看下一条那个「像不像内联二进制」的判据，所以一篇几万字、带空格与换行的提示词照样原样留着
function looksInlineBinary(v) {
  if (typeof v !== 'string') return false;
  if (v.startsWith('data:') && v.length > 512) return true;             // dataURL：一律不落盘
  if (v.length < SLIM_TEXT) return false;
  // 超长、不含空白、且全是 base64 字符 → 视为内联二进制（正常文本几乎不会长这样）
  return /^[A-Za-z0-9+/=]+$/.test(v.slice(0, 4096));
}
function slimForStorage(v, depth) {
  if (depth > 6) return undefined;
  if (Array.isArray(v)) return v.map(x => slimForStorage(x, depth + 1)).filter(x => x !== undefined);
  if (v && typeof v === 'object') {
    const out = {};
    Object.keys(v).forEach(k => {
      const val = v[k];
      if (k === '_blob' || looksInlineBinary(val)) return;
      const w = slimForStorage(val, depth + 1);
      if (w !== undefined) out[k] = w;
    });
    return out;
  }
  return v === undefined ? undefined : v;
}

/* ---------- 大文件存储（IndexedDB）：参考音频、参考视频这类大对象 ----------
   开库与事务用 ui.js 的 Kv（全项目唯一一份），库/表名也只在那边的登记表里写一次（blobs = wb_blobs/blobs）。
   取用时才查登记表：ui.js 理论上可能晚于本模块加载，别在模块顶层就 window.Kv.* */
const blobsKv = () => window.Kv.at('blobs');
const tx = (mode, fn) => blobsKv().tx(mode, fn);

export function createWbHistory() {
  return {
    History: {
      spec(kind) { return HISTORY[kind] || { key: kind, cap: 2000, label: kind }; },
      read(kind) {
        const s = this.spec(kind);
        const v = window.Store.read(s.key, []);
        return Array.isArray(v) ? v : [];
      },
      write(kind, list) {
        const s = this.spec(kind);
        const arr = (Array.isArray(list) ? list : []).map(it => (s.strip ? s.strip(it) : it));
        const clean = arr.map(it => slimForStorage(it, 0));      // 通用瘦身：内联二进制不落盘
        let r = window.Store.write(s.key, clean, { cap: s.cap, label: s.label });
        /* 还是写不下（配额满）时降级，而不是整批失败：
           先砍一半、再只留最近 20 条 —— 「少存几条」比「一条都没存下」有用，
           Store.write 失败时已经弹过一次提示，这里只需尽力保住历史。 */
        if (!r.ok) {
          let n = 0;
          for (const cand of [Math.floor(clean.length / 2), 20]) {
            /* n 必须至少 1 且真比现有少：Math.floor(1/2)=0 时写 slice(0,0) 等于**清空历史**，
               而调用方看到的还是完整列表，以为都存下了。 */
            if (cand < 1 || cand >= clean.length) continue;
            r = window.Store.write(s.key, clean.slice(0, cand), { cap: s.cap, label: s.label });
            if (r.ok) { n = cand; break; }
          }
          /* 降级写入成功时返回真正存下来的那一段，别把没写进去的也报成已保存 */
          if (n) return clean.slice(0, n);
        }
        return r.ok ? clean.slice(0, s.cap) : null;      // 写失败返回 null：调用方据此知道「历史没保存」
      },
      /* 设置页的「清空缓存」要用：列出有哪些本地任务记录、按类清掉。
         只清 HISTORY 里声明过的（生图历史 / 语音任务），不要凭 key 乱删别的存储。 */
      kinds() { return Object.keys(HISTORY).map(k => ({ kind: k, key: HISTORY[k].key, label: HISTORY[k].label })); },
      clear(kind) {
        const s = HISTORY[kind];
        if (!s) return false;
        /* Store.write 返回的是 { ok, ... }，不是布尔值：按 ok 判断，别把失败当成功报给用户 */
        const r = window.Store.write(s.key, [], { label: s.label });
        return !!(r && r.ok);
      },
    },

    Blobs: {
      put(key, blob) { return tx('readwrite', st => st.put(blob, key)); },
      get(key) { return tx('readonly', st => st.get(key)).catch(() => null); },
      del(key) { return tx('readwrite', st => st.delete(key)).catch(() => {}); },
      /* 存一个 Blob 并生成引用键（任务里只存这个键，不存内容本身） */
      async save(blob) {
        const key = 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        await this.put(key, blob);
        return key;
      },
    },
  };
}
