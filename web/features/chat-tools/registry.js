/* 助手工具目录 · 动作注册表装配，门面装配见 ../chat-tools.js。 */
export function createChatToolsRegistry(S) {
  const { ACTS, TOOLS, TOOL_INPUT, TOOL_ROUTE, actMeta, cap } = S;
  let actionReg = null;
  let actionRegReady = null;
  let actionRegErr = '';
  /* 动作目录没装成时的出路：**fail-closed**。
     以前这里退回直接调 `ACTS[name].check` / `.run`，看着像「功能照常」，其实那一趟绕过了
     planToken（一次性、10 分钟过期）、幂等键、同一个 busyKey 的串行锁与超时可中断 ——
     同一张卡片能被点两次、两条付费任务互不知道对方在跑，那正是注册表这层外壳存在的理由。
     只读查询（TOOLS）本来就没有这些守卫，它那条 check 恒真，退回直接执行与走注册表等价，仍然放行。 */
  function regClosed() {
    return '动作目录没能装载（' + (actionRegErr || '未知原因') + '）：写动作不许绕过校验与确认直接执行，这一条已拒绝。'
      + '刷新页面重试，或由用户自己在页面上做这一件事。';
  }
  /* 注册表条目由这两枚现拼：手写动作与声明生成的动作共用同一副外壳
     （planToken / 幂等 / 串行 / 撤销标记都在这一层，动作本体不各写一套）。 */
  function actDefOf(id, d) {
    /* 缺登记当场抛错，不再 `|| 'read'` 兜底：默认成只读会让一条花钱的动作
       既不标 irreversible、也不画撤销、cost 的 cancel 还不声明 —— 出事时没人知道它扣了费。
       抛错由装载那一步的 catch 接住：整份目录都不交出来（半份目录比没有目录更坏），
       而目录没装成时写动作是 fail-closed 的（见 regClosed）。
       route 同样必须显式登记：漏了它「按当前页过滤」就悄悄失效（见 ACTION_META 那段）。 */
    const meta = actMeta(id);
    const effect = meta.effect;
    if (!effect) throw new Error('动作 ' + id + ' 没在 ACTION_META 里登记效果（read / ui / write / cost）');
    if (!meta.route) throw new Error('动作 ' + id + ' 没在 ACTION_META 里登记 route（全站动作写 \'*\'）—— 漏了它按页过滤会悄悄失效');
    const def = {
      id, title: d.title || id, summary: d.doc || '', effect,
      domain: 'chat', input: TOOL_INPUT[id] || { type: 'object' },
      route: meta.route, timeoutMs: 0,
      check: async input => {
        const r = typeof d.check === 'function' ? await d.check(input) : { ok: true };
        if (!r) return { ok: true };
        if (r.err) return { ok: false, reason: r.err };
        return { ok: true, plan: r };
      },
      run: async (input, ctx) => {
        try { return await d.run(input, ctx && ctx.pin, ctx && ctx.card); }
        catch (e) {
          /* 注册表会把抛错吞成 {ok:false, reason}；「结果未知」那一道判据（Api.maybeSubmitted）
             读的是异常本身，所以把原异常一起交回去，由卡片那一层重抛再分类。 */
          return { ok: false, reason: errText(e), thrown: e };
        }
      },
    };
    if (effect === 'cost') def.cancel = false;
    /* undo 挂在「这条动作往文档里写了东西」上，不挂在 effect 标签上：能退的写动作就得把
       退法给到卡片。undo_edit 本身就是「撤销」：桥里只暴露 select/cut/set/undo，
       没有「撤销这次撤销」的入口，所以它和别的退不掉的写动作一样标 irreversible —— 卡片上不画假按钮。
       以前这一句要求「除 undo_edit 外」才标 irreversible，而退法表里也没有 undo_edit，
       于是 register 当场拒掉它，它后面那七个动作一个都没进目录（助手只会说「没有这个动作」）。 */
    if (meta.undo) def.undo = meta.undo;
    else if (effect === 'write') def.irreversible = true;
    return def;
  }
  function toolDefOf(id, d) {
    return {
      id, title: d.title || id, summary: d.doc || '', effect: 'read', domain: 'chat',
      input: TOOL_INPUT[id] || { type: 'object' }, route: TOOL_ROUTE[id] || '*', timeoutMs: 0,
      check: async () => ({ ok: true }),
      run: async (input, ctx) => d.run(input || {}, ctx),
    };
  }
  function registerActions(reg) {
    for (const [id, d] of Object.entries(ACTS)) {
      if (!d || typeof d.run !== 'function') continue;
      reg.register(actDefOf(id, d));
    }
    /* 只读查询也进同一份目录：模型看到的清单从注册表按 route+chat 过滤，
       不再由提示词另抄一份；CALL 仍直接执行 runNow 语义（不经 planToken）。 */
    for (const [id, d] of Object.entries(TOOLS)) {
      if (!d || typeof d.run !== 'function') continue;
      reg.register(toolDefOf(id, d));
    }
  }
  try {
    /* 先注册满，再交出引用：注册到一半抛错时目录里只剩前面那几条，助手会「认得这个名字，但没这个动作」，
       而界面上一切正常 —— 半份目录比没有目录更坏。装失败就整份不要（actionReg 留 null），
       写动作从此 fail-closed（见 regClosed），只读查询照旧，原因留给 doctor 那一项说出来。 */
    actionRegReady = import('/web/core/actions.js').then(m => {
      const reg = m.createActionRegistry({});
      registerActions(reg);
      actionReg = reg;
      return reg;
    }).catch(e => { actionReg = null; actionRegErr = cap(errText(e), 200); return null; });
  } catch (e) { actionRegReady = Promise.resolve(null); }
  return { get actionReg() { return actionReg; }, set actionReg(v) { actionReg = v; }, get actionRegReady() { return actionRegReady; }, set actionRegReady(v) { actionRegReady = v; }, get actionRegErr() { return actionRegErr; }, set actionRegErr(v) { actionRegErr = v; }, regClosed, actDefOf, toolDefOf, registerActions };
}
