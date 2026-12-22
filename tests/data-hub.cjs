#!/usr/bin/env node
/* data-hub 判据：落盘只有两份文件（state.json / backup.json），且
     · 老的一堆 <key>.json / .bak.json 一次性转成 state.json，回读校验通过才删；已删功能的存量键静默清理
     · state.json 校验和不通过就拒绝写入，健康状态要把「哪一份坏了」说出来
     · /data/<key> 是逻辑视图：普通字符串原样保存，内部键不进清单
     · 快照轮转 5 份、同内容去重、校验和坏了拒绝恢复、恢复前强制留一份
     · 整包导出/导入带校验和：对不上零写入
   全部在 os.tmpdir 的探针目录里跑，不碰真实 .data / .skills / 库根。 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createDataHub, MAX_SNAPSHOTS } = require('../server/data-hub.js');

let bad = 0, n = 0;
const ok = (cond, msg) => { n++; if (!cond) { bad++; console.log('  ✗ ' + msg); } };
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aii-data-hub-'));
/* 环境变量会改落点与归档目录：探针里一律按默认走，跑完还原。 */
const savedEnv = { DATA_DIR: process.env.DATA_DIR, SKILLS_DIR: process.env.SKILLS_DIR, PROMPTS_DIR: process.env.PROMPTS_DIR };
delete process.env.DATA_DIR;
delete process.env.SKILLS_DIR;
delete process.env.PROMPTS_DIR;

const mkDir = tag => {
  const d = path.join(tmpRoot, tag);
  fs.mkdirSync(path.join(d, '.data'), { recursive: true });
  return d;
};
function hubOf(dir) {
  const applied = { text: null };
  const logs = [];
  const hub = createDataHub({
    root: dir,
    log: s => logs.push(String(s)),
    readBody: async req => Buffer.from(req && req.probeBody != null ? req.probeBody : ''),
    safeDecode: s => { try { return decodeURIComponent(String(s)); } catch { return String(s); } },
    anyRequest: () => { throw new Error('探针里不该发网络请求'); },
    guardOutboundUrl: async u => u,
    localRoot: () => path.join(dir, '库根'),
    fileSafe: s => String(s || '').replace(/[^\w.\-]/g, '_'),
    dirStamp: () => 'probe', timeText: () => '00:00',
    localAssetEntry: () => null,
    applyAssetsIndex: t => { applied.text = t; },
  });
  return { hub, applied, logs, dataDir: path.join(dir, '.data') };
}
function mkRes() {
  const r = {
    statusCode: 0, headers: {}, body: '', headersSent: false, writableEnded: false, destroyed: false,
    writeHead(c, h) { r.statusCode = c; Object.assign(r.headers, h || {}); r.headersSent = true; return r; },
    setHeader(k, v) { r.headers[k] = v; return r; }, getHeader(k) { return r.headers[k]; },
    write(c) { if (c) r.body += String(c); return true; },
    end(c) { if (c != null) r.body += String(c); r.writableEnded = true; return r; },
    destroy() { r.destroyed = true; },
  };
  return r;
}
async function call(handler, req) {
  const res = mkRes();
  handler(req, res, new URL(req.url, 'http://127.0.0.1'));
  /* POST 那几条走 readBody().then(...)，让微任务排空再读回包。 */
  for (let i = 0; i < 6 && !res.writableEnded; i++) await new Promise(r => setImmediate(r));
  let json = null;
  try { json = JSON.parse(res.body); } catch {}
  return { status: res.statusCode, body: res.body, json, headers: res.headers };
}
const write = (p, body) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body); };

