/* 表单族 · PromptForm 通用表单弹窗，门面装配见 ../forms.js。 */
/* ============================================================================
   PromptForm —— 通用表单弹窗（剧本分镜 / 新建素材 共用）
   const v = await PromptForm.open({
     title, sub, okLabel,
     fields: [{ key, label, type:'textarea'|'text'|'number'|'select'|'pic'|'pics', value, placeholder, hint,
                options:[{v,t}], hidden:true, required:true }],
     // `pic` 单图：值是图片地址，挑图动作在字段定义的 pick(api) 里（api.set(key,{value:地址}) 换图）。
     // `pics` 多图：值是 [{label,src},…] 数组（隐藏 input 存 JSON），pick(api) 里追加后调
     //   api.set(key, 数组) 就地重画缩略行；values() / 确定交回的都是数组。
     // required：这一栏留空就拦住「确定」并在下方说一句。不拦的话关窗本身就是回执，
     //   用户以为存好了、实际拿到一个空标题。单行输入框按 Enter 等于点「确定」（textarea 不管 Enter，它是换行）。
     // 要在弹窗里做「选了这一项，别几项跟着改口」才传 onChange —— 公共层不认识具体语义，
     // 它只交出三个口子：读现在的值、改某一行的文字（标签 / 占位 / 说明）、藏一整行。
     // api 见下面的 parts 那一段；重画整张表单是不给的（那会把用户刚打的字清掉）。
     onChange(key, api) {},
   });   // 取消返回 null；带 hidden 的那一行不会出现在返回值里
   ========================================================================== */
