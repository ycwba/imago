#!/usr/bin/env node
/* 后端加固回归：出站护栏、单实例锁、降级恢复、Skill 重复文件、索引 journal。
   全部在 os.tmpdir 探针目录里跑，不碰真实 .data / .skills / 库根。 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

let bad = 0, n = 0;
const ok = (cond, msg) => { n++; if (!cond) { bad++; console.log('  ✗ ' + msg); } };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aii-hardening-'));
delete process.env.DATA_DIR;

const { isPrivateHost, safeOutboundUrl } = require('../server/security.js');
ok(isPrivateHost('localhost.'), '尾点 localhost 应判内网');
ok(isPrivateHost('example.local.'), '尾点 .local 应判内网');
ok(isPrivateHost('ff02::1'), 'IPv6 组播应判内网');
ok(isPrivateHost('fec0::1'), 'IPv6 site-local 应判内网');
ok(isPrivateHost('64:ff9b::a00:1'), 'NAT64 内嵌 10.0.0.1 应判内网');
ok(isPrivateHost('2002:7f00:1::'), '6to4 内嵌 127.0.0.1 应判内网');
ok(isPrivateHost('2001::1'), 'Teredo 应判内网');
ok(!isPrivateHost('8.8.8.8'), '公网 IPv4 不应误判');
ok(safeOutboundUrl('https://user:pass@example.com/x') === null, '出站 URL 带 userinfo 应拒绝');

/* 会话令牌轮换：旧令牌立即失效、新令牌落盘且重启（新实例）读回同一枚；
   /session/rotate 在 LOCAL_ONLY + POST-only 两道闸里。 */
{
  const { createAppSession } = require('../server/app/session.js');
  const { atomicWrite } = require('../server/data-hub/fs-atomic.js');
  const sessRoot = path.join(tmp, 'session');
  const sess = createAppSession({ root: sessRoot, atomicWrite });
  const reqOf = tok => ({ headers: { cookie: 'wb_session=' + tok } });
  const oldTok = sess.tokenOf();
  ok(sess.hasSession(reqOf(oldTok)), '轮换前旧令牌应有效');
  const r = sess.rotateSession();
  ok(r.ok && sess.tokenOf() !== oldTok, '轮换应换一枚新令牌');
  ok(!sess.hasSession(reqOf(oldTok)), '轮换后旧令牌应立即失效');
  ok(sess.hasSession(reqOf(sess.tokenOf())), '轮换后新令牌应有效');
  ok(/HttpOnly/.test(r.cookie) && /SameSite=Strict/.test(r.cookie), '轮换回的 Cookie 属性应完整');
  const sess2 = createAppSession({ root: sessRoot, atomicWrite });
  ok(sess2.tokenOf() === sess.tokenOf(), '轮换后的令牌应落盘、重启读回同一枚');
  const { createAppGuard } = require('../server/app/guard.js');
  const guard = createAppGuard({ envWarns: [], BIND: { hosts: [] },
    isLoopbackAddr: () => true, REGISTRY: { providers: [] }, CUSTOM_RELAY: '/custom' });
  ok(guard.isWorkbenchOnlyUrl('/session/rotate'), '/session/rotate 应在 LOCAL_ONLY 里');
  ok(guard.isWorkbenchOnlyUrl('/registry'), '/registry 应在 LOCAL_ONLY 里');
  ok(guard.isPostOnlyUrl('/session/rotate'), '/session/rotate 应只收 POST');
}

/* 单实例锁：活进程永不接管（哪怕锁很旧）；损坏的新锁不接管。 */
const { acquire } = require('../server/lock.js');
const lockDir = path.join(tmp, 'lock');
fs.mkdirSync(lockDir, { recursive: true });
const sleeper = cp.spawn(process.execPath, ['-e', 'setTimeout(()=>{},30000)'], { stdio: 'ignore' });
fs.writeFileSync(path.join(lockDir, '.proxy.lock'),
  JSON.stringify({ pid: sleeper.pid, port: 1, started: Date.now() - 48 * 3600 * 1000 }));
let threw = false;
try { acquire({ dir: lockDir, port: 2 }); } catch (e) { threw = true; }
ok(threw, '持锁进程活着时不应接管（哪怕锁超过 24 小时）');
sleeper.kill();
fs.writeFileSync(path.join(lockDir, '.proxy.lock'), '{坏掉的锁');
threw = false;
try { acquire({ dir: lockDir, port: 2 }); } catch (e) { threw = true; }
ok(threw, '损坏且较新的锁不应直接接管');

/* 状态仓降级恢复：坏 state.json 不再自锁，restoreKeys 可原子替换并解除降级。 */
const { createStateStore, createSkillsStore } = require('../server/data-hub.js');
const stateRoot = path.join(tmp, 'state');
fs.mkdirSync(path.join(stateRoot, '.data'), { recursive: true });
fs.writeFileSync(path.join(stateRoot, '.data', 'state.json'), '{"keys":{"a":null}}');
const store = createStateStore({ root: stateRoot, log: () => {}, readBody: async () => Buffer.alloc(0) });
ok(!!store.degraded, '坏形状 state 应判降级');
let restored = false;
try { store.restoreKeys({ good_key: '值' }); restored = true; } catch (e) {}
ok(restored && !store.degraded, '降级下 restoreKeys 应成功并解除降级');
ok(store.readKey('good_key') === '值', '恢复后的键应读得回来');

/* Skill 重复目标文件：pkg/SKILL.md 与根 SKILL.md 撞同一落点应拒绝。 */
const skillRoot = path.join(tmp, 'skill');
fs.mkdirSync(path.join(skillRoot, 'skills', 'builtin-a'), { recursive: true });
fs.writeFileSync(path.join(skillRoot, 'skills', 'builtin-a', 'SKILL.md'),
  '---\nid: builtin-a\nname: 内置\ndescription: 测试\ntriggers: ["测试"]\npages: ["assets.html"]\ncontract: polish.image\nversion: 1\n---\n\n正文\n');
const mem = new Map();
const skills = createSkillsStore({
  root: skillRoot, userDir: path.join(skillRoot, '.skills'), dataDir: path.join(skillRoot, '.data'),
  log: () => {}, readKey: k => mem.get(k) || null, writeKey: (k, v) => mem.set(k, v),
});
const skillText = id => '---\nid: ' + id + '\nname: ' + id + '\ndescription: 测试\ntriggers: ["测试"]\npages: ["assets.html"]\ncontract: polish.image\nversion: 1\n---\n\n正文\n';
let dupThrew = false;
try {
  skills.install([
    { path: 'pkg/SKILL.md', text: skillText('my-a') },
    { path: 'SKILL.md', text: skillText('evil') },
  ], { enable: true });
} catch (e) { dupThrew = true; }
ok(dupThrew, '重复 SKILL.md 目标路径应拒绝安装');

/* 索引 journal：compact 后重放不复活已删条目。 */
const { createIndexStore } = require('../server/index-store.js');
const idxDir = path.join(tmp, 'index');
fs.mkdirSync(idxDir, { recursive: true });
const idx = createIndexStore({ dir: idxDir, log: () => {} });
idx.upsert({ id: 'a', v: 1 });
idx.upsert({ id: 'b', v: 2 });
idx.remove('a');
idx.compact();
const idx2 = createIndexStore({ dir: idxDir, log: () => {} });
const items = idx2.read();
ok(items.length === 1 && items[0].id === 'b', 'compact 后已删条目不应复活');

console.log(bad ? ('✗ ' + n + ' 项，' + bad + ' 项未通过') : ('✓ ' + n + ' 项全过'));
process.exit(bad ? 1 : 0);
