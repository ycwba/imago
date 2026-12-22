#!/usr/bin/env node
/* 界面统一判据（docs/设计规范.md 第 3、6 节）：防止页面样式里再长出第二份组件。
   G1 页面样式（web/styles/spa-*.css、sidebar.css、chat.css）不定义「胶囊组件指纹」：
      同一条规则里同时有 radius-999 + 高度 sz-chip —— 那是 .ui-tag / .chip.sm 的活儿。
   G2 圆角 14 只给弹窗、浮动面板与页面容器 .page-box（demo .page），其余容器一律 12 以下。
   G3 页面样式不重写禁用态（:disabled 的透明度由公共层统一给）。
   G4 导演台与公共表单不再给下拉加 data-native（绕开公共下拉样式）—— 只认配置条组件自己的那一处。
   G5 样例页存在，且引用了公共组件层的每一个类。 */
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
let bad = 0, n = 0;
const ok = (name, cond, detail) => { n++; if (cond) return console.log('  ✓ ' + name); bad++; console.log('  ✗ ' + name + (detail ? ' —— ' + detail : '')); };
const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, '');
const rulesOf = s => [...strip(s).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ sel: m[1].trim(), body: m[2] }));

const pageFiles = fs.readdirSync(path.join(root, 'web/styles'))
  .filter(f => /^spa-.*\.css$/.test(f) || f === 'sidebar.css' || f === 'chat.css')
  .map(f => 'web/styles/' + f);

const g1 = [], g2 = [], g3 = [];
for (const f of pageFiles) {
  for (const r of rulesOf(read(f))) {
    if (/radius-999/.test(r.body) && /height:\s*var\(--sz-chip\)/.test(r.body)) g1.push(f + ' ' + r.sel);
    if (/radius-14/.test(r.body) && !/#acPanel|dialog|\.page-box|\.mat\b|\.set-rail\b|\.set-doc\b|\.layout\b|\.tl-board\b/.test(r.sel)) g2.push(f + ' ' + r.sel);
    if (/:disabled/.test(r.sel) && /opacity\s*:/.test(r.body)) g3.push(f + ' ' + r.sel);
  }
}
ok('G1 页面样式不另写胶囊组件', !g1.length, g1.join('；'));
ok('G2 圆角 14 只给弹窗 / 浮动面板 / 页面容器', !g2.length, g2.join('；'));
ok('G3 页面样式不重写禁用态透明度', !g3.length, g3.join('；'));

const nativeHits = [];
/* gen / panel 已按域拆到 engine/gen/ 与 engine/panel/，门面与域文件合看（预期不变）。 */
const nativeFiles = ['web/director/engine/gen.js', 'web/director/engine/apply.js', 'web/director/engine/panel.js',
  ...fs.readdirSync(path.join(root, 'web/director/engine/gen')).filter(f => f.endsWith('.js')).map(f => 'web/director/engine/gen/' + f),
  ...fs.readdirSync(path.join(root, 'web/director/engine/panel')).filter(f => f.endsWith('.js')).map(f => 'web/director/engine/panel/' + f)];
for (const f of nativeFiles) {
  const s = read(f);
  if (/data-native/.test(strip(s).replace(/removeAttribute\('data-native'\)|select\[data-native\]/g, ''))) nativeHits.push(f);
}
ok('G4 导演台不再给下拉加 data-native', !nativeHits.length, nativeHits.join('；'));

const gal = fs.existsSync(path.join(root, 'web/ui-gallery.html')) ? read('web/ui-gallery.html') : '';
const comps = ['ui-tag', 'chip sm', 'ui-card', 'ui-card-head', 'ui-toolbar', 'ui-tilegrid', 'ui-tile', 'ui-pickgrid', 'ui-pickrow', 'empty sm', 'ui-note', 'ui-seg', 'chip', 'card-surface', 'ghost plain', 'ghost danger', 'pri danger', 'iconbtn plain', 'iconbtn mini', 'pill-opt', 'tool-tile', 'ui-st', 'ui-search', 'ui-switch', 'ui-switch-row', 'ui-stepper', 'ui-kpi', 'ui-prog', 'ui-bars', 'ui-tbl-wrap', 'ui-keyrow', 'ui-skel', 'ui-menu', 'has-tip', 'ui-pin', 'ui-dur', 'ui-errbox'];
const miss = comps.filter(c => gal.indexOf(c) < 0);
ok('G5 样例页覆盖公共组件层', !!gal && !miss.length, gal ? '样例页缺：' + miss.join('、') : '没有 web/ui-gallery.html');

console.log((bad ? '✗ ' : '✓ ') + '界面统一判据 ' + (n - bad) + '/' + n);
if (bad) process.exit(1);