(async () => {
  /* ---------- ① 一次性迁移：回读校验通过才删旧文件 ---------- */
  {
    const dir = mkDir('migrate');
    const dd = path.join(dir, '.data');
    const legacy = {
      'sk_key_p1.json': 'just-a-plain-string',
      'dir_theme.json': 'dark',
      'sk_key_p1.bak.json': 'older',
      'asr.json': '{"route":"local"}',
      'asr-jobs.json': '[]',
      'search.json': '{"enabled":false}',
      'skills.json': '{"enabled":{}}',
      '.cloud-state.json': '{"lastAt":123}',
      '.cloud-baseline.json': '{"keys":{}}',
      'sk_cloud_url.json': 'https://dav.example.com/',
      '.cap-cache.json': '{"keep":true}',
    };
    for (const [f, body] of Object.entries(legacy)) write(path.join(dd, f), body);
    write(path.join(dd, 'local-assets', 'index.json'), '[]');

    const { hub } = hubOf(dir);
    const statePath = path.join(dd, 'state.json');
    ok(fs.existsSync(statePath), '迁移没写出 state.json');
    const st = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    ok(st.version === 2 && typeof st.checksum === 'string' && st.checksum.length === 64,
      'state.json 不是带 sha256 的 v2 格式');
    ok(hub.readKey('sk_key_p1') === 'just-a-plain-string', '普通字符串没原样搬进状态仓');
    ok(hub.readKey('dir_theme') === 'dark', '业务键搬丢了');
    ok(hub.readKey('asr') === '{"route":"local"}' && hub.readKey('search') === '{"enabled":false}',
      'ASR / 搜索设置没搬进来');
    ok(hub.readKey('__cloud_state') === null && hub.readKey('__cloud_baseline') === null
      && hub.readKey('sk_cloud_url') === null && !hub.stateStore.degraded,
      '已删功能的存量文件被收进状态仓或判了降级');
    const m = hub.stateStore.migrationLegacy;
    ok(m && m.migrated === 6, '迁移回执的键数不对（' + (m && m.migrated) + '）');
    ok(m && m.keys === 1 && m.baks['sk_key_p1.bak.json'] === 'older', '旧 .bak.json 没进迁移快照');

    const left = fs.readdirSync(dd);
    ok(!left.includes('sk_key_p1.json') && !left.includes('sk_key_p1.bak.json'), '旧业务文件没删干净');
    ok(!left.includes('.cloud-state.json') && !left.includes('.cloud-baseline.json') && !left.includes('sk_cloud_url.json'), '已删功能的存量文件没删干净');
    ok(!left.some(f => f.endsWith('.bak.json')), '盘上还留着 <key>.bak.json');
    ok(left.includes('.cap-cache.json'), '代理自己的运行态被迁移误删');
    ok(fs.existsSync(path.join(dd, 'local-assets', 'index.json')), '资产索引被迁移误删');
    ok(!left.some(f => f.startsWith('.migration-')), '迁移暂存目录没清掉');
    ok(hub.dataList().every(x => !x.key.startsWith('__')), '内部键混进了 /data 清单');
    ok(hub.dataList().some(x => x.key === 'sk_key_p1'), '逻辑视图里看不到搬进来的键');
    /* 开机收尾那一次要留「迁移快照」，把旧 .bak.json 的正文一起收进去；
       否则一次性删掉旧文件之后，那 35 份历史备份就真的没了。 */
    hub.bootBackup();
    const snap = hub.backupStore.list().find(s => s.reason === 'migration');
    ok(!!snap, '首次开机没留迁移快照');
    const bj = JSON.parse(fs.readFileSync(path.join(dd, 'backup.json'), 'utf8'));
    const mig = bj.snapshots.find(s => s.reason === 'migration');
    ok(mig && mig.body.legacyBaks && mig.body.legacyBaks['sk_key_p1.bak.json'] === 'older',
      '迁移快照里没有旧 .bak.json 的正文');
    ok(hub.backupStore.verify().ok === true, '迁移快照自己的校验和对不上');
    /* 重启不再迁移一次，也不再凭空多一份迁移回执 */
    const again = hubOf(dir).hub;
    ok(again.readKey('sk_key_p1') === 'just-a-plain-string' && !again.stateStore.migrationLegacy,
      '第二次开机又迁移了一遍');
  }

  /* ---------- ② 校验和不通过：拒绝写入 + 健康提示 ---------- */
  {
    const dir = mkDir('degraded');
    const first = hubOf(dir).hub;
    first.writeKey('a', 'one');
    const p = path.join(dir, '.data', 'state.json');
    const st = JSON.parse(fs.readFileSync(p, 'utf8'));
    st.keys.a.body = 'tampered';                 // 故意不动 checksum
    fs.writeFileSync(p, JSON.stringify(st));
    const second = hubOf(dir).hub;
    ok(/校验不通过/.test(second.stateStore.degraded || ''), 'state.json 被改坏却没判成降级');
    let err = '';
    try { second.writeKey('b', 'two'); } catch (e) { err = e.message || ''; }
    ok(/拒绝写入/.test(err), '降级之后仍然允许写入（会把坏数据盖成新数据）');
    ok(second.readKey('a') == null, '读不出内容时把「读不出来」当成「本来就没有」还回了旧值');
    const status = second.backupStore.status();
    ok(status.ok === false && /校验不通过/.test(status.stateDegraded || ''), '健康提示没报出状态仓坏了');
    const res = await call(second.handleData, { url: '/data', method: 'GET', headers: {} });
    ok(res.status === 500 && res.json && res.json.degraded === true, '/data 在降级时没有回 500 + degraded');
  }

  /* ---------- ③ /data/<key> 逻辑视图：原样文本、非法键、删除 ---------- */
  {
    const dir = mkDir('view');
    const { hub, dataDir } = hubOf(dir);
    hub.writeKey('plain', 'dark');
    ok(hub.readKey('plain') === 'dark', '写入的字符串被改写过');
    ok(hub.dataList().some(x => x.key === 'plain' && x.size === 4), '清单里的体积不对');
    let put = await call(hub.handleData, { url: '/data/http_key', method: 'PUT', headers: {}, probeBody: 'raw text' });
    ok(put.status === 200 && hub.readKey('http_key') === 'raw text', 'HTTP 写入没落到状态仓');
    const get = await call(hub.handleData, { url: '/data/http_key', method: 'GET', headers: {} });
    ok(get.status === 200 && get.body === 'raw text', 'HTTP 读回的不是原始文本');
    ok(!fs.existsSync(path.join(dataDir, 'http_key.json')), '又落回了单键文件');
    for (const [k, body] of [['bad key', 'x'], ['ok', ''], ['ok', 'a\u0000b']]) {
      let msg = '';
      try { hub.writeKey(k, body); } catch (e) { msg = e.message || ''; }
      ok(msg.length > 0, '非法键名 / 空内容 / NUL 字节被放行了：' + JSON.stringify([k, body]));
    }
    ok(hub.deleteKey('plain') === true && hub.readKey('plain') == null, '删除没生效');
    ok(hub.backupStore.list().some(s => s.reason === 'before-delete'), '删除前没留快照');
  }

  /* ---------- ④ 快照：去重、轮转 5 份、校验和坏了拒绝恢复 ---------- */
  {
    const dir = mkDir('snap');
    const { hub } = hubOf(dir);
    const b = hub.backupStore;
    hub.writeKey('k', 'v0');
    const first = b.createSnapshot('manual', { force: true });
    ok(first.created === true && typeof first.id === 'string', '手动快照没建成');
    const dup = b.createSnapshot('auto', {});
    ok(dup.created === false && /内容没变/.test(dup.why || ''), '同内容又多留了一份快照');
    for (let i = 1; i <= 7; i++) { hub.writeKey('k', 'v' + i); b.createSnapshot('manual', { force: true }); }
    ok(b.list().length === MAX_SNAPSHOTS, '快照没轮转到 ' + MAX_SNAPSHOTS + ' 份（现在 ' + b.list().length + '）');
    ok(b.verify().ok === true, '新写的快照自己校验不过');
    const ids = b.list().map(s => s.id);
    const pv = b.preview(ids[0]);
    ok(/将覆盖/.test(pv.text) && /同名不覆盖/.test(pv.text), '预览没说清覆盖什么');

    const bp = path.join(dir, '.data', 'backup.json');
    const bj = JSON.parse(fs.readFileSync(bp, 'utf8'));
    bj.snapshots[0].body.state.k.body = 'EVIL';
    fs.writeFileSync(bp, JSON.stringify(bj));
    const second = hubOf(dir).hub;
    ok(second.backupStore.verify().ok === false, '快照正文被改坏却没验出来');
    let err = '';
    try { second.backupStore.restore({ snapshot: ids[0] }); } catch (e) { err = e.message || ''; }
    ok(/校验/.test(err), '校验和对不上却允许恢复：' + (err || '没抛错'));
    ok(second.readKey('k') === 'v7', '拒绝恢复的同时把当前数据改了');
    ok(second.backupStore.status().ok === false, '健康提示没报出快照校验失败');
  }

  /* ---------- ⑤ 恢复：业务键 + 归档 + 资产索引，恢复前强制留一份 ---------- */
  {
    const dir = mkDir('restore');
    const { hub, applied } = hubOf(dir);
    const dd = path.join(dir, '.data');
    const idx = path.join(dd, 'local-assets', 'index.json');
    write(idx, '[{"id":"la1"}]');
    const promptDir = path.join(dir, '库根', '提示词');
    write(path.join(promptDir, 'archived.md'), '# 归档');
    hub.writeKey('k', 'original');
    const id = hub.backupStore.createSnapshot('manual', { force: true }).id;
    hub.writeKey('k', 'changed');
    hub.deleteKey('k');
    write(idx, '[]');
    fs.unlinkSync(path.join(promptDir, 'archived.md'));
    const r = hub.backupStore.restore({ snapshot: id });
    ok(r.ok === true && r.written >= 1, '恢复回执没报写入条数');
    ok(hub.readKey('k') === 'original', '业务键没恢复回来');
    ok(fs.existsSync(path.join(promptDir, 'archived.md')), '提示词归档没恢复回来');
    ok(applied.text === '[{"id":"la1"}]', '资产索引没恢复回来');
    ok(hub.backupStore.list()[0].reason === 'before-restore', '恢复前没强制留一份当前数据的快照');

    const pack = hub.backupStore.exportPack();
    ok(pack.version === 2 && typeof pack.checksum === 'string' && pack.state && pack.prompts,
      '整包导出没带齐版本 / 校验和 / 业务键 / 归档');
    /* 流式摘要必须与老公式 sha256(JSON.stringify(body)) 逐字节一致：
       快照 verify / 恢复 / 整包导入都按老公式重算 checksum，摘要一漂老快照全都拒绝恢复。 */
    /* exportPack 的 checksum 是对 collectSnapshotBody 那份 body 算的（version / ts / checksum
       是包外层加的），所以比对对象要去掉这三把外层键。 */
    const packBody = Object.assign({}, pack);
    delete packBody.version; delete packBody.ts; delete packBody.checksum;
    ok(pack.checksum === require('crypto').createHash('sha256').update(JSON.stringify(packBody)).digest('hex'),
      '快照 checksum 与老公式 sha256(JSON.stringify(body)) 逐字节一致');
    hub.writeKey('k', 'again');
    hub.backupStore.restorePack(pack);
    ok(hub.readKey('k') === 'original', '整包导入没把业务键写回来');
    const broken = Object.assign({}, pack, { checksum: '0'.repeat(64) });
    const err = (() => { try { hub.backupStore.restorePack(broken); return ''; } catch (e) { return e.message || ''; } })();
    ok(/校验和/.test(err) && hub.readKey('k') === 'original', '整包校验和对不上却写了数据');
  }

  /* ---------- ⑥ /backup/* 端点：状态、导出、导入、坏包零写入 ---------- */
  {
    const dir = mkDir('http');
    const { hub } = hubOf(dir);
    hub.writeKey('k', 'value');
    const st = await call(hub.handleBackup, { url: '/backup/status', method: 'GET', headers: {} });
    ok(st.status === 200 && st.json && st.json.ok === true && Array.isArray(st.json.snapshots),
      '/backup/status 没回健康状态');
    const exp = await call(hub.handleBackup, { url: '/backup/export', method: 'GET', headers: {} });
    ok(exp.status === 200 && exp.json && exp.json.pack && exp.json.pack.version === 2,
      '/backup/export 没回出 v2 整包');
    const pack = exp.json.pack;
    hub.writeKey('k', 'changed');
    const imp = await call(hub.handleBackup, {
      url: '/backup/import', method: 'POST', headers: {}, probeBody: JSON.stringify({ pack }),
    });
    ok(imp.status === 200 && imp.json && imp.json.ok === true && hub.readKey('k') === 'value',
      '/backup/import 没把整包恢复回来');
    const badPack = Object.assign({}, pack, { checksum: 'x' });
    const refused = await call(hub.handleBackup, {
      url: '/backup/import', method: 'POST', headers: {}, probeBody: JSON.stringify({ pack: badPack }),
    });
    ok(refused.status === 500 && /校验和/.test(String(refused.json && refused.json.error || '')),
      '坏整包没有回 500');
    ok(hub.readKey('k') === 'value', '坏整包回 500 却把数据改了');
    const v1 = await call(hub.handleBackup, {
      url: '/backup/import', method: 'POST', headers: {}, probeBody: JSON.stringify({ pack: Object.assign({}, pack, { version: 1 }) }),
    });
    ok(v1.status === 500 && /版本/.test(String(v1.json && v1.json.error || '')), 'v1 整包没被拒');
  }

  /* ---------- ⑦ 已删功能存量兼容 + 整包导出去密钥 + 旧包导入忽略密钥 ---------- */
  {
    const dir = mkDir('legacy-compat');
    const dd = path.join(dir, '.data');
    const keys = {
      dir_theme: { body: 'dark', size: 4, mtime: 1 },
      __cloud_state: { body: '{"lastAt":1}', size: 12, mtime: 1 },
      __cloud_baseline: { body: '{"keys":{}}', size: 11, mtime: 1 },
      sk_cloud_pass: { body: 'old-pass', size: 8, mtime: 1 },
    };
    const checksum = require('crypto').createHash('sha256')
      .update(JSON.stringify(Object.keys(keys).sort().map(k => [k, keys[k].body]))).digest('hex');
    write(path.join(dd, 'state.json'), JSON.stringify({ version: 2, updatedAt: 1, checksum, keys }));
    const { hub } = hubOf(dir);
    ok(!hub.stateStore.degraded && hub.readKey('dir_theme') === 'dark',
      '带存量键的旧 state 被判降级或业务键丢了');
    ok(hub.readKey('__cloud_state') === null && hub.readKey('__cloud_baseline') === null
      && hub.readKey('sk_cloud_pass') === null, '旧 state 里的存量键没被静默清理');
    const cleaned = JSON.parse(fs.readFileSync(path.join(dd, 'state.json'), 'utf8'));
    ok(!('__cloud_state' in cleaned.keys) && !('sk_cloud_pass' in cleaned.keys),
      '存量键清理没落盘');
    ok(hub.handleCloud === undefined && hub.cloudStore === undefined, '已删功能的路由/store 还在组合根上');

    /* 整包导出不含密钥；本机快照机制不动（快照里仍有，恢复不用重填）。 */
    hub.writeKey('sk_key_p1', 'sk-secret-1');
    hub.writeKey('asr', JSON.stringify({ route: 'service', service: { providerId: 'x', key: 'asr-secret' } }, null, 2));
    hub.writeKey('search', JSON.stringify({ enabled: true, key: 'search-secret' }, null, 2));
    const pack = hub.backupStore.exportPack();
    ok(!('sk_key_p1' in pack.state), '整包导出带了 sk_key_*');
    ok(JSON.parse(pack.state.asr.body).service.key === '' && JSON.parse(pack.state.asr.body).route === 'service',
      '整包导出没清空 asr 手动密钥（或把设置本体也丢了）');
    ok(JSON.parse(pack.state.search.body).key === '' && JSON.parse(pack.state.search.body).enabled === true,
      '整包导出没清空 search 手动密钥（或把设置本体也丢了）');
    ok(!JSON.stringify(pack).includes('sk-secret-1') && !JSON.stringify(pack).includes('asr-secret')
      && !JSON.stringify(pack).includes('search-secret'), '整包导出正文里还有明文密钥');
    const exp = await call(hub.handleBackup, { url: '/backup/export', method: 'GET', headers: {} });
    ok(exp.json && exp.json.containsSecrets === false, '/backup/export 标注不是不含密钥');
    hub.backupStore.createSnapshot('manual', { force: true });
    const bj = JSON.parse(fs.readFileSync(path.join(dd, 'backup.json'), 'utf8'));
    ok(bj.snapshots[0].body.state.sk_key_p1.body === 'sk-secret-1',
      '本机快照被去密钥误伤（快照机制应原样保留）');

    /* 旧包（含密钥与已删功能段）兼容读入、忽略密钥部分：本机密钥不被覆盖。 */
    const oldBody = {
      state: {
        k2: { body: 'from-old-pack', size: 13, mtime: 1 },
        sk_key_p1: { body: 'sk-old-pack', size: 11, mtime: 1 },
        __cloud_baseline: { body: '{"keys":{}}', size: 11, mtime: 1 },
        asr: { body: JSON.stringify({ route: 'local', service: { key: 'asr-old' } }), size: 40, mtime: 1 },
      },
      assetsIndex: null, prompts: { files: [], skipped: 0, bytes: 0 }, incomplete: [],
      cloud: { state: '{"lastAt":9}', baseline: '{"keys":{}}' }, legacyBaks: null, key: '',
    };
    const oldPack = { version: 2, ts: 1, ...oldBody,
      checksum: require('crypto').createHash('sha256').update(JSON.stringify(oldBody)).digest('hex') };
    const r = hub.backupStore.restorePack(oldPack);
    ok(r.ok === true && hub.readKey('k2') === 'from-old-pack', '旧包业务键没兼容读入');
    ok(hub.readKey('sk_key_p1') === 'sk-secret-1', '旧包里的密钥覆盖了本机密钥（应忽略密钥部分）');
    ok(JSON.parse(hub.readKey('asr')).service.key === '' && JSON.parse(hub.readKey('asr')).route === 'local',
      '旧包 asr 手动密钥没被忽略');
    ok(hub.readKey('__cloud_baseline') === null, '旧包存量键被恢复进状态仓');
  }

  /* ---------- 序列化逐字节对照 + 同内容写跳过落盘 ----------
     碎片缓存拼出来的整包必须与 JSON.stringify 逐字节一致（checksum 兼容旧 state.json、
     快照恢复按老公式比对）；同内容再写不落盘、不顶新 mtime。 */
  {
    const dir = mkDir('serialize');
    const hub = hubOf(dir).hub;
    const statePath = path.join(dir, '.data', 'state.json');
    /* 老实现的公式：就照它算「这份盘上文件应该长什么样」。 */
    const legacyChecksum = keys => require('crypto').createHash('sha256')
      .update(JSON.stringify(Object.keys(keys).sort().map(k => [k, keys[k].body]))).digest('hex');
    const legacyText = keys => JSON.stringify({
      version: 2,
      updatedAt: JSON.parse(fs.readFileSync(statePath, 'utf8')).updatedAt,
      checksum: legacyChecksum(keys),
      keys,
    });
    /* 棘手键值都来一遍。键名只许 [A-Za-z0-9_-]（DATA_KEY_RE 那道闸），花活全在 body 里：
       引号 / 反斜杠 / 换行 / 制表 / \u2028 \u2029（JS 与 JSON 的边界）/ unicode / 长体；
       键名里放一枚整数样的（stringify 会把它排在最前，枚举序必须跟老公式一致）。 */
    const tricky = [
      ['123', '整数样的键名排前头'],
      ['abc', '普通一格'],
      ['quote_and_slash', 'a"b\\c\n中文\t制表'],
      ['separators', 'line1line2line3'],
      ['sk_key_big', '长身体'.repeat(400)],
    ];
    for (const [k, v] of tricky) hub.writeKey(k, v);
    {
      const raw = fs.readFileSync(statePath, 'utf8');
      const parsed = JSON.parse(raw);
      ok(raw === legacyText(parsed.keys), '碎片缓存拼的整包与 JSON.stringify 逐字节一致');
      ok(parsed.checksum === legacyChecksum(parsed.keys), 'checksum 与老公式一致（旧实现可读）');
      ok(parsed.keys['123'].body === '整数样的键名排前头' && parsed.keys['separators'].body.includes('line1'),
        '整数样键与带分隔符的体都原样落了盘');
    }
    /* 同内容再写：盘上一个字节都不动（state.json 连重写都没有），回执交回旧 mtime。 */
    const mt0 = hub.dataList().find(x => x.key === '123').mtime;
    const raw0 = fs.readFileSync(statePath, 'utf8');
    const st0 = fs.statSync(statePath).mtimeMs;
    const again = hub.writeKey('123', '整数样的键名排前头');
    ok(again.mtime === mt0 && again.size === Buffer.byteLength('整数样的键名排前头'),
      '同内容再写交回旧 mtime 与真实体积（不是「刚刚那一刻」）');
    ok(fs.readFileSync(statePath, 'utf8') === raw0 && fs.statSync(statePath).mtimeMs === st0,
      '同内容再写：state.json 一个字节都没重写');
    /* 真变更照常落盘，checksum 跟着翻新。 */
    hub.writeKey('123', '变了的内容');
    const after = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    ok(after.keys['123'].body === '变了的内容' && after.checksum === legacyChecksum(after.keys),
      '真变更照常落盘，checksum 与老公式仍然一致');
  }

  /* ---------- 批量写：多键一次落盘，checksum 仍逐字节兼容 ----------
     DataSync 的 flush 把突发窗口里几把键攒成一次 /data/batch；服务端对整批只留一份快照、
     只整包重写一次 state.json。判据验三件事：整批都进盘、checksum 与老公式一致、
     同内容再整批写不落盘（mtime 不变）。 */
  {
    const dir = mkDir('batch');
    const hub = hubOf(dir).hub;
    const statePath = path.join(dir, '.data', 'state.json');
    const legacyChecksum = keys => require('crypto').createHash('sha256')
      .update(JSON.stringify(Object.keys(keys).sort().map(k => [k, keys[k].body]))).digest('hex');
    const batch = [
      { key: 'sk_bal_a', body: '余额甲' },
      { key: 'sk_bal_b', body: '余额乙' },
      { key: 'usage', body: JSON.stringify({ n: 3 }) },
    ];
    const r = hub.writeKeys(batch);
    ok(r.written === 3 && r.results.length === 3, '批量写回报三把键都写了');
    const raw = fs.readFileSync(statePath, 'utf8');
    const parsed = JSON.parse(raw);
    ok(batch.every(x => parsed.keys[x.key] && parsed.keys[x.key].body === x.body),
      '批量写的三把键都进了 state.json');
    ok(parsed.checksum === legacyChecksum(parsed.keys), '批量写的 checksum 与老公式逐字节一致');
    const mt1 = fs.statSync(statePath).mtimeMs;
    const r2 = hub.writeKeys(batch.map(x => ({ key: x.key, body: x.body })));
    ok(r2.written === 0, '同内容整批再写：written 为 0');
    ok(fs.statSync(statePath).mtimeMs === mt1 && fs.readFileSync(statePath, 'utf8') === raw,
      '同内容整批再写：state.json 一个字节都没重写');
    /* 非法键整批拒绝，不写半批。 */
    let refused = '';
    try { hub.writeKeys([{ key: 'good_key', body: 'v' }, { key: 'bad/key', body: 'v' }]); }
    catch (e) { refused = e.message; }
    ok(/非法/.test(refused), '批量写遇到非法键整批拒绝');
    ok(!JSON.parse(fs.readFileSync(statePath, 'utf8')).keys.good_key, '非法批没有写入半批');
    /* /data/batch 端点：走 hub.handleData，键在 body 里。 */
    const ep = await call(hub.handleData, { method: 'POST', url: '/data/batch', headers: {}, probeBody: JSON.stringify({ items: [{ key: 'batch_ep', body: 'via-endpoint' }] }) });
    ok(ep.status === 200 && ep.json && ep.json.ok === true && ep.json.written === 1, '/data/batch 端点返回 ok');
    ok(hub.readKey('batch_ep') === 'via-endpoint', '/data/batch 端点真的把键写进状态仓');
  }

  /* 收尾：还原环境变量、删掉整棵探针目录 */
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {}
  console.log(bad ? '\n✗ data-hub：' + bad + ' / ' + n + ' 项未通过'
    : '\n✓ data-hub：' + n + ' 项判据通过（迁移 / 降级 / 逻辑视图 / 快照 / 恢复 / 端点）');
  process.exitCode = bad ? 1 : 0;
})().catch(e => {
  console.error('✗ data-hub 判据自身出错：' + (e && e.stack || e));
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {}
  process.exitCode = 1;
});
