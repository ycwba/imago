/* 本机资产的身份与落点：类别表、可移植尾标、采样签名（纯函数，模块层），
   以及库根布局、路径认回口径与 fid / 签名量法（工厂，库根读法由装配层注入）。
   装配与对外接口在 server/local-assets-store.js。 */
'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
/* fid 算法的唯一实现住在 scan-worker.js：落盘那一条与扫盘认回那一条必须量出同一个号。 */
const { fidOfStat } = require('../scan-worker.js');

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

function createLocalIdentity(deps) {
  const { DIR } = deps;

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
  const userDirs = require('../user-dirs.js');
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

  return {
    MEDIA_KIND_ZH, typeLabel, OTHER_DIR_NAME, SKIP_DIR_NAMES,
    bodyDirOf, bodyDirNameOf, saveKindOf, saveUniqueName,
    absKey, normRel, absInRoot, realInRoot, entryAbsOf, fileFidOf, localSigOf,
  };
}

module.exports = { createLocalIdentity, LOCAL_KIND_BY_EXT, PORTABLE_TAG_RE, SIG_SAMPLE_BYTES,
  isMediaExt, isDocExt, identityOf, portableIdOfName, canonicalStemOfName,
  sampleSigOfBuffer, portableFallbackName };
