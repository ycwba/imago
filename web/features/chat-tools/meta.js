/* 助手工具目录 · 工具作用域与参数形状表，门面装配见 ../chat-tools.js。 */
export function createChatToolsMeta(S) {
  const { ACTS, APPLY_MAX, EF, TOOLS } = S;
  const DIRECTOR = 'director.html';
  const TOOL_ROUTE = {
    timeline_get: DIRECTOR, timeline_history: DIRECTOR, shot_models: DIRECTOR,
    subtitle_list: DIRECTOR, subtitle_export_srt: DIRECTOR,
    media_info: DIRECTOR, media_frames: DIRECTOR, media_transcription: DIRECTOR,
    export_status: DIRECTOR, export_list: DIRECTOR,
  };
  /* 每个查询结果喂回模型的字数档位：大列表短、单文件 / 逐行明细长（没声明的一律走默认 7000）。
     声明与工具名放在同一处，运行处只认 toolCap(id)，不再一刀切。 */
  const TOOL_CAP = {
    overview: 3000, history: 2000, tasks: 2000, assets_usage: 4000,
    subtitle_list: 20000, media_transcription: 20000, export_list: 2000,
    read_file: 20000, tool_result_read: 20000,
  };
  const toolCap = id => TOOL_CAP[id] || 0;
  /* 写动作的**策略**只在这一张表里说三件事：花不花钱（effect）、在哪一页出现（route）、怎么退（undo）。
     以前这三项摊在 ACT_ROUTE / ACTION_EFFECT / ACTION_UNDO 三张表里，新增一条动作要四处各补一行，
     而漏哪一处都不报错，全是静默坏：
       · 漏 route → 旧代码读 `ACTS[k].route`（字面量里根本没这个字段）永远是 undefined，
         「按当前页过滤」从来没生效过 —— 模型在设置页也看得见 select_take；
       · 漏 effect → 旧写法 `|| 'read'` 把一条花钱的动作当只读：卡片不标 irreversible、不画撤销、
         cost 的 cancel 也不声明，出事时没人知道它扣了费；
       · 漏 undo → write 动作被标成 irreversible，明明退得掉却说退不掉。
     现在 route 与 effect 缺任一项就在 registerActions 当场抛（整份目录不交出来，写动作 fail-closed，
     见 regClosed）；undo 不给是**有意声明**「这一条真退不掉」，不是遗漏。 */
  const ACTION_META = {
    generate: { effect: 'cost', route: '*' },
    set_setting: { effect: 'write', route: '*' },
    fill: { effect: 'ui', route: '*' },
    click: { effect: 'ui', route: '*' },
    select_take: { effect: 'write', route: DIRECTOR, undo: 'undo_edit' },
    configure_shot: { effect: 'write', route: DIRECTOR, undo: 'undo_edit' },
    configure_shots: { effect: 'write', route: DIRECTOR, undo: 'undo_edit' },
    cut_timeline: { effect: 'write', route: DIRECTOR, undo: 'undo_edit' },
    set_clip: { effect: 'write', route: DIRECTOR, undo: 'undo_edit' },
    undo_edit: { effect: 'write', route: DIRECTOR },
    timeline_apply: { effect: 'write', route: DIRECTOR, undo: 'undo_edit' },
    subtitle_update: { effect: 'write', route: DIRECTOR, undo: 'undo_edit' },
    subtitle_resegment: { effect: 'write', route: DIRECTOR, undo: 'undo_edit' },
    subtitle_import_srt: { effect: 'write', route: DIRECTOR, undo: 'undo_edit' },
    media_transcribe: { effect: 'cost', route: DIRECTOR },
    /* 导出与存资产库是往盘上/资产库里做加法，退不掉就说退不掉（不给 undo → 卡片标 irreversible） */
    export_start: { effect: 'write', route: DIRECTOR },
    export_save_to_assets: { effect: 'write', route: DIRECTOR },
    save_char: { effect: 'write', route: 'chars.html' },
    remove_char: { effect: 'write', route: 'chars.html' },
  };
  const actMeta = id => ACTION_META[id] || {};
  const actRoute = id => actMeta(id).route || '*';
  const actUndo = id => actMeta(id).undo || '';
  const TOOL_INPUT = {
    skill: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' } } },
    history: { type: 'object', properties: { remote: { type: 'boolean' }, scope: { type: 'string' }, limit: { type: 'integer', min: 1, max: 100 } } },
    model: { type: 'object', properties: { provider: { type: 'string' }, id: { type: 'string' } } },
    go: { type: 'object', properties: { page: { type: 'string' } } },
    read_file: { type: 'object', properties: { index: { type: 'integer', min: 0, max: 19 }, chars: { type: 'integer', min: 100, max: 20000 } } },
    tool_result_read: { type: 'object', properties: {
      resultId: { type: 'string' }, offset: { type: 'integer', min: 0 }, limit: { type: 'integer', min: 200, max: 12000 }, search: { type: 'string' } } },
    web_search: { type: 'object', properties: {
      query: { type: 'string' }, limit: { type: 'integer', min: 1, max: 10 },
      site: { type: 'string' }, freshness: { type: 'string', enum: ['day', 'week', 'month', 'year'] } } },
    web_read: { type: 'object', properties: { url: { type: 'string' }, maxChars: { type: 'integer', min: 500, max: 20000 } } },
    subtitle_list: { type: 'object', properties: { id: { type: 'string' }, voiceId: { type: 'string' } } },
    subtitle_export_srt: { type: 'object', properties: {} },
    media_info: { type: 'object', properties: { assetId: { type: 'string' }, src: { type: 'string' }, shot: { type: 'integer', min: 1 }, take: { type: 'integer', min: 1 }, shotId: { type: 'string' } } },
    media_frames: { type: 'object', properties: { assetId: { type: 'string' }, src: { type: 'string' },
      shot: { type: 'integer', min: 1 }, take: { type: 'integer', min: 1 }, shotId: { type: 'string' },
      times: { type: 'array', items: { type: 'number' }, maxItems: 8 }, count: { type: 'integer', min: 1, max: 8 } } },
    media_transcription: { type: 'object', properties: { jobId: { type: 'string' } } },
    export_status: { type: 'object', properties: { jobId: { type: 'string' } } },
    export_list: { type: 'object', properties: { limit: { type: 'integer', min: 1, max: 50 } } },
    asset_open: { type: 'object', properties: {
      index: { type: 'integer', min: 0, max: 19 }, id: { type: 'string' },
      url: { type: 'string' }, ask: { type: 'string' } } },
    task_detail: { type: 'object', properties: {
      taskId: { type: 'string' }, assetId: { type: 'string' }, provider: { type: 'string' },
      ids: { type: 'array', items: { type: 'string' }, maxItems: 8 } } },
  };
  /* 工具清单按页面过滤：'*' 全站，其余只在那一页出现。 */
  function toolVisible(id, route) {
    const r = TOOL_ROUTE[id] || '*';
    return r === '*' || !route || r === route;
  }
  const visibleTools = route => Object.keys(TOOLS).filter(k => toolVisible(k, route));
  /* 动作的作用域只有一份：ACTION_META 的 route（见下面那张策略表）。
     以前这里读 `ACTS[k].route` —— 字面量里根本没这个字段，永远是 undefined，
     于是「按当前页过滤」从来没生效过，模型在设置页也看得见 select_take。 */
  const visibleActs = route => Object.keys(ACTS).filter(k => {
    const r = actRoute(k);
    return r === '*' || !route || r === route;
  });
  /* 写动作的参数形状：`operationId` **不放进 schema** ——
     它由助手在画卡片那一刻生成补上（见 stampWrite）。
     让模型填这个 id，结果只有两种：抄上一轮的旧值（每次都是「同一意图」），或编一个（当场被拒）。 */
  const SHOTREF = { shot: { type: 'integer', min: 1 }, shotId: { type: 'string' },
    take: { type: 'integer', min: 1 }, candId: { type: 'string' }, scene: { type: 'integer', min: 1 } };
  const SUBENTRY = { type: 'object', properties: {
    text: { type: 'string' }, start: { type: 'number', min: 0 }, end: { type: 'number', min: 0.1 },
    position: { type: 'string', enum: ['top', 'middle', 'bottom'] } } };
  Object.assign(TOOL_INPUT, {
    select_take: { type: 'object', properties: SHOTREF },
    /* `params` 是**开放对象**：键来自 `shot_models` 当前型号那一行，代码里不枚举固定键 ——
       平台声明了一格新配置，这里什么都不用改。 */
    configure_shot: { type: 'object', properties: Object.assign({}, SHOTREF, {
      model: { type: 'string' }, duration: { type: 'number', min: 1 },
      params: { type: 'object', additionalProperties: true },
    }) },
    configure_shots: { type: 'object', properties: {
      scope: { type: 'string', enum: ['all', 'listed'] },
      shots: { type: 'array', items: { type: 'object' } },
      model: { type: 'string' }, duration: { type: 'number', min: 1 },
      params: { type: 'object', additionalProperties: true },
      overrides: { type: 'array', items: { type: 'object' } },
    } },
    cut_timeline: { type: 'object', properties: {
      way: { type: 'string', enum: ['split', 'left', 'right', 'remove', 'duplicate', 'merge'] },
      id: { type: 'string' }, at: { type: 'number', min: 0 }, index: { type: 'integer', min: 1 } } },
    set_clip: { type: 'object', properties: {
      kind: { type: 'string', enum: ['clip', 'voice', 'subtitle'] }, id: { type: 'string' },
      speed: { type: 'number', min: 0.25, max: 4 }, volume: { type: 'number', min: 0, max: 4 },
      muted: { type: 'boolean' }, lane: { type: 'integer', min: 0 },
      start: { type: 'number', min: 0 }, end: { type: 'number', min: 0 },
      srcStart: { type: 'number', min: 0 }, srcEnd: { type: 'number', min: 0 },
      slip: { type: 'number' }, roll: { type: 'number' }, slide: { type: 'number' },
      moveTo: { type: 'number', min: 0 },
      transition: { type: 'object' }, fadeIn: { type: 'number', min: 0 }, fadeOut: { type: 'number', min: 0 } } },
    undo_edit: { type: 'object', properties: { mode: { type: 'string', enum: ['undo', 'redo'] }, steps: { type: 'integer', min: 1, max: 5 } } },
    timeline_apply: { type: 'object', properties: { ops: { type: 'array', minItems: 1, maxItems: APPLY_MAX } }, required: ['ops'] },
    subtitle_update: { type: 'object', properties: {
      id: { type: 'string' }, text: { type: 'string' },
      start: { type: 'number', min: 0 }, end: { type: 'number', min: 0 },
      position: { type: 'string', enum: ['top', 'middle', 'bottom'] }, highlight: { type: 'boolean' },
      remove: { type: 'boolean' },
      entries: { type: 'array', items: SUBENTRY }, regenerate: { type: 'boolean' } } },
    subtitle_resegment: { type: 'object', properties: { maxChars: { type: 'integer', min: 1, max: 500 } }, required: ['maxChars'] },
    subtitle_import_srt: { type: 'object', properties: { text: { type: 'string' }, assetId: { type: 'string' } } },
    media_transcribe: { type: 'object', properties: Object.assign({ language: { type: 'string' },
      route: { type: 'string', enum: ['auto', 'browser', 'local', 'service'] }, assetId: { type: 'string' }, src: { type: 'string' } }, SHOTREF) },
    export_start: { type: 'object', properties: {
      format: { type: 'string', enum: EF.ids() } } },
    export_save_to_assets: { type: 'object', properties: { name: { type: 'string' }, title: { type: 'string' } }, required: ['name'] },
  });

  /* 动作统一登记到 `web/core/actions.js`：确认卡片走 planToken（一次性、10 分钟过期），
     同一个 busyKey 串行，超时可中断。之前卡片直接调 ACTS[name].run —— 同一条卡片能被点两次、
     两个任务互不知道对方在跑，全靠各动作自己写守卫。注册表不改变动作本身，只加一层外壳。 */
  return { DIRECTOR, TOOL_ROUTE, TOOL_CAP, toolCap, ACTION_META, actMeta, actRoute, actUndo, TOOL_INPUT, toolVisible, visibleTools, visibleActs, SHOTREF, SUBENTRY };
}
