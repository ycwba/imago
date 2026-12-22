#!/usr/bin/env node
/* 判据登记完整性（常驻）：登记表、磁盘文件、映射表点名三方必须对齐。
   写好了没登记 = 从来没跑过；登记了文件不在 = 改名漏改一处。这一条进常驻池，
   CI 每次都查，不再只靠手工跑 map 时才响。 */
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const M = require('./map.cjs');
const { ENTRIES, idOf } = require('./registry.cjs');

const root = path.resolve(__dirname, '..');
let n = 0;
const ok = (cond, msg) => { n++; assert.ok(cond, msg); };

for (const c of M.selfChecks()) ok(c.ok, c.name + (c.detail ? ' —— ' + c.detail : ''));

const seen = new Set();
for (const e of ENTRIES) {
  ok(e.tier === 'resident' || e.tier === 'browser', e.file + ' 的 tier 只能是 resident/browser');
  ok(fs.existsSync(path.join(root, e.file)), '登记的判据文件在磁盘上：' + e.file);
  const key = e.tier + ':' + e.file + ':' + (e.args || []).join(' ');
  ok(!seen.has(key), '同一条判据不重复登记：' + key);
  seen.add(key);
  if (e.fast || e.solo) ok(e.tier === 'browser', e.file + ' 的 fast/solo 只许标在浏览器档');
}
ok(ENTRIES.filter(e => e.fast).length === 6, '冒烟档恰好 6 条（fast 标记）');
ok(ENTRIES.filter(e => e.director && e.tier === 'browser').length === 1, '剪辑核档恰好一条浏览器装配冒烟');
ok(ENTRIES.some(e => e.file === 'tests/e2e/director-cand-add.cjs' && e.tier === 'browser'),
  'director-cand-add 已登记浏览器档');
ok(ENTRIES.some(e => e.file === 'tests/e2e/thumbs-backfill.cjs' && e.tier === 'browser'),
  'thumbs-backfill 已登记浏览器档');
ok(ENTRIES.some(e => e.file === 'tests/perf/boot.cjs' && e.tier === 'browser'),
  'perf/boot 已登记浏览器档（映射反查也要看得见它）');
/* 同一文件两档登记只许 static-encoding 一例（常驻不起实例 + --live 起实例），别再长出第二例。 */
const byFile = new Map();
for (const e of ENTRIES) byFile.set(e.file, (byFile.get(e.file) || 0) + 1);
const twice = [...byFile].filter(([, c]) => c > 1).map(([f]) => f);
assert.deepEqual(twice, ['tests/static-encoding.cjs'], '两档同文件只许 static-encoding：' + twice.join(', '));
n++;

/* 固定 sleep 只许减不许增：新等待走 harness 的 waitUntil / page.waitFor（条件成立才走）。
   存量数的是 e2e 判据文件里的 sleep( 调用（harness/seed 共用件不算）。 */
let sleeps = 0;
for (const f of fs.readdirSync(path.join(root, 'tests/e2e'))) {
  if (!f.endsWith('.cjs') || f === 'harness.cjs' || f === 'seed.cjs') continue;
  sleeps += (fs.readFileSync(path.join(root, 'tests/e2e', f), 'utf8').match(/\bsleep\(/g) || []).length;
}
ok(sleeps <= 179, 'e2e 固定 sleep 只许减不许增（上限 179，实际 ' + sleeps + '）：新等待用条件等待');

console.log('✓ registry-check：' + n + ' 项通过（登记 ' + ENTRIES.length + ' 条，e2e 固定 sleep ' + sleeps + ' 处）');
