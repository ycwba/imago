#!/usr/bin/env node
/* AiStream.text 收口判据：全站流式只有这一份。
   验证三件事：① 有 chatStream 时逐片回调并攒全文；② 无宿主仍走流式（不弹面板、攒全文返回）；
   ③ 测试桩只给了 chat 时回退整包（老判据照跑）。用 vm 注入最小 window 桩，不碰 DOM / 网络。 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(path.join(root, 'web/domain/gen-forms.js'), 'utf8');

function loadGenForms(textAI, inlinePolish) {
  const sandbox = { window: {}, console, AbortController, TextDecoder };
  sandbox.window.TextAI = textAI;
  sandbox.window.InlinePolish = inlinePolish;
  sandbox.window.TplVars = { fill: s => s };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: 'gen-forms.js' });
  return sandbox.window.AiStream;
}

const noPanel = { live: () => ({ push() {}, note() {}, fail() {}, text: () => '' }), clear() {} };

/* ① 有 chatStream：onDelta 逐片、返回正规全文。 */
{
  const pieces = ['{"upd":', '[{"id":"a"}]}'];
  const textAI = {
    chatStream: async (REG, sys, user, opts, onDelta, prov) => {
      assert.equal(opts.noTools, true, 'noTools 原样透传');
      assert.equal(opts.model, 'm1', 'model 原样透传');
      assert.equal(prov, 'p1', '供应商（o.prov）原样透传');
      assert.ok(opts.signal, 'signal 透传');
      for (const p of pieces) onDelta(p, 'content');
      return pieces.join('');
    },
  };
  const A = loadGenForms(textAI, noPanel);
  const seen = [];
  const out = await A.text({}, 'sys', 'user', {
    noTools: true, model: 'm1', prov: 'p1', onChunk: p => seen.push(p),
  });
  assert.equal(out, pieces.join(''), '无宿主也走 chatStream 并返回全文');
  assert.deepEqual(seen, pieces, 'onChunk 逐片收到原文');
}

/* ② 无宿主、无 onChunk：仍走 chatStream（不能偷偷退回 chat）。 */
{
  let chatCalls = 0, streamCalls = 0;
  const textAI = {
    chat: async () => { chatCalls++; return 'OLD'; },
    chatStream: async (REG, sys, user, opts, onDelta) => {
      streamCalls++; onDelta('NEW', 'content'); return 'NEW';
    },
  };
  const A = loadGenForms(textAI, noPanel);
  const out = await A.text({}, 'sys', 'user', {});
  assert.equal(out, 'NEW', '攒全文来自流式');
  assert.equal(chatCalls, 0, '有 chatStream 时绝不退回 chat');
  assert.equal(streamCalls, 1);
}

/* ③ 桩里只有 chat：回退整包，onDelta 一次性收到全文（老判据兼容）。 */
{
  const textAI = { chat: async () => '{"ok":1}' };
  const A = loadGenForms(textAI, noPanel);
  const seen = [];
  const out = await A.text({}, 'sys', 'user', { onChunk: p => seen.push(p) });
  assert.equal(out, '{"ok":1}');
  assert.deepEqual(seen, ['{"ok":1}'], '桩回退时一次性回调全文');
}

/* ④ 外部 signal abort 时内部 controller 也 abort（取消生效）。 */
{
  const ext = new AbortController();
  let seenSignal = null;
  const textAI = {
    chatStream: async (REG, sys, user, opts) => {
      seenSignal = opts.signal;
      return 'x';
    },
  };
  const A = loadGenForms(textAI, noPanel);
  ext.abort();
  await A.text({}, 'sys', 'user', { signal: ext.signal });
  assert.ok(seenSignal && seenSignal.aborted, '外部已 abort 时透传的信号也已 abort');
}

console.log('✓ AiStream.text：流式收口 / 无宿主攒全文 / 桩回退 / 取消透传 全部通过');
