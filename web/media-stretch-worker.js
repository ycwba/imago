/* WSOLA worker：成片合成的变速不变调在这里跑，主线程只等结果。
   算法唯一实现在 media-stretch.js（importScripts 同一份，不抄第二份）。
   入：{ id, rate, channels: [Float32Array, ...] }（buffer 转移进来）
   出：{ id, channels: [...] } 或 { id, error } */
'use strict';
importScripts('/web/media-stretch.js');
self.onmessage = e => {
  const d = e.data || {};
  try {
    const out = (d.channels || []).map(ch => globalThis.MediaStretch.timeStretchCh(ch, d.rate));
    self.postMessage({ id: d.id, channels: out }, out.map(ch => ch.buffer));
  } catch (err) {
    self.postMessage({ id: d.id, error: String((err && err.message) || err) });
  }
};
