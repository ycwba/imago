/* 文字 AI · 余额解析与密钥验证（挂到 TextAI 上），门面装配见 ../text-ai.js。 */
export function createTextAiBalance() {
/* ============================================================================
   TextAI 余额（不再折算金额：文字 AI 只记录 tokens 用量，展示见「用量与余额」页）
   ========================================================================== */
/* 各平台余额响应的**解析器**（只有这里声明的能解析出数）。
   端点一律从 `prov.endpoints.credits` 读（注册表那一份声明）—— 以前这张表还各带一条 url，
   与注册表里的 credits 端点是同一件事的两份拷贝，改注册表这一份不会跟着动，
   余额卡就「读不出数」了。 */
window.TextAI.BALANCE = {
  deepseek: { parse: d => {
    const b = (Array.isArray(d && d.balance_infos) ? d.balance_infos[0] : null) || null;
    /* 读不到余额字段就是「没验成」，不是「余额 0 且密钥可用」—— 空对象折成 ok:true 会让
       设置页把一把只能查余额却查不出数的钥匙报成可用。 */
    if (!b || b.total_balance == null) return { ok: false };
    return { ok: true, currency: b.currency || 'CNY', amount: Number(b.total_balance || 0),
      extra: `充值 ${b.topped_up_balance ?? '—'} · 赠送 ${b.granted_balance ?? '—'}`, available: d.is_available !== false };
  } },
  moonshot: { parse: d => {
    const b = (d && d.data) || null;
    if (!b || b.available_balance == null) return { ok: false };
    const amount = Number(b.available_balance ?? 0);
    return { ok: true, currency: 'CNY', amount, extra: `现金 ${b.cash_balance ?? '—'} · 代金券 ${b.voucher_balance ?? '—'}`, available: true };
  } },
  siliconflow: { parse: d => {
    const b = (d && d.data) || null;
    const raw = b ? (b.totalBalance ?? b.balance) : null;
    if (raw == null) return { ok: false };
    const amount = Number(raw || 0);
    return { ok: true, currency: 'CNY', amount, extra: b.chargeBalance != null ? `充值余额 ${b.chargeBalance}` : '', available: true };
  } },
  /* OpenRouter 的 /credits 只认**管理密钥**，普通 API key 会回 403 —— 那是正常的，
     页面会照实显示原因。侧栏余额卡不画它（那边只有 micros / 积分两种解析形状，硬套会显示成 ¥0.00）。 */
  openrouter: { parse: d => {
    const b = (d && d.data) || null;
    if (!b || b.total_credits == null) return { ok: false };
    const total = Number(b.total_credits ?? 0), used = Number(b.total_usage ?? 0);
    return { ok: true, currency: 'USD', amount: Math.max(0, total - used),
      extra: `充值 $${total.toFixed(2)} · 已用 $${used.toFixed(2)}`, available: true };
  } },
};
/* 查询某文字 AI 平台的余额（未声明接口的返回 {ok:false, reason}）
   带出 status：鉴权类判定要用它（401 = 密钥无效；403 = 密钥有效但权限不够，例如 OpenRouter 只让管理密钥查余额）。 */
window.TextAI.fetchBalance = async function (REG, prov) {
  const kid = this.keyId(prov);
  const spec = this.BALANCE[kid];
  const ep = prov && prov.endpoints && prov.endpoints.credits;
  if (!spec || !ep) return { ok: false, unsupported: true, reason: '该平台没有公开的余额查询接口' };
  try {
    const r = await netFetch(prov.relay + ep, { headers: this._headers(prov), timeout: 15000 });
    const { d, plain } = await respBody(r);
    if (!r.ok) {
      /* 与非 2xx 的别处同一份文案口径（Api.errorMessage：JSON 用它的 error.message，
         不是 JSON 就用正文里那句真原因），别再退回一句没有主语的 HTTP 502。 */
      const reason = window.Api.errorMessage(d, r.status, plain);
      return { ok: false, status: r.status, reason: reason + this.authHint(prov, r.status, reason) };
    }
    const out = spec.parse(d);
    return out.ok ? out : { ok: false, status: r.status, reason: '返回格式不符' };
  } catch (e) { return { ok: false, reason: e.message }; }
};

/* 验证「这把密钥到底能不能用」——不花钱的那种判法。
   为什么需要它：OpenRouter 的 `GET /models` 是**公开**的（不鉴权也能拉到全量型号），
   所以「获取模型列表成功」完全不能证明密钥有效，等真正润色时才炸出一句
   "Authentication Fails, Your api key: ****xxxx is invalid"，很容易以为是别的地方配错了。
   判据用余额接口的状态码（免费、不计费）：
     200 → 密钥有效（顺带报余额）
     401 → 密钥无效
     403 → 密钥有效但这个接口要更高权限（OpenRouter 的 /credits 只认管理密钥）→ 当作「有效」
     无接口 / 其它 → unknown，让用户点「测试」发一条消息来验
   返回 { state, text }，设置页直接显示。 */
window.TextAI.verifyKey = async function (REG, prov) {
  const p = prov || this.prov(REG);
  if (!p) return { state: 'unknown', text: '注册表里没有可用的文字 AI 供应商' };
  const r = await this.fetchBalance(REG, p);
  if (r.ok) return { state: 'ok', text: '✓ 密钥可用（余额 ' + (r.currency || '') + (Number(r.amount) || 0).toFixed(2) + (r.extra ? ' · ' + r.extra : '') + '）' };
  if (r.status === 401) return { state: 'invalid', text: '✗ 密钥无效：上游 401 拒绝了这把钥匙（' + this.who(p) + '）' };
  if (r.status === 403) return { state: 'ok', text: '✓ 密钥可用（余额接口要更高权限，普通密钥 403 属正常；余额看 ' + (p.site || '平台后台') + '）' };
  if (r.unsupported) return { state: 'unknown', text: '这个平台没有免费的余额接口，验不了密钥：点「测试」发一条消息来验（会消耗一点额度）' };
  return { state: 'unknown', text: '没验成：' + (r.reason || '未知原因') + '　（' + this.who(p) + '）' };
};
}
