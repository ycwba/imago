/* 本机落盘的存储层：磁盘余量口径 + 本机资产库那一份「账」与读文件。
   2026-10-20 从 server/app.js 原样搬出：这里只有业务助手与落盘口径，
   请求解析与响应在 server/routes/local-assets.js、server/routes/usage.js。
   库根（localRoot）、dataDirPath、log、MIME、spawnSync、fileSafe 由 app 组合根注入 ——
   路径口径全站只有那一处（path.resolve，绝对路径要能直接用），这里不重复算。
   ---------------------------------------------------------------------------
   一句话说清这一层的立场：**盘上的文件是本体，索引只是它的一份账**。
   所以账可以丢、可以换地方、可以改名搬家，而产物不能因此看不见 ——
   每条记录带两个可移植的身份（fid 与采样内容签名，见下面 localSigOf），启动与列表前做一次磁盘对账，
   账落后的那一条按身份认回新路径，盘上有而账里没有的那一条补一条账。 */
'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const MediaId = require('../web/domain/ident.cjs');
const { createIndexStore } = require('./index-store.js');
/* 走树算法与 fid 算法的唯一实现住在 scan-worker.js：worker 线程跑常态那一趟，
   worker 起不来 / 崩了主线程用同一枚函数兜底（同一条算法，不是第二套）；
   fidOfStat 也是同一份 —— 落盘那一条与扫盘认回那一条必须量出同一个号。 */
const { walkTree: walkTreeSync, fidOfStat } = require('./scan-worker.js');

/* ---------- 图片 / 视频 / 音频的已知扩展名（本机资产的类别表，全站只有这一张） ----------
   落点目录（bodyDirNameOf）、磁盘对账补账（localAdopt）、列表重算类型（localMediaType）、
   用量清点（productKindOfName）都查它。表放在**模块层**而不是工厂闭包里：路由那一侧的两个
   写入口（server/routes/local-assets.js）也要用它当闸，直连模块导出 —— 那是一枚纯函数，
   不属于任何一个实例的状态，也不进组合根的注入清单（这份手工名单少一行就是运行期 TypeError）。 */
const LOCAL_KIND_BY_EXT = {
  png: '图片', jpg: '图片', jpeg: '图片', webp: '图片', gif: '图片', bmp: '图片', avif: '图片',
  mp4: '视频', mov: '视频', webm: '视频', mkv: '视频', m4v: '视频',
  mp3: '音频', wav: '音频', m4a: '音频', aac: '音频', ogg: '音频', oga: '音频', flac: '音频',
  pcm: '音频', pcm16: '音频', opus: '音频',
};
/* 「这一枚扩展名是不是图片 / 视频 / 音频」——本机资产库写入口的闸。
   为什么资产库只收媒体：库根是「一条产物一个本体」的作品堆，账、缩略图、播放、回源外链、
   用量清理全按这三类运转；字幕 / 文本没有类型档位，写进来只会落进 其他\，再被列表的
   「认不出兜底成音频」（localMediaType 那句，只服务老数据的读路径）画成一条假音频。
   字幕 / 文本有自己的去处：下载目录与 提示词\ 归档（server/data-hub/prompts.js）。
   与 productKindOfName 同一张表、同一个「只认扩展名、不猜类型」的立场。 */
function isMediaExt(fmt) {
  const f = String(fmt || '').toLowerCase().replace(/^\./, '');
  return !!LOCAL_KIND_BY_EXT[f];
}

/* 已知的「文档类」扩展名（不是媒体，也不该被猜成媒体）。平台把字幕 / 文本挂在产物
   地址上、客户端猜不出格式声明成 mp4 时，按地址上的真相拒收 —— 认不出扩展名
   （.bin 这类）不在此列，仍按声明走，免得误伤真实的媒体下载。 */
const DOC_EXTS = new Set([
  'srt', 'vtt', 'ass', 'ssa', 'scc', 'sbv', 'lrc', 'cue',
  'txt', 'json', 'xml', 'html', 'htm', 'md', 'pdf', 'csv',
]);
function isDocExt(fmt) {
  return DOC_EXTS.has(String(fmt || '').toLowerCase().replace(/^\./, ''));
}

/* ---------- 可移植身份：文件名带着本机号一起走 ----------
   账（.data\local-assets\）是应用私有的一份指针，用户搬作品时只会搬 `下载\成像\视频\`
   里的字节。以前 `la_xxx` 只活在账里 —— 索引一没，磁盘对账就给同一份文件**重新铸一枚号**，
   于是旧机器导出的项目文件里 `/asset/la_xxx` 全成了查无此号，只能把素材重新导入一遍。
   修法是把号写进**文件名**（`<规范名>__la_xxx.mp4`，撞名加 -2 时不丢号）：
   字节走到哪，号就跟到哪；新机器扫盘时按名认回同一枚号，不用搬索引、不用重新导入。
   ⚠ 只改名我们自己新写的文件，不重命名 / 移动 / 删除用户已有的任何文件（磁盘对账的立场不变）。
   两枚纯函数放在模块层：路由侧的识别闸与判据都要问同一个「名字里有没有号」，不各拼一份正则。 */
const PORTABLE_TAG_RE = /__la_([a-z0-9]+)(?:-\d+)?$/i;
function portableIdOfName(name) {
  const base = String(path.basename(String(name || '')));
  const stem = base.replace(/\.[A-Za-z0-9]{1,8}$/i, '');
  const m = PORTABLE_TAG_RE.exec(stem);
  if (m) return 'la_' + m[1];
  /* 老形状：没有可读名字时落的就是 `la_xxx.mp4`，文件名本身就是号。 */
  return /^la_[a-z0-9]+$/i.test(stem) ? stem : '';
}
/* 去掉可移植尾标与撞名序号，剩下来的就是规范名（按规范名认盘时与它比）。 */
function canonicalStemOfName(name) {
  const base = String(path.basename(String(name || '')));
  const stem = base.replace(/\.[A-Za-z0-9]{1,8}$/i, '');
  return stem.replace(/__la_[a-z0-9]+(?:-\d+)?$/i, '').replace(/-\d+$/, '');
}
/* 采样签名的采样宽度：头尾各这么多字节。读路径（localSigOf）与「字节还在内存里」那一路
   （sampleSigOfBuffer）必须是同一个数，否则两把尺子量出来的签名对不上，认盘永远落空。 */
const SIG_SAMPLE_BYTES = 1024 * 1024;
/* 内存版采样签名：格式与 localSigOf 逐字一致（`字节数:头尾各 1MB 的 sha1 前 16 位`）。
   用途只有一个 —— base64 直传那一路在落字节**之前**问一句「盘上是不是已经有同一份」，
   有就只补索引、不再写第二个文件。判据与磁盘对账同一把尺子，不另起一套。 */
function sampleSigOfBuffer(buf) {
  const n = buf ? buf.length : 0;
  if (!n) return '';
  const head = buf.subarray(0, Math.min(n, SIG_SAMPLE_BYTES));
  const tail = n > SIG_SAMPLE_BYTES * 2 ? buf.subarray(n - SIG_SAMPLE_BYTES) : head;
  const h = crypto.createHash('sha1');
  h.update(head);
  if (tail !== head) h.update(tail);
  return n + ':' + h.digest('hex').slice(0, 16);
}

/* 999 个同名之后退回「时间戳」：戳必须插在可移植尾标**前面**
   （`名字-<戳>__la_xxx.mp4`），否则 PORTABLE_TAG_RE 认不出尾标，
   这一份文件从此对不上原来那枚 la_ 号 —— 换机器时它就成了「没登记过的产物」。
   纯函数放在模块层：判据直接验名字形状，不用真造 1000 个文件。 */
function portableFallbackName(base, stamp) {
  const b = String(base || '素材');
  const ext = path.extname(b);
  const stem = ext ? b.slice(0, -ext.length) : b;
  const tag = /__la_[a-z0-9]+$/i.exec(stem);
  const head = tag ? stem.slice(0, tag.index) : stem;
  return head + '-' + String(stamp || Date.now().toString(36)) + (tag ? tag[0] : '') + ext;
}

/* 一条账 / 一份写入声明记的是哪一件平台产物：顶层字段优先，detail 只是老数据的回退。
   身份必须在账的最上层 —— 浏览器只靠这一层问「这条外链 / 这个产物号在本机有没有副本」，
   而 detail 是任务详情（展示用的留底），它的形状随平台变，不该承担寻址。 */
function identityOf(x) {
  const d = (x && typeof x.detail === 'object' && x.detail) || null;
  return {
    assetId: String((x && x.assetId) || (d && d.asset) || ''),
    taskId: String((x && x.taskId) || (d && d.task) || ''),
  };
}

