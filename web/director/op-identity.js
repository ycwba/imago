/* 异步身份与防重入的唯一小件：每次长操作领一枚递增序号，await 回来先核对
   「还是不是我这一趟、目标还在不在」，对不上就丢弃结果，不写回、不报成功。
   计费入口另用 in-flight 表挡重复触发：同一目标同时只跑一趟。 */

/* 递增代次：next() 开新一趟（旧趟自动失效），isCurrent 查，invalidate 作废当前趟。 */
export function createOpSeq() {
  let cur = 0;
  return {
    next() { return ++cur; },
    current() { return cur; },
    isCurrent(id) { return id === cur && id !== 0; },
    invalidate() { cur++; },
  };
}

/* 同一 key 同时只跑一趟：重复触发直接拿到同一份 Promise，不重复计费。
   键由调用方按目标身份拼（工程/镜头/候选/台词指纹），不拼就等于没挡。 */
export function createInFlight() {
  const map = new Map();
  return {
    run(key, fn) {
      const k = String(key);
      if (map.has(k)) return map.get(k);
      let p;
      try { p = Promise.resolve(fn()); } catch (e) { p = Promise.reject(e); }
      map.set(k, p);
      const dropFlight = () => { if (map.get(k) === p) map.delete(k); };
      p.then(dropFlight, dropFlight);
      return p;
    },
    has(key) { return map.has(String(key)); },
    get size() { return map.size; },
  };
}

/* 规范序列化：键排序、丢 undefined/函数，数组保序。参数绑定与指纹共用这一份，
   不许各处自己 JSON.stringify 后比字符串（键序不同就误判）。 */
export function canonicalOf(v) {
  if (v === null || typeof v !== 'object') {
    if (typeof v === 'number' && !Number.isFinite(v)) return 'null';
    if (v === undefined || typeof v === 'function' || typeof v === 'symbol') return 'null';
    return JSON.stringify(v);
  }
  if (Array.isArray(v)) return '[' + v.map(canonicalOf).join(',') + ']';
  const keys = Object.keys(v).filter(k => v[k] !== undefined && typeof v[k] !== 'function').sort();
  return '{' + keys.map(k => JSON.stringify(k) + ':' + canonicalOf(v[k])).join(',') + '}';
}

/* FNV-1a 64 位（两枚 32 位拼）：只作身份指纹，不作安全用途。 */
export function hashOf(str) {
  const s = String(str == null ? '' : str);
  let h1 = 0x811c9dc5, h2 = 0x01000193 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b);
    h2 ^= h2 >>> 13;
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

export const fingerprintOf = v => hashOf(canonicalOf(v));

/* 字符串的 UTF-8 字节数（内存预算按字节算，不按 UTF-16 码元）。 */
export function utf8Bytes(str) {
  const s = String(str == null ? '' : str);
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) { n += 4; i++; }
    else n += 3;
  }
  return n;
}

/* 有界 LRU 表：超上限淘汰最旧，get 命中刷新顺序。缓存类状态一律走它，不裸用 Map。 */
export function createBoundedMap(max) {
  const cap = Math.max(1, Math.floor(Number(max) || 1));
  const map = new Map();
  return {
    get(k) {
      if (!map.has(k)) return undefined;
      const v = map.get(k);
      map.delete(k); map.set(k, v);
      return v;
    },
    has(k) { return map.has(k); },
    set(k, v) {
      if (map.has(k)) map.delete(k);
      map.set(k, v);
      const evicted = [];
      while (map.size > cap) {
        const old = map.keys().next().value;
        evicted.push([old, map.get(old)]);
        map.delete(old);
      }
      return evicted;
    },
    delete(k) { return map.delete(k); },
    clear() { map.clear(); },
    keys() { return [...map.keys()]; },
    values() { return [...map.values()]; },
    get size() { return map.size; },
  };
}
