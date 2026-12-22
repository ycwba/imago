/* 素材库 · 素材改名刷工程引用，门面装配见 ../chars.js。 */
export function createCharsRename(S) {
  function renameShotRefs(projects, o) {
    const id = o && o.id;
    const oldName = String((o && o.oldName) == null ? '' : o.oldName).trim();
    const newName = String((o && o.newName) == null ? '' : o.newName).trim();
    if (!id || !oldName || !newName || oldName === newName) return 0;
    const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const BOUND = '[\\s\\u3000@，。；、,.!?！？：:（）()【\\[\\]「」『』"\']';
    const re = new RegExp('@' + escRe(oldName) + '(?=·|' + BOUND + '|$)', 'g');
    /* 还没出图的新素材写的是占位符 `@待建:旧名`（前缀与 board-assets 的 PREFIX 同一个，可由调用方递）：
       不一起换，出图那一刻按新名找占位就找不到，图补挂不上、占位一直留着。 */
    const pfx = String((o && o.pendingPrefix) || '待建');
    const rePending = new RegExp('@' + escRe(pfx) + '[:：]' + escRe(oldName) + '(?=·|' + BOUND + '|$)', 'g');
    /* label 是 `名字` 或 `名字·资产名`（有的老数据带 @ 前缀）—— 只换名字段，@ 与后缀原样留。 */
    const relabel = (label) => {
      const raw = String(label == null ? '' : label);
      const at = raw.charAt(0) === '@';
      const s = at ? raw.slice(1) : raw;
      let out = null;
      if (s === oldName) out = newName;
      else if (s.indexOf(oldName + '·') === 0) out = newName + s.slice(oldName.length);
      return out == null ? null : (at ? '@' : '') + out;
    };
    let n = 0;
    /* 一份 refMeta 的改写（id 对上的全改；没 id 的老条目按 label 兜底认一次，
       只改 label、不写 id）。返回这份表有没有动过。 */
    const relabelAll = list => {
      let hit = false;
      (Array.isArray(list) ? list : []).forEach(rm => {
        if (!rm) return;
        if (rm.id !== id && rm.id) return;
        const nl = relabel(rm.label);
        if (nl != null && nl !== rm.label) { rm.label = nl; hit = true; }
      });
      return hit;
    };
    ((projects) || []).forEach(p => ((p && p.scenes) || []).forEach(sc => ((sc && sc.shots) || []).forEach(sh => {
      if (!sh) return;
      let touched = relabelAll(sh.refMeta);
      const fix = (txt) => {
        const t = String(txt == null ? '' : txt);
        if (t.indexOf(oldName) < 0) return t;
        return t.replace(re, () => '@' + newName).replace(rePending, () => '@' + pfx + ':' + newName);
      };
      const np = fix(sh.prompt);
      if (np !== String(sh.prompt == null ? '' : sh.prompt)) { sh.prompt = np; touched = true; }
      (Array.isArray(sh.candidates) ? sh.candidates : []).forEach(cd => {
        if (!cd) return;
        if (relabelAll(cd.refMeta)) touched = true;
        /* 型号上限收下来时暂存的那几张（refParked）：放回来时标签要已经是新名，才对得上提示词。 */
        if (relabelAll((Array.isArray(cd.refParked) ? cd.refParked : []).map(p => p && p.meta).filter(Boolean))) touched = true;
        const cp = fix(cd.prompt);
        if (cp !== String(cd.prompt == null ? '' : cd.prompt)) { cd.prompt = cp; touched = true; }
      });
      if (touched) n++;
    })));
    /* 润色全部文案的连续性设定（存在短片上）：「人物 @旧名：…」那一行一起换，下次润色才按新名写。 */
    ((projects) || []).forEach(p => {
      if (!p || typeof p.polishBible !== 'string' || p.polishBible.indexOf(oldName) < 0) return;
      const nb = p.polishBible.replace(re, () => '@' + newName);
      if (nb !== p.polishBible) { p.polishBible = nb; n++; }
    });
    return n;
  }

  return { renameShotRefs };
}