(function () {
  window.PromptForm = {
    open(o) {
      return new Promise(resolve => {
        /* 同一时刻只留一张：不清理的话连点两次「拆分镜」会叠出两张 #pfDlg，
           界面里能同时看到两层，getElementById 只拿得到第一张。 */
        document.querySelectorAll('dialog#pfDlg').forEach(d => window.DialogSettle.settle(d, d.__dialogCancel));
        const dlg = document.createElement('dialog');
        dlg.id = 'pfDlg';
        dlg.className = 'ui-dlg' + (o.size === 'workflow' ? ' ui-dlg-workflow' : '');
        /* 开窗前记下触发它的那个节点：关掉之后还给它的焦点（见下面 done）。
           必须在这里记 —— 关窗那一刻 activeElement 已经是弹窗里的按钮了。 */
        const pfOpener = document.activeElement;
        /* 图片那一栏的缩略图（`type:'pic'`）：有值就画图，没值画一句「还没有图」。 */
        const pfPicHTML = v => (v
          ? '<img src="' + window.esc(window.Api && Api.mediaSrc ? Api.mediaSrc(v) : v) + '" alt="">'
          : '<span class="none">还没有图</span>');
        /* 多图栏（`type:'pics'`）：值是 [{label,src,kind},…] 数组，隐藏 input 里存它的 JSON 字符串 ——
           取数口子照旧读 .value，这里只多一道解析（坏 JSON / 缺 src 的条目丢弃，按空数组算）。
           kind 缺省按 image 画（老调用方没带 kind 的条目不受影响）。 */
        const pfPicsVal = s => {
          try { const a = JSON.parse(s); return Array.isArray(a) ? a.filter(x => x && x.src) : []; }
          catch (e) { return []; }
        };
        const pfKindOf = p => (p && (p.kind === 'video' || p.kind === 'audio')) ? p.kind : 'image';
        const pfPicsHTML = arr => ((arr || []).map((p, i) => (p && p.src
          ? `<span class="pf-picit${pfKindOf(p) !== 'image' ? ' av' : ''}" data-picview="${i}"
              title="${window.esc(p.label || '')}（点开预览）">`
            + (pfKindOf(p) === 'video'
              ? `<span class="av">${icon('film', 16)}<i>视频</i></span>`
              : pfKindOf(p) === 'audio'
                ? `<span class="av">${icon('mic', 16)}<i>音频</i></span>`
                : `<img src="${window.esc(p.src)}" alt="">`)
            + `<button type="button" class="pf-picrm" data-picrm="${i}" title="摘掉这份">${icon('close', 10)}</button></span>`
          : '')).join('') || '<span class="none">还没有素材</span>');
        /* 剪贴板里的图 → dataURL：粘贴走这一份。公共层不压缩、不认资产库，
           原样读字节 —— 与挑图那一路「取消 = 不动」同一立场，读不出来就当没贴。 */
        const pfBlobURL = file => new Promise(res => {
          const r = new FileReader();
          r.onload = () => res(String(r.result || ''));
          r.onerror = () => res('');
          r.readAsDataURL(file);
        });
        const fields = o.fields || [];
        /* 图片那一栏（type:'pic'）的动作由调用方给（见下面 data-picpick 的接线）：
           公共层不认识资产库 / 我的收藏 / 本地上传，也不该认识。 */
        const picOf = {};
        dlg.innerHTML = `<div class="pf-head"><b>${window.esc(o.title || '输入')}</b>${o.sub ? `<div class="sub">${window.esc(o.sub)}</div>` : ''}</div>
          <div class="pf-body">${fields.map((f, i) => {
            const id = 'pf_' + i;
            let ctl;
            if (f.type === 'textarea') ctl = `<textarea id="${id}" placeholder="${window.esc(f.placeholder || '')}">${window.esc(f.value || '')}</textarea>`;
            else if (f.type === 'select') ctl = `<select id="${id}">${(f.options || []).map(x => `<option value="${window.esc(x.v)}"${String(x.v) === String(f.value) ? ' selected' : ''}>${window.esc(x.t)}</option>`).join('')}</select>`;
            else if (f.type === 'pic') {
              /* 值存在一个 hidden input 里 —— `values()` 照旧读 `.value`，取数口子不必为它开特例。
                 缩略图与那颗按钮摆在一起，选完由 `api.set(key, {value})` 换图（见 set 里那一段）。 */
              picOf[id] = f;
              ctl = `<input type="hidden" id="${id}" value="${window.esc(f.value || '')}">`
                + `<div class="pf-pic"><span class="pf-pic-t" data-picbox="${id}">${pfPicHTML(f.value)}</span>`
                + `<button type="button" class="ghost mini" data-picpick="${id}">${window.esc(f.pickLabel || '挑一张')}</button></div>`;
            }
            else if (f.type === 'pics') {
              /* 多图版：同样存 hidden input（这次是 JSON 字符串），缩略行可逐张 × 摘；
                 挑图动作仍由调用方的 pick(api) 给，追加完调 `api.set(key, 数组)` 就地重画。 */
              picOf[id] = f;
              const arr0 = Array.isArray(f.value) ? f.value.filter(x => x && x.src) : pfPicsVal(f.value || '');
              ctl = `<input type="hidden" id="${id}" value="${window.esc(JSON.stringify(arr0))}">`
                + `<div class="pf-pics"><span class="pf-pics-t" data-picsbox="${id}">${pfPicsHTML(arr0)}</span>`
                + `<button type="button" class="ghost mini" data-picpick="${id}">${window.esc(f.pickLabel || '挑图')}</button></div>`;
            }
            /* 勾选框：字包在 label 里（点字即勾），值是「勾没勾」而不是一段文字。 */
            else if (f.type === 'checkbox') ctl = `<label class="pf-check-l"><input id="${id}" type="checkbox"${f.value ? ' checked' : ''}><span>${window.esc(f.label || '')}</span></label>`;
            else ctl = `<input id="${id}" type="${f.type || 'text'}" value="${window.esc(f.value == null ? '' : String(f.value))}" placeholder="${window.esc(f.placeholder || '')}">`;
            /* 勾选框那一行的字已经在 label 里 —— 外层那条标题不再画（否则字重复）。 */
            const lab = f.type === 'checkbox' ? '' : `<label for="${id}">${window.esc(f.label || '')}</label>`;
            return `<div class="pf-field${f.type === 'checkbox' ? ' pf-check' : ''}"${f.hidden ? ' hidden' : ''} data-key="${window.esc(f.key)}"${f.required ? ' data-required="1"' : ''}>${lab}${ctl}${f.hint != null ? `<div class="hint">${window.esc(f.hint)}</div>` : ''}</div>`;
          }).join('')}</div>
          <div class="pf-foot"><span class="sp"></span>
            <button type="button" class="ghost" id="pfCancel">取消</button><button type="button" class="pri" id="pfOk">${window.esc(o.okLabel || '确定')}</button></div>`;
        document.body.appendChild(dlg);
        dlg.showModal();
        /* select 字段也过公共下拉组件（原生留在 DOM 里当数据源，读取仍走 .value） */
        if (window.Dropdowns) Dropdowns.build(dlg);
        /* 「某一项变了要让别的项跟着改口」的那三个口子（`onChange`）。
           为什么不给页面一份重画整张表单的能力：重画会把用户刚打进去的字清掉。
           所以这里只交出**改文字 / 改取值 / 藏一整行**三样，哪一类给哪几句话是页面自己的语义，
           公共层不认识「角色」与「场景」。`hint != null` 才画那一行 —— 页面想「先留空、等选了再填」
           就传 `hint: ''`，不然没有节点可填。 */
        const parts = {};
        dlg.querySelectorAll('.pf-field').forEach(el => {
          /* 勾选框那一行的 label 包着输入框本体（点字即勾）—— 它不是「这一行的标题」：
             set() 改标题会把输入框一起冲掉，所以这一格留 null。 */
          parts[el.dataset.key] = { row: el, ctl: el.querySelector('textarea,input,select'),
            lab: el.querySelector('input[type="checkbox"]') ? null : el.querySelector('label'),
            hint: el.querySelector('.hint') };
        });
        const api = {
          values() {
            const out = {};
            for (const k of Object.keys(parts)) {
              const c = parts[k].ctl;
              if (!c) continue;
              const pf = picOf[c.id];
              /* 勾选框读的是勾没勾（.checked）—— .value 是那个 value 属性，与勾没勾无关。 */
              if (c.type === 'checkbox') { out[k] = c.checked ? '1' : ''; continue; }
              out[k] = (pf && pf.type === 'pics') ? pfPicsVal(c.value) : String(c.value).trim();
            }
            return out;
          },
          set(key, patch) {
            const p = parts[key];
            if (!p || !patch) return;
            /* 多图栏的简写：set(key, [{label,src},…]) 直接给数组，等价 {value: 数组} */
            const v = Array.isArray(patch) ? { value: patch } : patch;
            if ('label' in v && p.lab) p.lab.textContent = v.label;
            if ('placeholder' in v && p.ctl) p.ctl.placeholder = v.placeholder || '';
            if ('hint' in v && p.hint) p.hint.textContent = v.hint;
            if ('value' in v && p.ctl) {
              const pf = picOf[p.ctl.id];
              /* 勾选框的值是「勾没勾」：写 .checked，不动 .value。 */
              if (p.ctl.type === 'checkbox') {
                p.ctl.checked = !!v.value;
              } else if (pf && pf.type === 'pics') {
                const arr = (Array.isArray(v.value) ? v.value : []).filter(x => x && x.src);
                p.ctl.value = JSON.stringify(arr);
                const box = dlg.querySelector('[data-picsbox="' + p.ctl.id + '"]');
                if (box) box.innerHTML = pfPicsHTML(arr);
                return;
              } else {
                p.ctl.value = v.value == null ? '' : String(v.value);
                /* 程序化改完 select 必须通知公共下拉：浮层那份列表是 build 那一刻的快照，
                   不 sync 就是按钮上写着 A、真实选中的是 B（与「填完 options 要 sync」同一条）。 */
                if (p.ctl.tagName === 'SELECT' && window.Dropdowns) Dropdowns.sync(p.ctl);
                /* 图片那一栏：值变了要把缩略图一起换掉（隐藏 input 自己不会画） */
                const box = dlg.querySelector('[data-picbox="' + p.ctl.id + '"]');
                if (box) box.innerHTML = pfPicHTML(p.ctl.value);
              }
            }
            if ('hidden' in v) p.row.hidden = !!v.hidden;
          },
        };
        /* 图片那一栏那颗「挑一张」：动作完全由调用方给（公共层不认识资产库 / 收藏 / 本地上传）。
           没给 pick 的就把按钮藏掉 —— 摆一颗点了什么都不发生的按钮比不摆更糟。 */
        dlg.querySelectorAll('[data-picpick]').forEach(btn => {
          const f = picOf[btn.dataset.picpick];
          if (!f || typeof f.pick !== 'function') { btn.hidden = true; return; }
          btn.onclick = async () => {
            try { await f.pick(api); } catch (e) { Toast.err('选图失败：' + errText(e)); }
          };
        });
        /* 多图栏缩略上的 ×：从数组里摘掉那一张再 set 回去 —— 隐藏值与缩略行一起就地更新。
           点缩略本身 = 预览（公共灯箱，`view` 由调用方给；没给就不接，别摆一颗死按钮）。 */
        dlg.addEventListener('click', e => {
          const v = e.target.closest('[data-picview]');
          if (v && !e.target.closest('[data-picrm]')) {
            const box = v.closest('[data-picsbox]');
            const pf = box && picOf[box.dataset.picsbox];
            if (pf && pf.type === 'pics' && typeof pf.view === 'function') {
              const row = v.closest('.pf-field');
              const p = row && parts[row.dataset.key];
              const arr = p && p.ctl ? pfPicsVal(p.ctl.value) : [];
              const item = arr[+v.dataset.picview];
              if (item) { try { pf.view(item, arr); } catch (err) { /* 预览失败不打断输入 */ } }
              return;
            }
          }
          const b = e.target.closest('[data-picrm]');
          if (!b) return;
          const box = b.closest('[data-picsbox]');
          const pf = box && picOf[box.dataset.picsbox];
          if (!pf || pf.type !== 'pics') return;
          const row = b.closest('.pf-field');
          const p = row && parts[row.dataset.key];
          if (!p || !p.ctl) return;
          const arr = pfPicsVal(p.ctl.value);
          arr.splice(+b.dataset.picrm, 1);
          api.set(row.dataset.key, arr);
        });
        const pfKindOfFile = f => /^video\//.test(f && f.type) || /\.(mp4|mov|webm|m4v)$/i.test((f && f.name) || '') ? 'video'
          : /^audio\//.test(f && f.type) || /\.(mp3|wav|m4a|ogg|oga|flac|aac)$/i.test((f && f.name) || '') ? 'audio' : 'image';
        const PF_KIND_ZH = { image: '图片', video: '视频', audio: '音频' };
        const pfKindsOf = pf => (Array.isArray(pf.kinds) && pf.kinds.length) ? pf.kinds : ['image'];
        const picsFilesOf = (dt, pf) => {
          const kinds = new Set(pfKindsOf(pf));
          const takes = f => f && kinds.has(pfKindOfFile(f));
          const out = [];
          if (dt && dt.items && dt.items.length) {
            for (const it of dt.items) {
              if (it.kind === 'file') {
                const f = it.getAsFile();
                if (takes(f)) out.push(f);
              }
            }
          }
          if (!out.length && dt && dt.files && dt.files.length) {
            for (const f of dt.files) if (takes(f)) out.push(f);
          }
          return out;
        };
        const addPicsFiles = async (key, files) => {
          const pf = picOf[parts[key].ctl.id] || {};
          const toSrc = typeof pf.onFile === 'function' ? pf.onFile : pfBlobURL;
          const arr = pfPicsVal(parts[key].ctl.value);
          let added = 0, fail = 0;
          for (const f of files) {
            try {
              const r = await toSrc(f);
              if (!r) { fail++; continue; }
              const it = typeof r === 'string'
                ? { kind: pfKindOfFile(f), label: '粘贴的' + (PF_KIND_ZH[pfKindOfFile(f)] || '素材'), src: r }
                : r;
              arr.push(it); added++;
            } catch (e) { fail++; }
          }
          if (fail) Toast.warn(fail + ' 份素材读不出来，没带上');
          if (!added) return;
          api.set(key, arr);
          if (!fail) Toast.status('已贴入 ' + added + ' 份素材', 'ok');
        };
        const firstPicsKey = () => Object.keys(parts).find(k => {
          const c = parts[k].ctl, pf = c && picOf[c.id];
          return pf && pf.type === 'pics';
        });
        dlg.addEventListener('paste', e => {
          const key = firstPicsKey();
          if (!key) return;
          const pf = picOf[parts[key].ctl.id] || {};
          const files = picsFilesOf(e.clipboardData, pf);
          if (!files.length) return;
          e.preventDefault();
          addPicsFiles(key, files).catch(err => {
            Toast.err('贴入失败：' + errText(err));
          });
        });
        /* 拖图进弹窗与粘贴同一副落点：dragover 必须拦默认（否则 drop 不触发），
           缩略行当场亮描边告诉用户「松手就落这里」；拖走的没有图就还原。 */
        const hotBox = () => {
          const key = firstPicsKey();
          return key ? dlg.querySelector('[data-picsbox="' + parts[key].ctl.id + '"]') : null;
        };
        dlg.addEventListener('dragover', e => {
          const dt = e.dataTransfer;
          if (!dt || !Array.from(dt.types || []).includes('Files')) return;
          if (!firstPicsKey()) return;
          e.preventDefault();
          if (dt.dropEffect != null) dt.dropEffect = 'copy';
          const box = hotBox();
          if (box) box.classList.add('hot');
        });
        dlg.addEventListener('dragleave', e => {
          if (e.target && e.target.nodeType === 1 && e.target.closest && e.target.closest('.pf-pics-t')) {
            const box = hotBox(); if (box) box.classList.remove('hot');
          }
        });
        dlg.addEventListener('drop', e => {
          const box = hotBox(); if (box) box.classList.remove('hot');
          const key = firstPicsKey();
          if (!key) return;
          const pf = picOf[parts[key].ctl.id] || {};
          const files = picsFilesOf(e.dataTransfer, pf);
          if (!files.length) return;
          e.preventDefault(); e.stopPropagation();   // 表单自己收下这张图，别冒泡给外壳助手
          addPicsFiles(key, files).catch(err => {
            Toast.err('拖入失败：' + errText(err));
          });
        });
        dlg.addEventListener('dragend', () => { const box = hotBox(); if (box) box.classList.remove('hot'); });
        if (typeof o.onChange === 'function') {
          for (const k of Object.keys(parts)) {
            const c = parts[k].ctl;
            if (c) c.addEventListener('change', () => o.onChange(k, api));
          }
          /* 表单刚打开时也走一次：调用方要按**默认值**决定哪几行先露出来
             （例：新建素材时默认类型是角色，「出声」那一行要露；换到道具就收）。
             没有这一下，页面只能把所有行的初值都写死在 fields 里 ——
             而初值里那些「这一行该不该露」是互相依赖的（露/收要看别的行现在是什么值），
             写死就会出现「默认是道具却摆着出图勾选框」这种界面与行为不一致。 */
          try { o.onChange(String(Object.keys(parts)[0] || ''), api); } catch (e) {}
        }
        const done = out => {
          if (dlg.__dialogSettle && !dlg.__dialogClosing) {
            dlg.__dialogClosing = true;
            try { if (dlg.__dialogSettle(out)) return; } finally { dlg.__dialogClosing = false; }
          }
          try { dlg.close(); } catch {} dlg.remove();
          if (pfOpener && pfOpener.isConnected && typeof pfOpener.focus === 'function') { try { if (window.focusQuiet) window.focusQuiet(pfOpener); else pfOpener.focus(); } catch {} }
          resolve(out);
        };
        window.DialogSettle.arm(dlg, null, v => done(v));
        dlg.querySelector('#pfCancel').onclick = () => done(null);
        dlg.addEventListener('cancel', e => { e.preventDefault(); done(null); });
        /* 必填行留空不许「静默关闭」：关窗本身就是回执，用户以为存了，实际拿到的是一个空标题。
           藏起来的行不算必填（与下面取值同一条判据）：这一栏此刻不该存在，就不该拦着确定。 */
        dlg.querySelector('#pfOk').onclick = () => {
          const out = {};
          const miss = [];
          dlg.querySelectorAll('.pf-field').forEach(el => {
            /* 藏起来的行不算「填了」：这一类没有这一栏时，交回页面的就该是没有这一栏。
               留着它会把上一次切换时那个 select 的取值一起递出去（页面据此写字段就写错了）。 */
            if (el.hidden) return;
            const k = el.dataset.key, ctl = el.querySelector('textarea,input,select');
            const pf = picOf[ctl.id];
            /* 勾选框读 .checked（.value 是那个 value 属性，与勾没勾无关）。 */
            out[k] = ctl.type === 'checkbox' ? (ctl.checked ? '1' : '')
              : (pf && pf.type === 'pics') ? pfPicsVal(ctl.value) : ctl.value.trim();
            if (el.dataset.required && !out[k]) {
              const lab = el.querySelector('label');
              miss.push((lab && lab.textContent) || k);
            }
          });
          if (miss.length) { Toast.warn('先把「' + miss.join('」「') + '」填上'); return; }
          if (o.validate) {
            const err = o.validate(out);
            if (err) { Toast.err(err); return; }
          }
          done(out);
        };
        /* 单行输入框按 Enter = 点确定：这一类弹窗就一栏「标题」，不提交的话用户打完字只能去摸鼠标。
           textarea 不接管（Enter 是换行），隐藏的值（pic 那一栏）与勾选类也不算输入焦点。
           `isComposing` 必须判：中文输入法里 Enter 是「把候选字落进输入框」，不是「提交」。 */
        dlg.addEventListener('keydown', e => {
          if (e.key !== 'Enter' || e.isComposing || e.shiftKey) return;
          const t = e.target;
          if (!t || t.tagName !== 'INPUT') return;
          const ty = String(t.type || 'text').toLowerCase();
          if (ty === 'hidden' || ty === 'checkbox' || ty === 'radio' || ty === 'file' || ty === 'button') return;
          e.preventDefault();
          dlg.querySelector('#pfOk').click();
        });
        const first = dlg.querySelector('textarea,input,select');
        if (first) setTimeout(() => window.focusQuiet(first), 60);
      });
    },
  };
})();