function createLocalAssetsStore(deps) {
  const { MIME, dataDirPath, log, spawnSync, localRoot, fileSafe } = deps;
  /* 库根：每次现读（设置页改了不必重启）。 */
  const DIR = () => localRoot();
  /* 账本不在库根里：根是用户翻得到的 下载\成像，里面只放产物本体。
     账放 .data\local-assets\，于是「换根」只是换个本体堆，账一直跟着应用走。 */
  const INDEX_DIR = () => path.resolve(dataDirPath(), 'local-assets');

  /* ---------- 写媒体之前先问一句「这块盘还剩多少」 ----------
     以前是等 ENOSPC 抛出来才报错，而那一句多半落在 handler 的 catch 里只进日志：
     界面上看到的是卡片当场换图、toast 说「已保存」，刷新后资产库里没有它 ——
     「说成功了而其实没落盘」是本项目反复拦的那一类（「存盘失败必须看得见」）。
     三条口径：
     ① **只在本机问、不起子进程**：`fs.statfsSync` 拿 `bsize × bavail`（Node 19.6+）。
        老 Node 上没有这个 API 就当「问不出来」，**照原样继续写** —— 量不到空间不是拒绝服务的理由；
     ② 留一份**余量**再比（不是「装得下就写」）：写到刚好把盘填满，下一步失败的会是
        rename / `.bak.json` 备份 / 索引写入，那些失败比这一条难解释得多；
     ③ 说的是人话并且点名是哪一个目录、还差多少 —— 「磁盘错误」四个字没人知道该清哪一块。 */
  const DISK_HEADROOM = 32 * 1024 * 1024;
  const mbOf = b => (b / 1048576).toFixed(b >= 1048576 ? 1 : 2) + ' MB';
  function freeBytesOf(dir) {
    if (typeof fs.statfsSync !== 'function') return null;
    try { const s = fs.statfsSync(dir); return s.bsize * s.bavail; } catch { return null; }
  }
  /* 够 → 返回 null；不够 → 返回那句要回给调用方的话（**不抛**：各条路由的失败出口不一样，
     落盘那条回 JSON、FCPXML 包写进 missing / 错误回执，让调用方自己决定怎么说）。 */
  function whyNoSpace(dir, need, what) {
    const free = freeBytesOf(dir);
    if (free === null || free >= need + DISK_HEADROOM) return null;
    return (what ? what + ' ' : '') + '要写 ' + mbOf(need) + '，而「' + dir + '」所在的盘只剩 ' + mbOf(free)
      + '（还要留 ' + mbOf(DISK_HEADROOM) + ' 余量给改名与备份）—— 腾点空间或换一个盘再试';
  }
  /* ---------- 启动时清掉崩溃残留的临时写入文件 ----------
     两处原子写（`.data/<key>.json` 与 `.data/local-assets/index.json`）都是「写 <目标名>.tmp-<pid>-<随机串> → rename」，
     正常路径要么 rename 走、要么 catch 里 unlink 掉，**只有进程被硬杀 / 断电才会留下**。
     留下的害处不是占地方（一份 JSON 几十 KB）：`GET /data` 的清单与设置页「数据与备份」会把它们
     列成来路不明的条目，而磁盘对账也会把多出来的名字当成一份没登记的产物。
     三条口径：
     ① **只认自己写出来的那一个形状**（`.tmp-<数字>-<2~8 位小写字母数字>` 结尾），
        用户放进这两个目录的文件名再奇怪都不碰 —— 这条路由删的是我们自己的垃圾，不是用户的东西；
     ② **认年龄**（写完不满 15 分钟的一律不动）：同一台机器上可能同时跑着另一个实例，
        它正在写的那个临时文件与残留形状一模一样，只看形状就会删掉别人在途的那一次。
        不用名字里的 pid 判活（Windows 会回收 pid，撞号的残留反而永远清不掉）；
     ③ 尽力而为：读不到目录 / 删不掉只记一行，**绝不影响启动**。 */
  const TMP_STALE_RE = /\.tmp-\d+-[a-z0-9]{2,8}$/;
  const TMP_STALE_MS = 15 * 60 * 1000;
  function sweepStaleTmp(dirs) {
    let n = 0;
    (dirs || [dataDirPath(), INDEX_DIR(), DIR()]).forEach(dir => {
      let names = [];
      try { names = fs.readdirSync(dir); } catch { return; }        // 目录还没建 = 没有残留可言
      names.forEach(name => {
        const f = path.join(dir, name);
        /* 类型子目录再进一层：产物本体现在落在 库根\图片\ 这一档里，
           半成品（`.tmp-` 那份）也跟着落在同一层，只扫库根就永远清不掉它。 */
        let isDir = false;
        try { isDir = fs.statSync(f).isDirectory(); } catch { /* 摸不到就当不是目录 */ }
        if (isDir) { if (dir === DIR() && !SKIP_DIR_NAMES.has(name)) sweepStaleTmp([f]); return; }
        if (!TMP_STALE_RE.test(name)) return;
        try {
          const st = fs.statSync(f);
          if (!st.isFile()) return;
          if (Date.now() - st.mtimeMs < TMP_STALE_MS) return;
          fs.unlinkSync(f);
          n++;
        } catch (e) { log('[清理] 临时文件没删掉（原样留着）：' + f + ' ' + (e.code || e.message)); }
      });
    });
    return n;
  }
  /* ---------- 库根的布局：本体按类型分子目录，账不在库根里 ----------
     库根（localRoot()：默认 系统下载\成像，设置页「本机资产库」那一格可改）下面固定这几档：
       图片\ 视频\ 音频\ —— 产物本体，文件名就是资产库里看到的那个名字（撞名加 -2/-3，不覆盖）
       其他\ —— 扩展名与 mime 都认不出类别的那一份（不替用户编一个类型）
     提示词\ 是 .md 归档（prompts-store），不是产物，所有扫描都跳过它。
     ⚠ 这里**没有**「另存一份到别的文件夹」那一档了：本体本来就落在用户翻得到的地方，
     再拷一份只会让同一个视频在盘上出现两份（这台机器实测 359 份里 344 份字节完全相同），
     而资产库、离线预览、缩略图、删了能回源全靠那一份本体。
     「英文媒体类别 → 中文类型名」在本机代理只这一张表（2026-10-15 从两份逐字相同的表收成一份：
     落点目录那一头叫 `saveKindZh`、本机资产那一头叫 `LOCAL_KIND_ALIAS`，谁改了其中一份另一份不知道，
     表现是「磁盘上的文件夹叫图片、资产库列表里却按另一套名字筛」）。
     ⚠ 这一族的名字是**素材**的名字（音频），与浏览器侧那张「供应商类型」的表（`ui.js` 的 `provKindZh`，
       audio 那一格叫「语音」—— 一型供应方，不是一条素材）差一格，两边不许合并；
       表名也故意不叫 `KIND_ZH`：同名而不同值，迟早被人当成重复实现合并掉。
     与浏览器侧的关系：中文类型名 → `video / audio / image` 那份反查在 `ui.js` 的 `mediaKindOf`，
     Node 里没有 window，所以这张小表必须在本机各留一份（与 `fileSafe` / `dayKey` 同一类登记在案的例外）。 */
  const MEDIA_KIND_ZH = { image: '图片', video: '视频', audio: '音频' };
  const typeLabel = t => MEDIA_KIND_ZH[t] || t;
  /* 系统「下载」文件夹 / 各个根：口径只有一份，在 server/user-dirs.js——
     prompts-store 也 require 同一份，不许各拼各的「下载」路径。 */
  const userDirs = require('./user-dirs.js');
  const OTHER_DIR_NAME = '其他';
  /* 库根里**不当产物**的那几档：提示词归档（.md）、FCPXML 工程目录与回收站（搬东西时留下的空壳）。
     dirScan 是递归的，第一层不跳过就等于把整棵子树都算进来：FCPXML工程/<id>/media/ 里全是
     导出时拷进去的素材副本，会被 localAdopt 当成「用户自己放进来的产物」补进索引、被用量统计
     算成重复文件。名字读 user-dirs 那一枚，与导出端同源。 */
  const SKIP_DIR_NAMES = new Set([userDirs.PROMPTS_DIR_NAME, userDirs.FCPXML_PROJECT_DIR, '.trash']);
  /* 某一类本体的目录（绝对路径，按当前库根现算 —— 库根改了不必重启）。 */
  const bodyDirOf = zh => path.join(DIR(), String(zh || OTHER_DIR_NAME));
  /* 一条产物该落哪一档：**只认扩展名表与 mime**，认不出就 其他。
     刻意不吃 `localMediaType` 那句「兜底成音频」：兜底在索引里顶多筛错档，
     落到目录上就是替用户把一份不知道是什么的字节塞进 音频\。
     ⚠ `LOCAL_KIND_BY_EXT` 在模块层（isMediaExt 用的那张表），这里只**引用**，
       与下面 `productKindOfName` 引同一张表是同一个道理。 */
  function bodyDirNameOf(x) {
    const fmt = String((x && x.format) || '').toLowerCase().replace(/^\./, '');
    if (LOCAL_KIND_BY_EXT[fmt]) return LOCAL_KIND_BY_EXT[fmt];
    const m = String((x && x.mime) || '').toLowerCase();
    if (m.startsWith('image/')) return '图片';
    if (m.startsWith('video/')) return '视频';
    if (m.startsWith('audio/')) return '音频';
    return OTHER_DIR_NAME;
  }
  /* 「图片/视频/音频」反回 image/video/audio。类型判据只有 localMediaType 一处，
     这里只做中英互转，不另写一份扩展名名单（LOCAL_KIND_BY_EXT 已经有一份了）。 */
  const saveKindOf = zh => Object.keys(MEDIA_KIND_ZH).find(k => MEDIA_KIND_ZH[k] === zh) || '';
  /* 在 dir 里找一个不撞名的文件名：同名加 -2 / -3 序号，**不覆盖** ——
     覆盖会把用户自己整理过的文件名换掉，而且没有任何提示。
     落点只有 newBodyPlace 一处走这一份：各写一遍就会出现「这一回叫 a-2、下一回生成又叫 a-2」
     这种同目录里两套编号。 */
  function saveUniqueName(dir, base, onTooMany) {
    let file = base, n = 2;
    while (fs.existsSync(path.join(dir, file))) {
      const dot = base.lastIndexOf('.');
      file = (dot > 0 ? base.slice(0, dot) : base) + '-' + n + (dot > 0 ? base.slice(dot) : '');
      n++;
      if (n > 999) return onTooMany();
    }
    return file;
  }
  /* ---------- 一条记录怎么指回盘上那个文件：三级认回 ----------
     账里的 `file` 是**相对库根**的路径（图片\xxx.png）。用户改名、挪到别的类型目录、整堆搬到另一块盘，
     路径都会失效，而文件还是那一个文件 —— 所以认回按三级走：
       ① 相对路径还在 → 直接用（常态，一次 stat）；
       ② fid（`dev:ino`）对得上 → 同卷改名 / 移动，ino 不变，扫一次目录就认得；
       ③ 采样内容签名（字节数 + 头尾各 1MB 的 sha1，ImageMagick 的 imohash 同一族做法）对得上 →
          跨盘复制、换机、被同步盘重写一遍，这些场合 dev/ino 全变了，路径与 fid 都指望不上，只有内容还认得。
     认回来就把新的 `file` / `fid` / `sig` 一起写进账，下一次就又是①那条常态路。
     三级全落空才说「文件不在了」：不假装还在，也不顺手删条目 —— 条目里还留着回源外链与费用那笔账。 */
  const CASE_INSENSITIVE_FS = process.platform === 'win32' || process.platform === 'darwin';
  const absKey = p => { const s = String(p || ''); return CASE_INSENSITIVE_FS ? s.toLowerCase() : s; };
  /* 一条账的落点**只可能**在库根里 —— 相对路径按当前库根拼，绝对路径也必须真的落在库根之下。
     这是「只查用户选的那一个目录」的唯一闸门：库根外面（旧位置、别人的盘、桌面、整个硬盘）的
     文件一律当作「不在这里」，绝不顺着账里的路径去读盘。换机器 / 换根之后要接着用，
     就把文件（或媒体包里的 media\\）挪进当前库根 —— 见 README「换机器」。 */
  /* 账本里的相对路径可能来自另一台机器：两种分隔符都认，统一成本机分隔符再拼。
     绝对路径不做这种替换（盘符与 UNC 的反斜杠是它自己的形状）。 */
  const normRel = s => String(s || '').replace(/[\\/]+/g, path.sep);
  function absInRoot(p) {
    const raw = String(p || '');
    if (!raw) return '';
    const root = path.resolve(DIR());
    const s = path.isAbsolute(raw) ? raw : normRel(raw);
    let abs = '';
    try { abs = path.resolve(path.isAbsolute(s) ? s : path.join(root, s)); } catch { return ''; }
    const rel = path.relative(root, abs);
    /* `rel === ''` 是库根本身（不是一份文件）；`..` 与 `..\\x` 都在根外面。
       跨盘 / UNC 时 relative 给的是绝对路径本身，那同样在根外面。
       只比 '..' + 分隔符：叫 `..notes` 的子目录是根里的正经目录，不能被误杀。 */
    if (!rel || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) return '';
    return abs;
  }
  /* 账里的 file：相对库根，也认绝对路径（历史条目，以及刚从旧目录搬进来还没落定的那一条）。
     两种情况最后都过同一道 absInRoot：指到根外面的按「空」处理，读路径于是当它不存在。 */
  /* 存在的文件再过 realpath 包含校验：词法在根内、链接指向根外的不算在根内。 */
  function realInRoot(abs) {
    if (!abs) return '';
    try {
      const root = fs.realpathSync(path.resolve(DIR()));
      const real = fs.realpathSync(abs);
      const rel = path.relative(root, real);
      if (!rel || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) return '';
      return real;
    } catch { return ''; }
  }
  function entryAbsOf(ent) {
    const f = String((ent && ent.file) || '');
    if (!f) return '';
    return absInRoot(f);
  }
  /* fid 的算法在 scan-worker.js 那一份（模块头注释）：落盘与对账必须量出同一个号。 */
  function fileFidOf(abs) {
    try { return fidOfStat(fs.statSync(abs, { bigint: true })); } catch { return ''; }
  }
  const SIG_SAMPLE = SIG_SAMPLE_BYTES;
  /* 采样内容签名：`字节数:头尾各 1MB 的 sha1 前 16 位`。
     为什么不用整份 sha1：这一枚在磁盘对账时要给「同字节数的那几个」现算，
     一条 788MB 的片子读全量是几百毫秒的**同步阻塞**，
     而认「还是不是这一个文件」靠长度 + 头尾两段已经够。
     ⚠ 它是「把已经落盘的那一条找回来」的钥匙，不是「这两份内容一模一样」的证据：
       头尾相同、中间不同的两个文件会算出同一个签名。所以靠它动手的地方（认回路径、
       删一张卡带走同一产物的那几张）都以「同一件事的两种落点」为前提，不用它决定删哪一份。
     读盘走 fs.promises（libuv 线程池，异步）：调用方本来就站在 await 链路上，
     几 MB 的头尾读取不再占住事件循环；sha1 只算 2MB，主线程那几毫秒可以忽略。
     格式与内存版 sampleSigOfBuffer（base64 直传那一路）逐字一致 —— 两把尺子必须量出同一个数。 */
  async function localSigOf(file, size) {
    let fh = null;
    try {
      fh = await fsp.open(file, 'r');
      const n = Number(size);
      if (!Number.isFinite(n) || n < 0) return '';
      const head = Buffer.alloc(Math.min(n, SIG_SAMPLE));
      if (head.length) await fh.read(head, 0, head.length, 0);
      let tail = head;
      if (n > SIG_SAMPLE * 2) {
        tail = Buffer.alloc(SIG_SAMPLE);
        await fh.read(tail, 0, SIG_SAMPLE, n - SIG_SAMPLE);
      }
      const h = crypto.createHash('sha1');
      h.update(head);
      if (tail !== head) h.update(tail);
      return n + ':' + h.digest('hex').slice(0, 16);
    } catch { return ''; }
    finally { if (fh) { try { await fh.close(); } catch {} } }
  }
  /* 库根的一次磁盘对账快照：readdir + stat，**不读内容**（签名只在真要认回/补建时才算，
     而且先按字节数分桶，同字节数只有一个的候选什么都不用读）。
     跳开提示词那一档与回收站；30 秒内的同一份根直接复用（列表、认回、用量三处共用这一份）。
     走树在 **worker 线程**里跑（server/scan-worker.js）：大库几百毫秒的 stat 风暴
     不再按住主线程 —— 这一条本来是「600 行账 = 260ms 同步 stat，别的请求全排着」。
     三张索引表（byAbs / byFid / bySize）在主线程现拼：几百次 Map 赋值是毫秒级 CPU，
     换来的是行对象只有一份（byAbs.get(k) === files[i]），resolveInScan 现算签名回填
     f.sig 时两张表看到的是同一个对象。 */
  let scanCache = null;
  const SCAN_TTL = 30 * 1000;
  /* 快照「新到不用再翻一遍」的那一档：只有超过它的陈旧快照才值得为一条认不回的账补一趟强制重扫。
     为什么要有这一档 —— 强制重扫挂在「这一条没命中」之后，一次批量读里凡是落空的账都翻得起一趟整库，
     几百条本体被删掉的库就是几百趟 readdir + stat（挪进 worker 之后不挡主线程了，盘上的活还是要省）。 */
  const SCAN_FRESH_MS = 2000;
  /* 扫描在飞的那一份 { epoch, promise }：同一周期里已经在扫就直接等它（单飞）——
     一批落空的账合起来只翻一趟，不是每条各发一趟。 */
  let scanInflight = null;
  let scanEpoch = 0;
  /* 完整走过的趟数：给判据量「一批落空只翻一趟」（worker 与兜底两条路都计）。 */
  let walkCount = 0;
  /* worker 起不来 / 崩了就退回主线程的同一条算法（scan-worker.js 的 walkTree）：
     行为不变，只是那一趟回到主线程上 —— 比丢功能强。崩掉的 worker 已在 error/exit
     里置空，下一次 dirScan 自然重生。 */
  let worker = null;
  let workerMsgId = 0;
  const workerWaiting = new Map();
  function ensureWorker() {
    if (worker) return worker;
    const { Worker } = require('worker_threads');
    worker = new Worker(path.join(__dirname, 'scan-worker.js'));
    worker.on('message', m => {
      const w = workerWaiting.get(m && m.id);
      if (!w) return;
      workerWaiting.delete(m.id);
      if (m.error) w.reject(new Error(m.error)); else w.resolve(m.files);
    });
    const dropWaiting = err => {
      worker = null;
      for (const w of workerWaiting.values()) w.reject(err);
      workerWaiting.clear();
    };
    worker.on('error', e => dropWaiting(e || new Error('scan worker error')));
    worker.on('exit', code => { if (worker) dropWaiting(new Error('scan worker 退出了（code ' + code + '）')); });
    return worker;
  }
  async function walkOnce(root) {
    try {
      const w = ensureWorker();
      const id = ++workerMsgId;
      return await new Promise((resolve, reject) => {
        workerWaiting.set(id, { resolve, reject });
        try { w.postMessage({ id, root }); }
        catch (e) { workerWaiting.delete(id); reject(e); }
      });
    } catch (e) {
      return walkTreeSync(root);
    }
  }
  async function dirScan(force) {
    const root = DIR();
    if (!force && scanCache && scanCache.root === root && Date.now() - scanCache.at < SCAN_TTL) return scanCache;
    if (scanInflight && scanInflight.epoch === scanEpoch) return scanInflight.promise;
    const epoch = scanEpoch;
    const promise = (async () => {
      walkCount++;
      const files = await walkOnce(root);
      const byAbs = new Map(), byFid = new Map(), bySize = new Map();
      for (const f of files) {
        const k = absKey(f.abs);
        if (!byAbs.has(k)) byAbs.set(k, f);
        if (!byFid.has(f.fid)) byFid.set(f.fid, f);
        const a = bySize.get(f.size); if (a) a.push(f); else bySize.set(f.size, [f]);
      }
      const snap = { at: Date.now(), root, files, byAbs, byFid, bySize };
      /* 扫的期间账被改过（invalidateScan 抬了 epoch）/ 根被换掉：这一份照样交给本次调用方
         （它仍是一次合法的磁盘快照），只是不进缓存 —— 下一次 dirScan 再翻一趟新的。 */
      if (epoch === scanEpoch) scanCache = snap;
      return snap;
    })();
    scanInflight = { epoch, promise };
    return promise;
  }
  /* 作废快照：epoch 抬一格。在飞的那一趟结果因此不会进缓存（它的文件集合不含这次改动），
     但仍会交还给已经挂上去的调用方 —— 与旧同步实现「并发请求各拿各的快照」同一口径。 */
  const invalidateScan = () => { scanEpoch++; scanCache = null; };
  /* 在某一次磁盘快照里给一条账找文件：相对路径 → fid → 采样签名。**只认不写**，
     用量体检与补账都要靠它判「这一条到底还在不在」，那两处不该顺手改账。
     `altPaths` 是同内容并进来的那几份（见 localAdopt），它们同样是这一条的自己。 */
  async function resolveInScan(sc, ent) {
    if (!ent) return null;
    const direct = entryAbsOf(ent);
    let hit = direct ? sc.byAbs.get(absKey(direct)) : null;
    if (!hit) {
      for (const p of (Array.isArray(ent.altPaths) ? ent.altPaths : [])) {
        const s = String(p || '');
        if (!s) continue;
        const a = absInRoot(s); hit = a ? sc.byAbs.get(absKey(a)) : null;
        if (hit) break;
      }
    }
    if (!hit && ent.fid) hit = sc.byFid.get(String(ent.fid)) || null;
    if (!hit && ent.sig) {
      const same = sc.bySize.get(Number(ent.byte_length) || -1) || [];
      for (const f of same) {
        if (!f.sig) f.sig = await localSigOf(f.abs, f.size);
        if (f.sig && f.sig === ent.sig) { hit = f; break; }
      }
    }
    return hit || null;
  }
  /* 三级认回的唯一入口（读路径）：返回绝对路径，'' = 真找不到 —— 调用方照实说「文件不在了」。
     走到②③那两级时把新路径与 fid / sig 一起写回账：认一次落一次，下一次又是①那条常态路。
     ⚠ 早先这里认回来之后调的是 `indexStore.upsert(ent.id, ent)`，而 upsert 的签名是 `upsert(item)`：
       第一个参数被当条目用，`.id` 取在一个字符串上，putInto 当场抛「索引条目缺少 id」，又被 catch 咽掉。
       结果是「跟住改名」只在当次请求里成立，账永远没改，每读一次就重扫一遍目录。现在写的是整条。 */
  async function localFileFromEntry(ent) {
    if (!ent || !ent.file) return '';
    const direct = entryAbsOf(ent);
    /* 常态是第一句 existsSync 就返回，不花钱也不进 await；走到这里都是「账对不上盘」的那几次。 */
    if (direct && fs.existsSync(direct)) return direct;
    /* 那一份磁盘快照可能是几十秒前的：用户在文件管理器里又挪了一刀，快照里就还留着**上一个位置**。 */
    let sc = await dirScan();
    let hit = await resolveInScan(sc, ent);
    /* 快照里没有 = 可能刚被挪了一刀（账还指着老位置），也可能是真删了。前者要靠强制重扫认回来，
       后者重扫多少趟都还是不在 —— 所以查不到时只有快照已经过旧（超过 SCAN_FRESH_MS）才补这一趟：
       一批落空的账合起来翻一趟，翻完那一份新快照交给同批剩下的每一条（走 TTL）。
       改名 / 换目录那一级不吃这一档：ino 没变，旧快照里按 fid 照样查得着。 */
    if (!hit) {
      if (Date.now() - sc.at > SCAN_FRESH_MS) { sc = await dirScan(true); hit = await resolveInScan(sc, ent); }
    } else if (!fs.existsSync(hit.abs)) {
      /* 查着了但那个路径当场不在：这份快照连「还在不在」都在说假话，重扫一次。 */
      sc = await dirScan(true);
      hit = await resolveInScan(sc, ent);
    }
    if (!hit || !fs.existsSync(hit.abs)) return '';
    ent.file = path.relative(sc.root, hit.abs) || hit.rel;
    ent.fid = hit.fid;
    if (!ent.sig) ent.sig = hit.sig || await localSigOf(hit.abs, hit.size);
    try { indexStore.upsert(ent); }
    catch (e) { log('[local-assets] 认回后的路径没写进账（本次按读到的算）：' + e.message); }
    return hit.abs;
  }
  /* ---------- 盘上有、账里没有的那一份：补一条账 ----------
     手动下载后自己拖进 图片\ 的、从别的机器拷过来的一堆、被上限挤出去的那一批，都靠这一步重新看得见。
     三条规矩：
     ① **只补扩展名认得出类别的那些**（.md / .txt / 用户自己的笔记一律不动 —— 替它们编一条「产物」是假话）；
     ② 能通过 fid 或采样签名对上已有那一条的，**不新开**，把新路径挂到它名下（`altPaths`）——
        这是「同一份产物重复下载只出现一张卡」的另一半：文件都在盘上，列表里是一条，
        而两个路径都取得到东西，收藏与工作区里存过的 `/asset/<老号>` 不许断；
     ③ 只写账、**不碰盘上的字节**（不重命名、不移动、不删 —— 那是用户的东西，要搬得用户点头）。
     返回补了几条、跳了几条；调用点是启动一次与列表前一次（都带 dirScan 的 30 秒缓存）。 */
  function mintAssetId() {
    return 'la_' + Date.now().toString(36) + require('crypto').randomBytes(6).toString('hex');
  }
  async function localAdoptOnce(force) {
    const sc = await dirScan(force);
    const list = localIndexRead();
    const knownAbs = new Set(), knownFid = new Set(), knownSig = new Map();
    for (const x of list) {
      if (!x || !x.file) continue;
      const hit = await resolveInScan(sc, x);
      if (hit) knownAbs.add(absKey(hit.abs));
      knownAbs.add(absKey(entryAbsOf(x)));
      if (x.fid) knownFid.add(String(x.fid));
      if (x.sig && x.byte_length) {
        const a = knownSig.get(x.sig);
        if (a) a.push(x); else knownSig.set(x.sig, [x]);
      }
    }
    const added = [];
    let skipped = 0;
    for (const f of sc.files) {
      if (knownAbs.has(absKey(f.abs))) continue;
      const fmt = (path.extname(f.abs).slice(1) || '').toLowerCase();
      const zh = LOCAL_KIND_BY_EXT[fmt];
      if (!zh) { skipped++; continue; }                 // 认不出类别的文件不补账（.md 与笔记在这一档被挡掉）
      if (knownFid.has(f.fid)) { skipped++; continue; }
      /* 名字里带着本机号（`<规范名>__la_xxx.mp4`）：换机 / 索引丢了之后按名复原**原来那一枚号**。
         放在内容签名并账之前 —— 两枚不同的号是两件作品，先按 sig 并掉就会丢一枚号，
         旧机器项目文件里指向它的 `/asset/la_xxx` 又变成查无此号。 */
      const pid = portableIdOfName(f.abs);
      if (pid) {
        const rel = path.relative(sc.root, f.abs);
        const owner = list.find(x => x && (x.id === pid
          || (Array.isArray(x.aliasIds) && x.aliasIds.indexOf(pid) >= 0)));
        if (owner) {
          /* 已经有这一枚号的账：只把落点补齐（换机后路径变了），或把同号的第二份挂成 altPaths。
             不新开号、不新开卡。 */
          const ownerHit = await resolveInScan(sc, owner);
          if (!ownerHit) {
            owner.file = rel; owner.fid = f.fid;
            owner.sig = f.sig || await localSigOf(f.abs, f.size);
            try { indexStore.upsert(owner); } catch (e) { log('[local-assets] 可移植号认回没写进账：' + e.message); }
          } else if (absKey(ownerHit.abs) !== absKey(f.abs)) {
            const alts = Array.isArray(owner.altPaths) ? owner.altPaths : [];
            if (alts.indexOf(rel) < 0) {
              owner.altPaths = alts.concat([rel]);
              try { indexStore.upsert(owner); } catch (e) { log('[local-assets] 可移植号并账没写成：' + e.message); }
            }
          }
          knownAbs.add(absKey(f.abs));
          if (f.fid) knownFid.add(String(f.fid));
          skipped++;
          continue;
        }
        const pidSig = await localSigOf(f.abs, f.size);
        const item = {
          id: pid, file: rel, name: path.basename(rel), mime: MIME['.' + fmt] || 'application/octet-stream',
          format: fmt, byte_length: f.size, created_at: new Date(f.mtimeMs).toISOString(),
          media_type: zh, provider: 'local',
          prompt: '', model: '', voice: '', duration: null, credits: null, priceText: '', chars: null, usage: null,
          upstream: '', fid: f.fid, sig: pidSig, adopted: true, portable: true,
        };
        /* `localIndexRead()` 交回的就是账本那张表，upsert 会把它插进去 ——
           再 `list.push(item)` 等于同一枚号在同一张表里放两份。 */
        try { indexStore.upsert(item); added.push(item); }
        catch (e) { log('[local-assets] 可移植号补账没写成（文件仍在盘上）：' + e.message); continue; }
        knownAbs.add(absKey(f.abs));
        if (f.fid) knownFid.add(String(f.fid));
        if (pidSig) { const a = knownSig.get(pidSig); if (a) a.push(item); else knownSig.set(pidSig, [item]); }
        continue;
      }
      /* 只有真需要分辨「同字节数的还不止这一个」时才现算签名：
         一个目录里 size 独一份的文件，一个字节都不用读。 */
      const same = sc.bySize.get(f.size) || [];
      const sig = same.length > 1 || !f.size ? await localSigOf(f.abs, f.size) : '';
      const peers = sig ? knownSig.get(sig) : null;
      if (peers && peers.length) {
        let ent = null;
        for (const x of peers) { if (await resolveInScan(sc, x)) { ent = x; break; } }
        if (!ent) ent = peers[0];
        const rel = path.relative(sc.root, f.abs);
        ent.altPaths = (Array.isArray(ent.altPaths) ? ent.altPaths : []).concat([rel]);
        try { indexStore.upsert(ent); } catch (e) { log('[local-assets] 同内容并账没写成：' + e.message); }
        skipped++;
        continue;
      }
      const itemSig = sig || await localSigOf(f.abs, f.size);
      const item = {
        id: mintAssetId(), file: f.rel, name: path.basename(f.rel), mime: MIME['.' + fmt] || 'application/octet-stream',        format: fmt, byte_length: f.size, created_at: new Date(f.mtimeMs).toISOString(),
        media_type: zh, provider: 'local',
        prompt: '', model: '', voice: '', duration: null, credits: null, priceText: '', chars: null, usage: null,
        upstream: '', fid: f.fid, sig: itemSig, adopted: true,
      };
      try { indexStore.upsert(item); added.push(item); }
      catch (e) { log('[local-assets] 补账没写成（文件仍在盘上）：' + e.message); continue; }
      /* 刚补的那一条要立刻算「已经认过了」：同一趟里后面那份同内容的文件才会走②的并账，
         而不是又开一张新卡（一次拷进来几百份重复，列表就几百张卡）。 */
      knownAbs.add(absKey(f.abs));
      if (f.fid) knownFid.add(String(f.fid));
      if (item.sig) { const a = knownSig.get(item.sig); if (a) a.push(item); else knownSig.set(item.sig, [item]); }
    }
    if (added.length || skipped) log('[local-assets] 磁盘对账：补 ' + added.length + ' 条账，' + skipped + ' 份并到已有条目或跳过');
    return { added: added.length, skipped };
  }

  let adoptInflight = null;
  function localAdopt(force) {
    if (adoptInflight) return adoptInflight;
    adoptInflight = localAdoptOnce(force).finally(() => { adoptInflight = null; });
    return adoptInflight;
  }
  /* ---------- 「盘上已经躺着这一份」：只补账，一个字节都不写 ----------
     两条路共用这一枚 `adoptBodyByHint`：
       · 项目文件导入（`POST /local-assets/rebind`）：线索里有旧机器的 la_ 号 / 落点 / 文件名 / 字节数；
       · 资产库 / 工作台点「存回本机」或自动镜像（`from-url` 下载之前）：按规范名认盘。
     两者都是「索引丢了但字节还在」，答案不是再下一遍、再存一份，而是把身份写回账里。
     三条口径：
       ① 只写账：不下载、不复制、不重命名、不删（写不成就返回 null，让调用方照旧走下载那一趟）；
       ② 认不准就返回 null —— 把别的产物认成这一份比不认更糟；
       ③ 身份只补空字段（localFillMissing），已有非空值不覆盖；旧号挂 `aliasIds`，
          `/asset/<旧号>` 由 localAssetEntry 认回同一行，不会为一份字节多开一张卡。 */
  function hintPatchOf(h) {
    return {
      prompt: String(h.prompt || ''), model: String(h.model || ''), voice: String(h.voice || ''),
      priceText: String(h.priceText || ''), duration: h.duration ?? null, credits: h.credits ?? null,
      chars: h.chars != null ? Number(h.chars) : null, usage: h.usage || null,
      upstream: String(h.upstream || ''), assetId: String(h.assetId || ''), taskId: String(h.taskId || ''),
      detail: (h.detail && typeof h.detail === 'object') ? h.detail : null,
    };
  }
  /* 账里哪一行盖着这个绝对路径（含同内容并进来的 altPaths）。
     单条认盘直接扫表就够；批量趟（rebindBodies）传 `cover` 活地图进来，
     行的落点变了跟着改（见 adoptBodyByHint），不再每条线索都全表 find。 */
  function rowCoveringAbs(list, abs, cover) {
    const k = absKey(abs);
    if (cover) return cover.get(k) || null;
    return (Array.isArray(list) ? list : []).find(x => x && (
      (x.file && absKey(entryAbsOf(x)) === k)
      || (Array.isArray(x.altPaths) && x.altPaths.some(p =>
        absKey(absInRoot(String(p))) === k))
    )) || null;
  }
  /* cover 地图的两枚维护件：值取先登记者（与 list.find 的表序优先同向）。 */
  const coverAdd = (m, x) => {
    if (!m || !x) return;
    if (x.file) { const k = absKey(entryAbsOf(x)); if (k && !m.has(k)) m.set(k, x); }
    for (const p of (Array.isArray(x.altPaths) ? x.altPaths : [])) {
      const k = absKey(absInRoot(String(p || '')));
      if (k && !m.has(k)) m.set(k, x);
    }
  };
  const coverDrop = (m, x) => {
    if (!m || !x) return;
    if (x.file) { const k = absKey(entryAbsOf(x)); if (m.get(k) === x) m.delete(k); }
    for (const p of (Array.isArray(x.altPaths) ? x.altPaths : [])) {
      const k = absKey(absInRoot(String(p || '')));
      if (m.get(k) === x) m.delete(k);
    }
  };
  /* 按线索在磁盘快照里找那一份：号（文件名尾标）→ 落点（相对库根）→ 规范名（+ 字节数）。
     三种线索找到**同一份**才算认准；找到两份不同的东西一律当认不准。 */
  async function bodyByHint(h, sc) {
    const snap = sc || await dirScan();
    const id = String((h && h.id) || '');
    const rel = String((h && h.file) || '').replace(/[\\/]+/g, path.sep);
    const rawName = String((h && h.name) || '');
    const stem = rawName ? fileSafe(canonicalStemOfName(rawName), 80) : '';
    const bytes = Number(h && h.bytes) || 0;
    const hits = new Map();
    let idHit = null;
    const takeHit = f => {
      if (!f || !fs.existsSync(f.abs)) return null;
      const fmt = (path.extname(f.abs).slice(1) || '').toLowerCase();
      if (!LOCAL_KIND_BY_EXT[fmt]) return null;            // 只认媒体，笔记 / 字幕不是产物
      if (bytes && f.size !== bytes) return null;          // 给了体积就必须对得上
      /* `from-url` 那一路只认「我们自己存过、名字里带可移植号」的那一份：
         没有下载字节就没有内容签名，凭一个规范名把用户自己放进来的一张同名图认成这条产物，
         比多下一次更糟。项目文件导入那一趟带齐旧号 / 落点 / 体积，不受这一条限制。 */
      if (h && h.requirePortable && !portableIdOfName(f.abs)) return null;
      hits.set(absKey(f.abs), f);
      return f;
    };
    if (id) idHit = takeHit(snap.files.find(f => portableIdOfName(f.abs) === id));
    if (rel) {
      const abs = path.isAbsolute(rel) ? rel : path.join(snap.root, rel);
      takeHit(snap.files.find(f => absKey(f.abs) === absKey(abs)));
    }
    if (stem && !(h && h.requirePortable && !bytes)) {
      /* 只给名字、不给字节数时**不许**认：同一个镜头重做一次候选，规范名完全一样而内容不同，
         凭名字认就会把上一版当成这一版（界面显示旧片、新的那份永远不下）。 */
      const matches = snap.files.filter(f => {
        const b = path.basename(f.abs);
        return b === rawName || fileSafe(canonicalStemOfName(b), 80) === stem;
      });
      if (matches.length === 1) takeHit(matches[0]);
    }
    /* 内容线索：字节还在内存里那一路（base64 直传）算好了采样签名再来 —— 名字对不上也能
       按「同一份字节」认出盘上那一份。同字节数的候选才读头尾，与磁盘对账同一档开销。 */
    const sig = String((h && h.sig) || '');
    if (sig) {
      const same = snap.bySize.get(Number(h.bytes) || -1) || [];
      for (const f of same) {
        if (!f.sig) f.sig = await localSigOf(f.abs, f.size);
        if (f.sig === sig) { takeHit(f); break; }
      }
    }
    /* 号是唯一身份：同一枚号的两份是用户的副本（拷了两次 / 换过类型目录），
       随便哪一份都能交差，不该因为「找到两份」就判成认不准。 */
    if (idHit) return idHit;
    return hits.size === 1 ? [...hits.values()][0] : null;
  }
  /* 一条线索 → 一条别名行。`id` 是「旧机器项目文件里写的那个 la_ 号」：账里那一行叫别的号时
     挂成别名，回给浏览器的行仍用旧号 —— 页面当场的地址不用改一个字。 */
  async function adoptBodyByHint(h, opt) {
    const hint = h || {};
    const o = opt || {};
    /* 批量那一趟（rebindBodies）把表与磁盘快照一起递进来：整批只读一次表、只扫一次盘，
       最后由调用方一次落盘。逐条自己读表 / 自己扫盘的话，2000 条重绑就是 2000 次
       全表序列化 + 2000 次目录遍历，导入会明显卡住。 */
    const id = String(hint.id || '');
    const patch = hintPatchOf(hint);
    const list = o.list || localIndexRead();
    /* ① 账里本来就有这一枚号 / 这个来源 / 这个平台产物号，且文件还在 → 只补身份。
       三条都走反查索引（账没写盘就不重拼）：导入两千条旧号逐条全表 find 是上亿次迭代。
       批内新落的行索引里还没有（rev 没动、缓存有效）——那些线索会落到 ②，由 cover
       活地图认出「这份字节刚被批内别的线索收编了」，殊途同归。 */
    let row = id ? (localIndexEntry(id) || aliasIndex().get(id) || null) : null;
    const upKey = localUpKey(patch.upstream);
    if (!row && upKey) {
      for (const x of (upstreamIndex().get(upKey) || [])) {
        if (await localFileFromEntry(x)) { row = x; break; }
      }
    }
    if (!row && patch.assetId) {
      for (const x of (platformIndex().byAsset.get(patch.assetId) || [])) {
        if (await localFileFromEntry(x)) { row = x; break; }
      }
    }
    if (row && await localFileFromEntry(row)) {
      let changed = localFillMissing(row, patch);
      if (id && row.id !== id && !(Array.isArray(row.aliasIds) && row.aliasIds.indexOf(id) >= 0)) {
        row.aliasIds = (Array.isArray(row.aliasIds) ? row.aliasIds : []).concat([id]);
        changed = true;
      }
      /* 就地改过的行必须过一次 putInto：索引落盘按「原语动过的行」记改动点，
         批量趟整批最后只落一次盘（write），不标记的话就地补的字段 / 别名就丢了。 */
      if (changed && o.batch) indexStore.putInto(list, row);
      else if (changed) { try { indexStore.upsert(row); } catch (e) { log('[local-assets] 只补索引没写成：' + e.message); } }
      return { row: aliasRowOf(Object.assign({}, row, id && row.id !== id ? { id } : {})),
        reused: true, reason: 'index' };
    }
    /* ② 账里没有 → 按线索在盘上找那一份字节。用 30 秒那一档缓存：这一条挂在落盘入口上，
       每次写之前都整库重扫一遍太贵；写盘 / 重绑批次都会 invalidateScan，认不准就照旧下载。 */
    const sc = o.sc || await dirScan();
    const f = await bodyByHint(hint, sc);
    if (!f) return null;
    /* 身份冲突：这一份已经归给别的产物号 / 别的来源了，别把新身份盖上去。 */
    const owner = rowCoveringAbs(list, f.abs, o.cover);
    const want = identityOf(patch);
    if (owner) {
      const oi = identityOf(owner), ou = rowUpKeyOf(owner);
      if (oi.assetId && want.assetId && oi.assetId !== want.assetId) return null;
      if (oi.taskId && want.taskId && oi.taskId !== want.taskId) return null;
      if (ou && upKey && ou !== upKey) return null;
    }
    const rel = path.relative(sc.root, f.abs);
    const fmt = (path.extname(f.abs).slice(1) || '').toLowerCase();
    /* 盘上这一份的硬事实：落点 / 体积 / 指纹。身份与展示字段留给 localFillMissing ——
       空字段才补，已有的一份都不覆盖。 */
    const freshSig = f.sig || await localSigOf(f.abs, f.size);
    const fresh = {
      file: rel, name: path.basename(rel), mime: MIME['.' + fmt] || 'application/octet-stream',
      format: fmt, byte_length: f.size, fid: f.fid,
      sig: freshSig,
      adopted: true, rebound: true,
    };
    /* 同号旧行还在（文件被删过 / 挪过、账还留着）：**在它上面改**，不新建一条覆盖。
       以前这里拿新对象按同 id upsert，旧行的 upstream / detail / 费用全被抹掉 ——
       本机文件再丢一次就再也没有回源那条路了。 */
    let out = owner || ((row && row.id === (id || '')) ? row : null);
    if (out) {
      /* 落点要换：先把旧行在 cover 里的登记摘掉，改完再登回去（活地图跟着行走）。 */
      coverDrop(o.cover, out);
      Object.assign(out, fresh);
    } else {
      out = Object.assign({
        id: id || portableIdOfName(f.abs) || mintAssetId(),
        created_at: new Date(f.mtimeMs).toISOString(),
        media_type: localMediaType({ format: fmt }), provider: 'local',
      }, fresh);
    }
    localFillMissing(out, patch);
    if (id && out.id !== id && !(Array.isArray(out.aliasIds) && out.aliasIds.indexOf(id) >= 0)) {
      out.aliasIds = (Array.isArray(out.aliasIds) ? out.aliasIds : []).concat([id]);
    }
    if (o.batch) {
      coverAdd(o.cover, out);
      indexStore.putInto(list, out);   // 整批最后只 write 一次（见 rebindBodies）
    } else {
      try { indexStore.upsert(out); }
      catch (e) {
        /* 文件是真在盘上的，只是账没写成（盘满 / 索引只读）：把这一行交回去让读路径照旧能取字节，
           但打上 `writeFailed` —— 落盘入口看到它会改走「照常下载 / 落一份」那条路，不吃这个回执。 */
        log('[local-assets] 盘上认回没写进账（本次按读到的算）：' + e.message);
        return { row: aliasRowOf(Object.assign({}, out, id && out.id !== id ? { id } : {})),
          reused: true, reason: 'disk', writeFailed: true };
      }
      /* 这里**不作废**目录快照：认回只写账、不动盘上任何文件，快照里的文件集合仍然有效。
         每次补建都作废的话，打开一个刚拷进来的项目会变成「200 个 /asset 请求 × 200 次目录遍历」。 */
      log('[local-assets] 盘上已有 ' + rel + '，只补索引（' + out.id + '，不重下字节）');
    }
    return { row: aliasRowOf(Object.assign({}, out, id && out.id !== id ? { id } : {})),
      reused: true, reason: 'disk' };
  }
  /* 批量重绑（项目文件导入）：一条一条走同一枚判据，坏线索不影响其余。
     整批共用一份表与一份磁盘快照，最后**一次落盘**（journal 只追加一趟）：
     以前每条都 upsert + invalidateScan，2000 条就是 2000 次全表 stringify 与目录重扫。
     超过上限的不再静默丢掉：`total` 是请求里的条数，`omitted` 是这次没处理的尾巴，
     客户端据此说清「还有 N 条没重绑」。 */
  const REBIND_MAX = Math.max(1, Number(deps.rebindMax) || 5000);
  async function rebindBodies(hints) {
    const all = (Array.isArray(hints) ? hints : []).filter(h => h && typeof h === 'object');
    const list = all.slice(0, REBIND_MAX);
    const rows = [];
    let bound = 0;
    if (!list.length) return { rows, bound, total: all.length, omitted: 0 };
    /* 用户多半是「刚把一堆视频拷进库根」就导入项目文件：那份磁盘快照可能还是拷之前的，
       整批开头作废一次，后面每一条共用这一趟新快照。 */
    invalidateScan();
    const sc = await dirScan();
    const table = localIndexRead();
    /* 「abs → 账行」活地图：批内一次拼成（几千次 Map 赋值），每条线索的认领查询 O(1)。
       行的落点在批内变了（adoptBodyByHint 里 coverDrop / coverAdd）跟着走；
       不建图的话 5000 条线索 × 全表 find 是上亿次路径规整。 */
    const cover = new Map();
    for (const x of table) if (x) coverAdd(cover, x);
    for (const h of list) {
      let out = null;
      try { out = await adoptBodyByHint(h, { batch: true, list: table, sc, cover }); }
      catch (e) { log('[local-assets] 重绑一条失败：' + e.message); }
      rows.push(out ? out.row : null);
      if (out) bound++;
    }
    let error = '';
    if (bound) {
      try { indexStore.write(table); }
      catch (e) { error = e.message || String(e); log('[local-assets] 重绑写账失败：' + error); }
    }
    return { rows, bound, total: all.length, omitted: all.length - list.length,
      ...(error ? { error } : {}) };
  }

  /* ---------- 一次性重建：旧账与旧本体整体搬进库根的回收站 ----------
     为什么要有这一步：旧账里的身份是靠浏览器镜像逐条「学」回来的，镜像一丢（换端口、清站点数据、
     换机器）那些行就只剩路径与字节，按平台产物号 / 来源地址都查不到 —— 云端签名一过期，
     界面就说「已丢失」，而文件明明还在。修法不是继续修补旧账，而是把旧账与旧本体一起收走，
     之后由平台列表重新生成一份**每条都带产物号**的新账。
     三条口径：
     ① **搬，不删**：整批移动到 `库根\.trash\rebuild-<时刻>\`，保留原来的相对路径；
        用户后悔时整目录搬回来即可。只搬媒体扩展名认得出的文件，笔记 / 字幕 / 其它文档不动；
        提示词归档与 `.trash` 自身不扫。
     ② 账清空之后才写标记（`<数据目录>\local-assets\rebuild.json`）：标记是「这次重建已经做完」
        的唯一凭据，写早了会让没清掉的账再也等不到下一次机会。
     ③ 只在启动时跑一次；失败不拦启动（启动日志照实报搬了几份、几份没搬动）。 */
  const REBUILD_MARK = 'rebuild.json';
  function rebuildBodiesOnce() {
    const markPath = path.join(INDEX_DIR(), REBUILD_MARK);
    if (fs.existsSync(markPath)) return { skipped: true, moved: 0, failed: 0, cleared: 0, trash: '' };
    /* 账本来就是空的 = 没有要重建的东西（新机器 / 刚清过数据）：这时候把一份存在多年的库根
       搬进回收站只会让用户的作品凭空消失一趟。标记照写，这一趟到此为止。 */
    const existingRows = localIndexRead();
    if (existingRows.length && existingRows.some(x => x && (x.fid || x.sig))) {
      /* 账已是新格式（带 fid/sig）：标记丢了不等于没重建过，整库搬走是误伤。补标记即可。 */
      try {
        fs.mkdirSync(INDEX_DIR(), { recursive: true });
        fs.writeFileSync(markPath, JSON.stringify({ v: 2, at: new Date().toISOString(), trash: '', moved: 0, failed: 0, cleared: 0, inferred: true }));
      } catch (e) { log('[local-assets] 重建标记没写成：' + e.message); }
      return { skipped: true, moved: 0, failed: 0, cleared: 0, trash: '' };
    }
    if (!existingRows.length) {
      try {
        fs.mkdirSync(INDEX_DIR(), { recursive: true });
        fs.writeFileSync(markPath, JSON.stringify({ v: 2, at: new Date().toISOString(), trash: '', moved: 0, failed: 0, cleared: 0 }));
      } catch (e) { log('[local-assets] 重建标记没写成：' + e.message); }
      return { skipped: true, moved: 0, failed: 0, cleared: 0, trash: '' };
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '-').slice(0, 19);
    const trashRoot = path.join(DIR(), '.trash', 'rebuild-' + stamp);
    let moved = 0;
    const failed = [];
    const moveTree = (dir, rel) => {
      let names = [];
      try { names = fs.readdirSync(dir); } catch { return; }
      for (const name of names) {
        if (rel === '' && SKIP_DIR_NAMES.has(name)) continue;
        const abs = path.join(dir, name);
        const relPath = rel ? rel + path.sep + name : name;
        let st;
        try { st = fs.lstatSync(abs); } catch { continue; }
        if (st.isSymbolicLink()) continue;
        if (st.isDirectory()) { moveTree(abs, relPath); continue; }
        if (!st.isFile()) continue;
        const fmt = (path.extname(name).slice(1) || '').toLowerCase();
        if (!LOCAL_KIND_BY_EXT[fmt]) continue;      // 只搬产物本体；用户自己的文档原样留着
        try {
          const to = path.join(trashRoot, relPath);
          fs.mkdirSync(path.dirname(to), { recursive: true });
          fs.renameSync(abs, to);
          moved++;
        } catch (e) {
          failed.push(relPath + '（' + (e.code || e.message) + '）');
        }
      }
    };
    moveTree(DIR(), '');
    const cleared = localIndexRead().length;
    indexStore.write([]);                            // 写不成会抛 indexWrite，标记因此不写，下次开机重试
    invalidateScan();
    try {
      fs.mkdirSync(INDEX_DIR(), { recursive: true });
      fs.writeFileSync(markPath, JSON.stringify({
        v: 2, at: new Date().toISOString(), trash: trashRoot, moved, failed: failed.length, cleared,
      }));
    } catch (e) {
      log('[local-assets] 重建标记没写成（下次开机会再跑一遍，库根已空时不会重复搬）：' + e.message);
    }
    if (failed.length) log('[local-assets] 重建时这几份没搬进回收站（原样留在库根）：' + failed.join('、'));
    return { skipped: false, moved, failed: failed.length, cleared, trash: trashRoot };
  }
  /* ---------- 一条产物该落在哪、叫什么：唯一出处 ----------
     规范名 = 人类可读名（调用方给的 `name`，导演台是「场景+镜头+候选」，别的页是提示词前缀）
     洗过之后的那一段 + 恰好一个扩展名；同名不覆盖，加 -2 / -3。
     没有名字才退回资产号当文件名（仍然可读：la_xxx.mp4，只是不好看）。 */
  function bodyBaseNameOf({ name, id, format }) {
    const fmt = String(format || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const raw = String(name || '').trim();
    const stem = fileSafe(raw.replace(/\.[A-Za-z0-9]{1,6}$/, ''), 80) || fileSafe(id, 40);
    /* 尾标只在 id 是本机号时挂：补回来那一路传的是已存在的号，别给它套两层。
       名字里本来就有同一枚号（旧条目重存）也不重复挂。 */
    const tag = /^la_[a-z0-9]+$/i.test(String(id || '')) && stem !== String(id)
      && !PORTABLE_TAG_RE.test(stem) ? '__' + String(id) : '';
    return (stem || id || '素材') + tag + (fmt ? '.' + fmt : '');
  }
  /* 落点一次算全：目录（会 mkdir）、相对库根的路径、绝对路径、最终文件名。
     库里已经有的那份**字节**由磁盘对账那一级认回（dirScan → localAdopt），不在这里比：
     同名而内容不同的两份是两个作品，各自一个文件、各一张卡才对。 */
  function newBodyPlace(spec) {
    const fmt = String(spec.format || '').toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
    const zh = bodyDirNameOf({ format: fmt, mime: spec.mime });
    const dir = bodyDirOf(zh);
    fs.mkdirSync(dir, { recursive: true });
    const base = bodyBaseNameOf({ name: spec.name, id: spec.id, format: fmt });
    /* 999 个同名之后退回「时间戳」：戳必须插在可移植尾标**前面**，
       否则 PORTABLE_TAG_RE 认不出尾标（见 portableFallbackName）。 */
    const file = saveUniqueName(dir, base, () => portableFallbackName(base));
    return { dir, file: zh + path.sep + file, abs: path.join(dir, file), name: file, 类型: zh };
  }
  const LOCAL_INDEX_MAX = 20000;
  /* 账本落在 .data\local-assets\，与本体分开：本体是用户翻得到、可以自己整理的作品，
     账是应用的私有记录 —— 换库根时账跟着应用走，不必把一堆 json 塞进用户的作品文件夹。 */
  const indexStore = createIndexStore({ dir: INDEX_DIR(), log, max: LOCAL_INDEX_MAX });
  const localIndexRead = () => indexStore.read();
  const localIndexEntry = id => indexStore.entry(id);
  const localIndexUpsert = item => indexStore.upsert(item);

  /* 读路径只查账，**不在这里补建**：`/asset/<id>` 每张缩略图都要走它，
     一个不存在的 id 被轮询时（页面 3 秒一问）每次都会扫一遍库根。
     要补建的入口单独一个 localAssetRepair（见下），由真正要拿文件的操作显式调用。 */
  function localAssetEntry(id) {
    const own = localIndexEntry(id);
    if (own) return own;
    /* 项目文件导入时把旧号挂成别名（见 adoptBodyByHint）：号不是这一行的 id，
       但 `/asset/<旧号>` 必须照样取得到同一份字节。只认 la_ 号，别把平台产物号当别名翻一遍。 */
    const s = String(id || '');
    if (!/^la_/.test(s)) return null;
    return localIndexRead().find(x => x && Array.isArray(x.aliasIds) && x.aliasIds.indexOf(s) >= 0) || null;
  }
  /* ---------- 「这条地址取回来的字节是不是就在库根里」 ----------
     浏览器那一份别名表只活在当前会话、按源（端口）分家：换端口、清浏览器数据、无痕窗口都会清空。
     它是缓存 —— 账与字节都在代理这边，
     所以「云端签名失效 / 平台上被清理之后本机那份还看不看得见」必须在这里能判。
     两句判据：来源地址剥掉签名参数后的身份（localUpKey，与并卡、去重同一把尺子）、
     平台产物号（落盘时写下的 detail.asset；任务号只在整条任务只出一份时用，多图任务按它合会认错文件）。 */
  let byUp = null, byUpRev = -1;
  function upstreamIndex() {
    const rev = indexStore.version();
    if (byUp && byUpRev === rev) return byUp;
    const m = new Map();
    for (const x of localIndexRead()) {
      const k = rowUpKeyOf(x);
      if (!k) continue;
      const a = m.get(k);
      if (a) a.push(x); else m.set(k, [x]);
    }
    byUp = m; byUpRev = rev;
    return m;
  }
  async function localEntryByUpstream(url) {
    const key = localUpKey(url);
    if (!key) return null;
    for (const ent of (upstreamIndex().get(key) || [])) {
      const file = await localFileFromEntry(ent);
      if (file) return { ent, file };
    }
    return null;
  }
  let byPlat = null, byPlatRev = -1;
  function platformIndex() {
    const rev = indexStore.version();
    if (byPlat && byPlatRev === rev) return byPlat;
    const byAsset = new Map(), byTask = new Map();
    for (const x of localIndexRead()) {
      const { assetId, taskId } = identityOf(x);
      if (assetId) { const a = byAsset.get(assetId); if (a) a.push(x); else byAsset.set(assetId, [x]); }
      if (taskId) { const a = byTask.get(taskId); if (a) a.push(x); else byTask.set(taskId, [x]); }
    }
    byPlat = { byAsset, byTask }; byPlatRev = rev;
    return byPlat;
  }
  /* 别名反查（la_ 旧号 → 账行）。与 upstreamIndex 同一份缓存纪律：账没写盘就不重拼。
     项目导入两千条旧号时，逐条全表 find（每行再扫一遍 aliasIds）是上亿次迭代 —— 查表是 O(1)。 */
  let byAlias = null, byAliasRev = -1;
  function aliasIndex() {
    const rev = indexStore.version();
    if (byAlias && byAliasRev === rev) return byAlias;
    const m = new Map();
    for (const x of localIndexRead()) {
      const ids = Array.isArray(x && x.aliasIds) ? x.aliasIds : [];
      for (const s of ids) {
        const k = String(s || '');
        if (k && !m.has(k)) m.set(k, x);
      }
    }
    byAlias = m; byAliasRev = rev;
    return m;
  }
  async function localEntryByPlatformId(id) {
    const s = String(id || '');
    if (!s || /^la_/.test(s)) return null;
    const idx = platformIndex();
    const one = idx.byTask.get(s);
    const rows = idx.byAsset.get(s) || (one && one.length === 1 ? one : []);
    for (const ent of rows) {
      const file = await localFileFromEntry(ent);
      if (file) return { ent, file };
    }
    return null;
  }
  /* ---------- 浏览器那份别名字典的唯一来源 ----------
     浏览器这一侧不存索引：按源分家的一份缓存（换端口、清浏览器数据、无痕窗口都会空掉）只会让
     同一份产物被重新下载、界面显示「已丢失」而库根里文件一份没少。
     字节与身份都只住在代理这边，浏览器每次开机问一次「哪个平台产物 → 本机哪个号」，
     问到的只是指针（不下载字节），丢了再问一次即可 —— 它不再是一份需要备份、迁移、修复的持久状态。
     `rev` 是账本版本，浏览器拿它判「这份快照是不是比本地刚补的那几条旧」。 */
  function aliasRowOf(x) {
    if (!x || !x.id) return null;
    const { assetId, taskId } = identityOf(x);
    const up = rowUpKeyOf(x);
    /* 没有身份的账行也要交出去：浏览器拿这份快照当「本机有哪些文件」的全集
       （条数 / 字节 / 落点 / 格式）。少掉裸行，资产库统计会比盘上少一截，
       而裸行本身仍要能被 /local-assets/<id> 取到 —— 只是按身份查不到它。 */
    return {
      id: String(x.id), assetId, taskId, up,
      upstream: String(x.upstream || ''),
      format: String(x.format || ''), name: String(x.name || ''),
      byte_length: Number(x.byte_length) || 0,
      media_type: String(x.media_type || ''), created_at: String(x.created_at || ''),
      file: String(x.file || ''),
    };
  }
  /* 「这一条账的本体还在不在」——批量那一族（别名快照 / 批量定位）的唯一走法。
     为什么不能逐条 `localFileFromEntry`：那一条的常态是 `fs.existsSync(直接路径)`，
     一次一问就是几百次同步 stat（实测 600 行 = 260ms，线性涨），而这两族都站在开机与
     列表的关键路径上、又都跑在代理的主线程 —— 那 260ms 里别的请求一个也进不来。
     磁盘对账那一趟 readdir+stat 已经把库根每个文件摸过一遍，账里的相对路径还在不在，
     查那张表就够了；查不到才退回逐条认回（改名 / 挪目录 / 换盘那三级判据与「认一次落一次」
     都只活在那里，快照里没有的也可能是刚落盘的新本体 —— 30 秒内的那一份是旧的）。 */
  function bodyInScan(sc, x) {
    const direct = entryAbsOf(x);
    if (!direct) return '';
    const hit = sc.byAbs.get(absKey(direct));
    return hit ? hit.abs : '';
  }
  async function localAliases() {
    const sc = await dirScan();
    const rows = [];
    for (const x of localIndexRead()) {
      const row = aliasRowOf(x);
      if (!row) continue;
      /* 文件不在了就不许替它报「本机有」：否则界面会一直画着「本机+云端」，
         点开却是一条断链。认回（改名 / 挪目录 / 换盘）会在这里顺手把新落点写回账。 */
      if (!bodyInScan(sc, x) && !(await localFileFromEntry(x))) continue;
      row.file = String(x.file || '');
      rows.push(row);
    }
    return { rev: indexStore.version(), rows };
  }
  /* 批量问「这几件平台产物在本机是哪一份」。判据与 localEntryByPlatformId / localEntryByUpstream
     同一把尺：产物号 → 任务号（只在整条任务只出一份时）→ 来源地址（剥签名）。
     调用方（资产列表）先拿到结果再决定卡片上的地址，所以这里**只读、不补建、不下载**；
     文件仍在才算命中，同一个号的几份重复副本取第一条还在地的。 */
  async function localLocateBatch(queries) {
    const plat = platformIndex();
    const ups = upstreamIndex();
    const list = Array.isArray(queries) ? queries : [];
    /* 一次批量最多 2000 条问话，每条都可能顺着身份翻到几行账 —— 同一份磁盘快照查表，
       别把每一问都变成一次单独的 stat（判据与走法见上面 bodyInScan）。
       快照按第一次真要判存在时才取：一批问话全落在平台号之外时不该扫一遍盘。 */
    let snap = null;
    const diskShot = async () => (snap || (snap = await dirScan()));
    const present = async x => !!(bodyInScan(await diskShot(), x) || await localFileFromEntry(x));
    const out = [];
    for (const q of list) {
      const aid = String((q && q.assetId) || '');
      const task = String((q && q.taskId) || '');
      const url = String((q && (q.url || q.upstream)) || '');
      const allowGen = !!(q && q.allowGen);
      let ent = null;
      if (aid && !/^la_/.test(aid)) {
        for (const x of (plat.byAsset.get(aid) || [])) { if (await present(x)) { ent = x; break; } }
      }
      /* 任务号只在**这一条任务恰好只有一份产物**时才算数：多图任务按任务号认，
         四张卡会一起指向同一个本机文件（比不合更糟）。 */
      if (!ent && allowGen && task) {
        const one = plat.byTask.get(task) || [];
        if (one.length === 1 && await present(one[0])) ent = one[0];
      }
      if (!ent && url) {
        const key = localUpKey(url);
        if (key) for (const x of (ups.get(key) || [])) { if (await present(x)) { ent = x; break; } }
      }
      out.push(ent ? aliasRowOf(ent) : null);
    }
    return out;
  }
  /* 本机资产的大类型（图片 / 视频 / 音频）：先看扩展名（表在模块层的 LOCAL_KIND_BY_EXT，
     落盘文件名就是 <id>.<格式>，最可靠），再按 mime，最后按调用方给的 media_type
     （英文写法认成中文）。缺省过去写死 audio，「短剧末帧」这种没传类型的 PNG 就被记成音频，
     资产库按图片筛永远挑不到它。末尾那句「认不出兜底成音频」只服务**老数据的读路径**
     （列表 / 认回要能读旧账，不能崩）；新条目进不来这一步 —— 两个写入口在落字节之前
     先过 isMediaExt 那道闸（server/routes/local-assets.js）。 */
  function localMediaType(x) {
    if (!x) return '音频';
    const fmt = String(x.format || path.extname(x.file || '')).toLowerCase().replace(/^\./, '');
    if (LOCAL_KIND_BY_EXT[fmt]) return LOCAL_KIND_BY_EXT[fmt];
    const m = String((x && x.mime) || '').toLowerCase();
    if (m.startsWith('image/')) return '图片';
    if (m.startsWith('video/')) return '视频';
    if (m.startsWith('audio/')) return '音频';
    const given = String((x && x.media_type) || '').trim();
    return given ? (MEDIA_KIND_ZH[given.toLowerCase()] || given) : '音频';
  }
  /* 「磁盘上这一个文件名属不属于某一类产物」——**只看扩展名表，不吃 localMediaType 那句音频兜底**。
     索引里那条记录有 mime、有调用方给的 media_type，兜底成音频顶多让资产库筛错档；
     而对着一个目录里的文件名，能证明类型的只有扩展名，兜底就是**替用户编一个类型**：
     用户自己丢在产物目录里的一张便签 `notes.txt` 会被数成「音频」，跟着「按类型清点」被搬走、删掉。
     清点与动手必须共用这一份严格判据：**数得到的才是动得了的**。 */
  function productKindOfName(name) {
    const fmt = String(path.extname(String(name || ''))).toLowerCase().replace(/^\./, '');
    return saveKindOf(LOCAL_KIND_BY_EXT[fmt] || '');
  }
  /* 这一条产物「是什么时候有的」——**必须是生成时间，不是落盘时间**。
     镜像只是把平台上的产物搬到本机这一步：一次回源能把几百条老产物在同一天写进来，
     索引里的 created_at 于是全成了「今天」，按它倒序排就把资产库里唯一那张图片挤出
     选择器「全部」那一档的前 200 条（表现是「导演台开头画面切到『全部』，图片一张都不出现」）。
     落盘时留在索引里的 detail.created 才是那一件事真正发生的时间；本机自己生成的
     （逐句配音、同步产物）没有 detail，才退到 created_at。
     取不出一个能用时间就退回落盘时间，绝不返回空/0 —— 排在最底等于对界面说「没有这回事」。 */
  function localAssetWhen(x) {
    const d = (x && typeof x.detail === 'object' && x.detail) || null;
    const raw = d && (d.created || d.completed);
    let v = raw;
    if (typeof v === 'string' && /^\d+$/.test(v)) v = Number(v);           // 纯数字的时间串按数字判
    const ok = (typeof v === 'number' && v > 0)
      || (typeof v === 'string' && !isNaN(Date.parse(v)));
    return ok ? raw : ((x && x.created_at) || '');
  }
  /* 一份产物在本机资产库里的**身份**：来源外链的 host + path（+ 非易变的 query），签名参数一律不参与。
     为什么判据要放在代理这一层：浏览器那一份别名表只在当前会话、按源（端口）分家，挡重复下载
     只能挡住同一个源；换端口、清浏览器数据、开无痕都会让它整份重建 ——
     于是每一次开页面都把**同一份产物**重新下载、重新落盘一份新文件。
     实测这台机器的索引里 290 行只对应 83 份产物（最多的一份重复 15 次，落盘时刻散在七个不同的
     会话里），磁盘 0.45 GB 中真正在用的只有 0.08 GB；而资产库 / 素材选择器看到的就是
     「同一个视频重复出现 N 张卡」。
     「剥掉哪些签名参数」这条判据在 ident.cjs 里只有一份（浏览器当脚本引、Node 侧 require 同一份）——
     以前这里是本文件自己抄的正则，注释写着「两边必须一致」却没有任何东西保证它一致，
     漂一次就是上面那个数字重新涨一遍。 */
  function localUpKey(u) {
    const s = String(u || '');
    if (!/^https?:\/\//i.test(s)) return '';       // 这里只吃上游原始外链（meta.upstream），不会是 /getv 包装
    let x = null;
    try { x = new URL(s); } catch { return ''; }
    return MediaId.upKeyOf(x);
  }
  /* 行级 upKey：同一行的 upstream 不必每次请求都 new URL 一遍。缓存挂在行对象的
     symbol 位上——JSON.stringify 不带 symbol 位，索引落盘不受污染；raw 对不上
     （upstream 被补写过）就重算。 */
  const UPKEY_SYM = Symbol('upKey');
  function rowUpKeyOf(x) {
    if (!x || typeof x !== 'object') return '';
    const raw = String(x.upstream || '');
    const hit = x[UPKEY_SYM];
    if (hit && hit.raw === raw) return hit.key;
    const key = localUpKey(raw);
    try { Object.defineProperty(x, UPKEY_SYM, { value: { raw, key }, configurable: true }); } catch { /* 冻结的行就现算 */ }
    return key;
  }
  /* 索引里没有的字段才用新到的那份补上 —— 外链每次镜像的签名参数不同，但提示词 / 任务详情
     是同一件事；把已有非空值覆盖成空值等于「后到的那份把先到的信息弄丢了」。 */
  const LOCAL_FILL_FIELDS = ['prompt', 'model', 'voice', 'priceText', 'upstream', 'assetId', 'taskId'];
  function localFillMissing(old, inc) {
    let changed = false;
    for (const f of LOCAL_FILL_FIELDS) {
      if (!old[f] && inc[f]) { old[f] = inc[f]; changed = true; }
    }
    for (const f of ['duration', 'credits', 'chars']) {
      if (old[f] == null && inc[f] != null) { old[f] = inc[f]; changed = true; }
    }
    if (!old.usage && inc.usage) { old.usage = inc.usage; changed = true; }
    if (!old.detail && inc.detail) { old.detail = inc.detail; changed = true; }   // 生成时间在这里，缺了就只能回落盘时间
    return changed;
  }
  /* 账里根本没有这一个号：文件名带着可移植尾标的那一批（`<规范名>__la_xxx.mp4`）与
     「文件名就是资产号」的老形状（`la_xxx.mp4`）都认得回来 —— `portableIdOfName` 一枚纯函数管两种。
     这一步让「只把视频文件拷到新机器、不搬索引」在**磁盘对账还没跑之前**就能播：
     `/asset/la_xxx` 一问就当场补回同一枚号，不用等启动收尾，也不用重新导入素材。
     **明确补建入口**：只有真正要拿文件、而账里没有时才调（localAssetFile / `/asset/<id>`）。
     盘上确实没有的号记 60 秒负缓存 —— 轮询同一个不存在的 id 时不再每次扫一遍库根。 */
  const repairMiss = new Map();
  const REPAIR_MISS_TTL = 60 * 1000;
  async function localAssetRepair(id) {
    const clean = String(id || '').replace(/[^A-Za-z0-9_-]/g, '');
    if (!clean) return null;
    const missAt = repairMiss.get(clean);
    if (missAt && Date.now() - missAt < REPAIR_MISS_TTL) return null;
    /* 过期项顺手扫掉：负缓存只进不出的话长跑只增不减（键都是被轮询过的号）。 */
    if (repairMiss.size) {
      const now = Date.now();
      for (const [k, at] of repairMiss) { if (now - at >= REPAIR_MISS_TTL) repairMiss.delete(k); }
    }
    /* 判据只有 `adoptBodyByHint` 一份：按名里的可移植尾标找文件、同号旧行在原行上改
       （保住 upstream / detail）、文件已归给别的账时只挂别名不重开账 —— 全在那一枚里。
       这里只多两件事：负缓存（不存在的号 60 秒内不再扫库根）与「把真账行交回去」。
       以前这里另写了一遍，宽严与那边不一致（还少了冲突检查，会补出两条账指向同一份文件）。 */
    let got = null;
    try { got = await adoptBodyByHint({ id: clean }); }
    catch (e) { log('[local-assets] 按号补建失败（文件仍在，本次按读到的算）：' + e.message); }
    /* 不管补成没补成，都以账上的真行为准：别名那一路返回的是被挂靠的那一行；
       账没写成（`writeFailed`）时用刚拼出来的那一行，读路径照样交得出字节。 */
    const row = got ? (localAssetEntry(clean) || got.row || null) : null;
    if (!row) { repairMiss.set(clean, Date.now()); return null; }
    repairMiss.delete(clean);
    return row;
  }
  async function localAssetFile(id) {
    const p = await localFileFromEntry(localAssetEntry(id));
    if (p) return p;
    const repaired = await localAssetRepair(id);
    return repaired ? await localFileFromEntry(repaired) : '';
  }
  /* ---------- 本机资产库占了多少地方（GET /assets-usage 用，只读） ----------
     为什么必须有这一条：库根是这一台机器上唯一**只增不减**的那一堆 ——
     账封顶 `LOCAL_INDEX_MAX` 条，文件却永远不清（删条目时文件删不掉只报错、不裁账），
     而「同一份产物被存了几次」以前只在 `GET /local-assets` 末尾报一个 `duplicates` 数字，
     界面上没有任何地方把它摊开。于是盘涨到几十 GB 之后，人只知道「C 盘满了」，
     不知道是哪些片子、重复了几份、哪一份最占地方 —— 更没有一条安全的路把它降下来。
     三条口径，缺一条这一格就变成假控件：
     ① **只数、只说，一个字节都不写不删**。删本机产物只有资产库那一页那一条路
       （勾卡片 → 删除 → 二次确认 → `DELETE /local-assets/<id>`，删掉文件才裁账）。
       在这里放一颗「一键清理」等于让一次统计顺带删掉用户的作品 —— 而统计**永远分不出**
       「多余的重复」与「账挤出去了但还要留着的历史产物」（就是下面 `没进账` 那一段），
       所以这份读数只负责把话说清、把出路指对。
     ② 判重用的是这一层认身份的同一把尺：来源去重键 `localUpKey`（host + path，签名参数不参与）
       与采样内容签名 `localSigOf`（长度 + 头尾各 1MB）。与 `localAdopt` 并账、
       `GET /local-assets` 收敛列表是同一套判据 —— 在这一格另写一份「按文件名去重」，
       界面上就会出现「这里说没重复、列表里同一份卡三张」。
     ③ 内容级先按 size 分桶、只有**同字节数**才去算签名，并且一次扫描有**字节预算**：
       签名只读头尾两段（每条最多 2 MB），比整份读便宜两个数量级，但仍然要有界 ——
       同步读盘按住的是整个事件循环（期间轮询、`/asset` 取图、播放全部停摆）。
       超预算的那些**照实说**「还有 N 份同大小的没验」，而不是当它们不存在。
     类型那一档走 `productKindOfName`（只看扩展名表，不吃 `localMediaType` 那句音频兜底）——
     对着一堆文件名猜不出类型的就归「其它」，不替用户编一个类型。 */
  const USAGE_TOP = 6;                         // 「最占地方 / 最旧的」各列几条
  const USAGE_HASH_BUDGET = 96 * 1024 * 1024;  // 一次扫描最多验这么多字节的内容
  const USAGE_LOW_FREE = 1024 * 1024 * 1024;   // 这块盘剩不到这么多就把这一格标黄
  const usageSigCache = new Map();             // 相对路径 → { mtimeMs, size, sig }（没改过就免再读）
  const usageKindOf = name => { const k = productKindOfName(name); return k ? typeLabel(k) : '其它'; };
  /* 「这一份是什么时候有的」→ 毫秒：优先生成时间（localAssetWhen，见它的注释），
     账里那条没有 / 补建出来的那条才退到落盘 mtime。取不出时间就回 0（只用于排序，不参与上色）。 */
  function usageWhenMs(ent, mtimeMs) {
    const raw = localAssetWhen(ent);
    if (raw == null || raw === '') return mtimeMs || 0;
    let t = typeof raw === 'number' ? (raw < 1e12 ? raw * 1000 : raw) : Date.parse(String(raw));
    if (!Number.isFinite(t) || t <= 0) return mtimeMs || 0;
    return t;
  }
  /* 用量体检报告缓存：键 = 库根 + 账本版本 + 30 秒。设置页每开一次都强制全库重扫
     （dirScan(true) 绕过 30s TTL），账没动时那趟全走是白付的；账一变（写 / 删 / 重绑）
     indexStore 的 rev 就变，缓存自然失效。 */
  let usageScanMemo = null;   // { at, root, rev, report }
  const USAGE_SCAN_TTL = 30 * 1000;
  async function localUsageScan(fresh) {
    const dir = DIR();
    if (!fresh && usageScanMemo && usageScanMemo.root === dir && usageScanMemo.rev === indexStore.version()
      && Date.now() - usageScanMemo.at < USAGE_SCAN_TTL) return usageScanMemo.report;
    let 目录 = { 路径: dir, 状态: '可写' };
    try {
      const st = fs.statSync(dir);
      if (!st.isDirectory()) 目录 = { 路径: dir, 状态: '路径上有个同名的文件，不是目录 —— 资产库现在读不到任何产物' };
    } catch (e) {
      目录 = { 路径: dir, 状态: (e && e.code === 'ENOENT')
        ? '还没有这个目录（第一次存产物时代理自己会建）'
        : '读不了这个目录：' + ((e && e.code) || (e && e.message) || e) };
    }

    /* 账读不出来时 localIndexRead 已经把坏文件改名留档、返回空表 —— 那一条本函数不重复处理，
       也不写盘（这里只读）；顶到上限那一档据此照实说。 */
    const idxList = localIndexRead();
    const sc = await dirScan(true);
    /* 每一条账先在磁盘快照里找到自己的文件（路径 → fid → 签名，**不写账**），
       同一份文件只归给第一条账（索引顺序 = 新→旧），其余指向它的条目算「对不上」。 */
    const entByAbs = new Map();
    const 没了 = [];
    for (const x of idxList) {
      if (!x || !x.file) { if (x) 没了.push(x); continue; }
      const hit = await resolveInScan(sc, x);
      if (!hit) { 没了.push(x); continue; }
      const k = absKey(hit.abs);
      if (!entByAbs.has(k)) entByAbs.set(k, x);
    }
    const files = sc.files.map(f => {
      const ent = entByAbs.get(absKey(f.abs)) || null;
      return { name: f.rel, abs: f.abs, size: f.size, mtimeMs: f.mtimeMs, fid: f.fid,
        sig: f.sig || (ent && ent.sig) || '', ent };
    });
    for (const f of files) { f.when = usageWhenMs(f.ent, f.mtimeMs); f.类型 = usageKindOf(f.name); }
    const 总字节 = files.reduce((s, f) => s + f.size, 0);

    /* ---- 按类型 ---- */
    const kindMap = new Map();
    for (const f of files) {
      const g = kindMap.get(f.类型) || { 类型: f.类型, 条数: 0, 字节: 0 };
      g.条数++; g.字节 += f.size; kindMap.set(f.类型, g);
    }
    const 按类型 = [...kindMap.values()].sort((a, b) => b.字节 - a.字节);

    /* ---- 判重：先并成「同一份产物」的组，再按组算多占 ----
       两种身份并成一族（并查集），因为「同一来源的两次镜像」与「字节相同但来源不同」
       说的是同一件事的两半：只按来源认会漏掉换过中转地址重下的那批，只按内容认又说不清
       「是不是同一件作品」。合完之后每组只留最晚那一份，其余记成多占 —— 这样两个口径
       不会把同一份重复算两次。 */
    const nameIdx = new Map();
    files.forEach((f, i) => nameIdx.set(f.name, i));
    const parent = files.map((_, i) => i);
    const find = i => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
    const join = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[rb] = ra; };
    const upMap = new Map();
    for (const f of files) {
      const up = f.ent ? localUpKey(f.ent.upstream) : '';
      if (!up) continue;
      const a = upMap.get(up) || []; a.push(f); upMap.set(up, a);
    }
    let 同来源组 = 0;
    for (const a of upMap.values()) {
      if (a.length < 2) continue;
      同来源组++;
      for (let i = 1; i < a.length; i++) join(nameIdx.get(a[0].name), nameIdx.get(a[i].name));
    }
    /* 内容级：只有 size 在库里出现过 ≥2 次才可能同内容（不同内容的视频 size 几乎必然不同） */
    const sizeMap = new Map();
    for (const f of files) {
      if (f.size <= 0) continue;                       // 空文件不用读也认不出什么，跳过
      const a = sizeMap.get(f.size) || []; a.push(f); sizeMap.set(f.size, a);
    }
    let 读了字节 = 0, 验过文件 = 0, 没验的 = 0, 同内容组 = 0;
    for (const a of sizeMap.values()) {
      if (a.length < 2) continue;
      for (const f of a) {
        if (f.sig) continue;                            // 目录快照或账里已经带过，不用再读
        const hit = usageSigCache.get(f.name);
        if (hit && hit.mtimeMs === f.mtimeMs && hit.size === f.size) { f.sig = hit.sig; 验过文件++; continue; }
        const cost = Math.min(f.size, SIG_SAMPLE * 2);
        if (读了字节 + cost > USAGE_HASH_BUDGET) { f.unchecked = true; 没验的++; continue; }
        f.sig = await localSigOf(f.abs, f.size);
        if (!f.sig) { f.unchecked = true; 没验的++; continue; }
        读了字节 += cost; 验过文件++;
        usageSigCache.set(f.name, { mtimeMs: f.mtimeMs, size: f.size, sig: f.sig });
        if (usageSigCache.size > 8000) usageSigCache.clear();   // 缓存本身也要有界（这是长跑进程）
      }
      const sigMap = new Map();
      for (const f of a) {
        if (!f.sig) continue;
        const g = sigMap.get(f.sig) || []; g.push(f); sigMap.set(f.sig, g);
      }
      for (const g of sigMap.values()) {
        if (g.length < 2) continue;
        同内容组++;
        for (let i = 1; i < g.length; i++) join(nameIdx.get(g[0].name), nameIdx.get(g[i].name));
      }
    }
    const groups = new Map();
    files.forEach(f => { const r = find(nameIdx.get(f.name)); const g = groups.get(r) || []; g.push(f); groups.set(r, g); });
    let 重复组 = 0, 多出份 = 0, 多占字节 = 0;
    for (const g of groups.values()) {
      if (g.length < 2) continue;
      重复组++;
      /* 留下的那一份 = 最晚生成的那份（不是最大的）：按「哪一份新」留符合直觉，
         而「留最大的」会让人发现留在列表里的那张卡是很久以前那一次。 */
      let keep = g[0];
      for (const f of g) if (f.when > keep.when) keep = f;
      多出份 += g.length - 1;
      for (const f of g) if (f !== keep) 多占字节 += f.size;
    }

    /* ---- 账与磁盘对不上的那两批 ---- */
    const 没进账 = files.filter(f => !f.ent);
    const 没进账字节 = 没进账.reduce((s, f) => s + f.size, 0);
    const 没了字节 = 没了.reduce((s, x) => s + (Number(x.byte_length) || 0), 0);

    const 顶到上限 = idxList.length >= LOCAL_INDEX_MAX;
    const 剩 = freeBytesOf(dir);

    const pick = f => ({ 名称: f.name, 字节: f.size, 类型: f.类型, 时候: f.when,
      哪家: (f.ent && f.ent.provider) || '', 有索引: !!f.ent });
    const 最大 = [...files].sort((a, b) => b.size - a.size).slice(0, USAGE_TOP).map(pick);
    const 最旧 = [...files].sort((a, b) => (a.when - b.when) || (a.mtimeMs - b.mtimeMs)).slice(0, USAGE_TOP).map(pick);

    /* ---- 上色：只在「说不清 / 会丢东西」的那几种情况标黄标红，重复本身不是故障 ----
       页面只读 `档` 上色，不许拿中文猜（与「成片渲染」那一行同一立场）。 */
    let cls = 'ok';
    const 因由 = [];
    if (目录.状态 !== '可写' && 目录.状态.indexOf('还没有这个目录') < 0) { cls = 'err'; 因由.push('目录读不了'); }
    if (顶到上限) { if (cls === 'ok') cls = 'warn'; 因由.push('索引条数已顶到上限'); }
    if (没了.length) { if (cls === 'ok') cls = 'warn'; 因由.push('有账上没文件的条目'); }
    if (剩 !== null && 剩 < USAGE_LOW_FREE) { if (cls === 'ok') cls = 'warn'; 因由.push('这块盘剩余空间不多'); }
    const chip = files.length
      ? 多出份 ? '压了 ' + 多出份 + ' 份重复' : '没有重复'
      : '还没有产物';

    const report = {
      at: Date.now(),
      目录, 档: cls, 芯片: chip, 因由,
      总: { 字节: 总字节, 文件数: files.length, 索引条数: idxList.length, 上限: LOCAL_INDEX_MAX, 顶到上限 },
      按类型,
      重复: { 组数: 重复组, 多出份数: 多出份, 多占字节, 同来源组, 同内容组,
        验过文件, 读了字节, 预算字节: USAGE_HASH_BUDGET, 没验份数: 没验的,
        判完: 没验的 === 0 },
      对不上: { 索引外文件数: 没进账.length, 索引外字节: 没进账字节,
        没文件条数: 没了.length, 没文件字节: 没了字节 },
      盘: { 剩余: 剩 },
      最大, 最旧,
      几条: USAGE_TOP,
    };
    usageScanMemo = { at: report.at, root: dir, rev: indexStore.version(), report };
    return report;
  }
  /* 本地文件读取：支持 Range（播放器可拖动进度），带长缓存（同一 id 内容恒定） */
  /* 文件流 → 响应：读流出错（文件被删、被别的进程占用、磁盘读失败）时 pipe 只会抛一个没人接的 error，
     响应停在「200 头已发、正文永远不来」，页面只能干等到超时。这里把连接掐掉，让客户端立刻拿到网络错误。 */
  function pipeFile(src, res) {
    src.on('error', () => { try { res.destroy(); } catch {} });
    if (res.once) res.once('close', () => { try { src.destroy(); } catch {} });
    src.pipe(res);
  }
  /* 带 Range 的本地文件响应（落盘目录出口 /asset 唯一的出口）。
     headers 由调用方给（Content-Type / 缓存 / 附件名）。 */
  function sendFileWithRange(req, res, file, headers) {
    let st;
    try { st = fs.statSync(file); } catch { res.writeHead(404, { 'Cache-Control': 'no-store' }); res.end(); return; }
    const etag = '"' + st.size + '-' + Math.round(st.mtimeMs) + '"';
    headers.ETag = etag;
    if (req.headers['if-none-match'] === etag && !req.headers.range) {
      res.writeHead(304, headers); res.end(); return;
    }
    if (res.once) res.once('close', () => {});
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (m && (m[1] || m[2])) {
      let start, end;
      if (!m[1]) {
        /* bytes=-N：最后 N 字节。以前把这种情况当成「从头开始」，播放器探测文件尾部（moov 在尾部的 mp4）
           会拿到开头几百字节、判断出错。 */
        const n = parseInt(m[2], 10);
        if (!Number.isFinite(n) || n <= 0) { res.writeHead(416, { 'Content-Range': 'bytes */' + st.size }); res.end(); return; }
        start = Math.max(0, st.size - n);
        end = st.size - 1;
      } else {
        start = parseInt(m[1], 10);
        end = m[2] ? parseInt(m[2], 10) : st.size - 1;
      }
      if (isNaN(start) || start < 0) start = 0;
      if (isNaN(end) || end >= st.size) end = st.size - 1;
      if (start > end) { res.writeHead(416, { 'Content-Range': 'bytes */' + st.size }); res.end(); return; }
      headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + st.size;
      headers['Content-Length'] = String(end - start + 1);
      res.writeHead(206, headers);
      pipeFile(fs.createReadStream(file, { start, end }), res);
      return;
    }
    headers['Content-Length'] = String(st.size);
    res.writeHead(200, headers);
    pipeFile(fs.createReadStream(file), res);
  }
  /* entry 由调用方给时就不再全量读一遍账：/asset/<id> 这条链手里已经握着 entry，
     以前却在这里又 localIndexRead() 一次 —— 页面上每一张缩略图、每一个 <video> 都打它，
     账攒大之后就是每个媒体请求 2 次全量读盘解析。
     自己找时按**解析后的绝对路径**比，不比 basename：本体现在住在 库根\图片\ 那一层里，
     不同子目录同名是常事（图片\a.png 与 视频\a.png 是两条账）。 */
  function serveLocalFile(req, res, file, q, entry) {
    /* 最后一道闸：发字节只发库根里的那一份。上面每一处路径都已经过 absInRoot，
       这里再夹一次 —— 以后新加一条取字节的路，忘了夹也不会把库根外面的文件发出去。 */
    const inside = realInRoot(absInRoot(file));
    if (!inside) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('本机资产库没有这一份（只读设置里选的那个目录）');
      return;
    }
    file = inside;
    const base = path.basename(file);
    if (!entry) {
      const want = absKey(file);
      entry = localIndexRead().find(x => {
        if (!x || !x.file) return false;
        const a = entryAbsOf(x);
        return a && absKey(a) === want;
      }) || {};
    }
    const mime = /^[a-z]+\/[a-z0-9.+-]+$/i.test(String(entry.mime || '')) && !/text\/html/i.test(String(entry.mime))
      ? entry.mime : 'application/octet-stream';
    const headers = {
      'Content-Type': mime,
      'X-Content-Type-Options': 'nosniff',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, max-age=31536000, immutable',
    };
    if (q && q.get('dl')) headers['Content-Disposition'] = "attachment; filename*=UTF-8''" + encodeURIComponent(q.get('name') || entry.name || base);
    sendFileWithRange(req, res, file, headers);
  }

  /* 索引唯一的写入口：串行队列包住读-改-写（见 server/index-store.js 的 update(fn)）。
     `localIndexPut` 只是「怎么动这一条」的规则本身，交给 update 的回调同步调用，
     与同步的 upsert/remove 共用 index-store 里那一份，不在调用点再拼一遍。 */
  const localIndexUpdate = fn => indexStore.update(fn);
  const localIndexPut = (list, item) => indexStore.putInto(list, item);
  const localIndexDrop = (list, id) => indexStore.dropFrom(list, id);

  /* 一条账名下**所有的**文件：本体那一条 + 同内容并进来的那几份（localAdopt 挂的 altPaths）。
     删除要走这一份：界面上是一张卡，卡背后可能是两份字节，只删 `file` 那一份的话
     另一份下一轮对账又被补成一条新账 —— 用户看见「删了又回来」。
     每条路径都过一遍存在性检查：altPaths 是磁盘快照那一刻的记录，用户随时可能自己删掉。 */
  async function localAssetPaths(ent) {
    if (!ent) return [];
    const out = [];
    const addPath = p => { const r = realInRoot(p); if (r && !out.includes(r)) out.push(r); };
    /* 删前验身份：fid 对不上且采样签名也对不上的文件不是账里那一份，不许顺手删掉。
       账里没有 fid/sig 的老行只能按路径认（无从验），照旧。 */
    const verified = async abs => {
      if (!abs || !fs.existsSync(abs)) return false;
      if (!ent.fid && !ent.sig) return true;
      if (ent.fid && fileFidOf(abs) === String(ent.fid)) return true;
      if (ent.sig) {
        let size = -1;
        try { size = fs.statSync(abs).size; } catch { return false; }
        if (Number(ent.byte_length) && size !== Number(ent.byte_length)) return false;
        return (await localSigOf(abs, size)) === String(ent.sig);
      }
      return false;
    };
    const direct = entryAbsOf(ent);
    if (direct && await verified(direct)) addPath(direct);
    else {
      const found = await localFileFromEntry(ent);
      if (found && await verified(found)) addPath(found);
    }
    for (const p of (Array.isArray(ent.altPaths) ? ent.altPaths : [])) {
      const abs = absInRoot(String(p || ''));
      if (abs && await verified(abs)) addPath(abs);
    }
    return out;
  }

  /* 一张卡背后**全部的**账：列表把「同一个上游产物号」或「同一个内容签名」的那几条并成一张卡，
     所以删这一张卡也得按同一把尺子删干净。
     为什么必须连着删：同一份产物从另一个中转地址重下一次（换了域名的 CDN、手工拷进来又存回去的那份）
     认不出同一个来源键，落的是新 id、新文件 —— 盘上两份字节、账上两条、界面上还是一张卡。
     只删手里这一条的话，另一条下一轮又单独成为一张卡，或变成「文件已不在」的空条，
     用户看见的就是「删了又回来」。判据与列表那一处同一份（localUpKey 与 sig），不另起一套。 */
  function localAssetSiblings(all, ent) {
    if (!ent || !ent.id) return [];
    const up = rowUpKeyOf(ent);
    const sig = String(ent.sig || '');
    return (Array.isArray(all) ? all : []).filter(x => {
      if (!x || !x.id || x.id === ent.id) return false;
      if (up && rowUpKeyOf(x) === up) return true;
      return !!sig && Number(ent.byte_length) > 0 && Number(x.byte_length) === Number(ent.byte_length)
        && String(x.sig || '') === sig;
    });
  }

  /* 交出去的是「组合根要用的那些」，一份不多：落点、认回、账、用量与读文件。
     只在层内用的那一些（类型表 MEDIA_KIND_ZH、目录对账快照 dirScan、账本句柄 indexStore、
     单条读账 localIndexEntry、一条账对应的绝对路径 entryAbsOf、文件名去重 saveUniqueName、
     用量那一档的 productKindOfName）
     不挂在这里 —— 挂出去就有人在外面再拼一份落点、再扫一遍盘。 */
  return {
    bodyDirOf, bodyDirNameOf,
    newBodyPlace, mintAssetId, localAdopt, invalidateScan, localSigOf, fileFidOf,
    whyNoSpace, sweepStaleTmp, rebuildBodiesOnce,
    /* 盘对账走过的趟数（worker 与兜底两路都计）：判据拿它量「一批落空的本体只翻一趟」。 */
    scanWalkCount: () => walkCount,
    localIndexRead, localIndexUpsert, localIndexUpdate, localIndexPut, localIndexDrop,
    localAssetEntry, localAssetRepair, localAssetPaths, localMediaType, localAssetWhen,
    localEntryByUpstream, localEntryByPlatformId, localAliases, localLocateBatch,
    localUpKey, rowUpKeyOf, localFillMissing, localFileFromEntry, localAssetFile, localAssetSiblings,
    localUsageScan, serveLocalFile,
    /* 盘上已有字节 → 只补索引：两个写入口与项目文件导入的重绑端点共用这一枚。 */
    adoptBodyByHint, rebindBodies,
  };
}

module.exports = { createLocalAssetsStore, isMediaExt, isDocExt, identityOf,
  portableIdOfName, canonicalStemOfName, sampleSigOfBuffer, portableFallbackName };
