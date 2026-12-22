/* WSOLA 变速不变调的唯一实现：主线程回退与 worker 共用这一份。
   经典脚本挂 globalThis.MediaStretch；worker 里 importScripts 本文件，
   主线程由 media-export.js 按需补载。纯函数、逐声道跑，不碰 DOM。 */
(function () {
  'use strict';
  const clampRate = (v, a, b) => Math.max(a, Math.min(b, v));
  /* WSOLA 变速不变调（照参考项目 pitchPreservingTimeStretch.js 的做法）：
     重叠叠接 + 相关对齐找接缝。rate>1 = 变快（输出更短）。纯函数、逐声道跑。 */
  function timeStretchCh(input, rate) {
    const r = clampRate(Number(rate) || 1, 0.25, 4);
    const src = input instanceof Float32Array ? input : Float32Array.from(input || []);
    if (!src.length) return new Float32Array(1);
    if (Math.abs(r - 1) < 0.0001) return src.slice();
    const frame = Math.min(2048, Math.max(256, src.length));
    const hop = Math.max(1, Math.round(frame / 4));
    const overlap = frame - hop;
    const outLen = Math.max(1, Math.round(src.length / r));
    const out = new Float32Array(outLen);
    let outPos = 0, srcPos = 0;
    let prevOut = new Float32Array(frame);
    let first = true;
    while (outPos < outLen) {
      const expected = Math.round(outPos * r);
      let best = expected, bestScore = -Infinity;
      if (!first) {
        const radius = Math.max(32, Math.min(256, Math.floor(frame / 8)));
        for (let off = -radius; off <= radius; off += 4) {
          const cand = clampRate(expected + off, 0, src.length - 1);
          let dot = 0, le = 0, re = 0;
          for (let i = 0; i < overlap; i += 16) {
            const a = prevOut[hop + i] || 0;
            const b = src[cand + i] || 0;
            dot += a * b; le += a * a; re += b * b;
          }
          const score = dot / Math.sqrt(Math.max(1e-12, le * re));
          if (score > bestScore) { bestScore = score; best = cand; }
        }
      }
      srcPos = best;
      for (let i = 0; i < frame && outPos + i < outLen; i++) {
        const s = src[srcPos + i] || 0;
        if (first || i < hop) out[outPos + i] = s;
        else {
          const w = (i - hop) / overlap;
          out[outPos + i] = (out[outPos + i] || 0) * (1 - w) + s * w;
        }
      }
      prevOut = Float32Array.from(src.subarray(srcPos, srcPos + frame));
      first = false;
      outPos += hop;
    }
    return out;
  }
  globalThis.MediaStretch = { timeStretchCh };
})();
