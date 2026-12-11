/* ===== 一模路通 · 产品主页交互 =====
   全部为浏览器内本地逻辑：面板示意、路由推演、渠道筛选、安装命令切换。不发任何网络请求。 */
import { LOGOS } from './icons.js'

(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  /* ---------------- 数据（演示用示例，非真实账号/上游状态） ---------------- */

  const GROUPS = [
    {
      title: '免密渠道',
      hint: '不用账号，直接列出并调用免费模型',
      items: [
        ['kilo', 'Kilo', '免 key 免费池'],
        ['opencode', 'OpenCode Zen', '免费模型池 · 多槽轮换'],
      ],
    },
    {
      title: '内置免费渠道',
      hint: '注册并填入你的 apiKey，即可调用目录里的免费模型',
      items: [
        ['amd', 'AMD', '12 个免费模型'], ['openrouter', 'OpenRouter', '16 个免费模型'],
        ['sensenova', 'SenseNova', '8 个免费模型'], ['modelscope', 'ModelScope', '18 个模型'],
        ['nvidia', 'NVIDIA', '6 个模型'], ['intern-ai', 'intern-ai', '13 个模型'],
        ['agnes-cn', 'Agnes-CN', '10 个模型'], ['agnes-com', 'Agnes-COM', '10 个模型'],
        ['longcat', 'LongCat', '3 个模型'], ['dots-ai', 'Dots', '1 个模型'],
      ],
    },
    {
      title: '内置转发渠道',
      hint: '登录你自己的账号：扫码 / 设备码 / 粘贴令牌',
      items: [
        ['trae', 'TRAE', '字节'], ['cline', 'Cline', '编辑器 Agent'],
        ['workbuddy-cn', 'WorkBuddy', '国内版'], ['workbuddy-ai', 'WorkBuddy', '国际版'],
        ['qoder', 'Qoder', '国际版'], ['qodercn', 'Qoder CN', '国内版'],
        ['raccoon', 'Raccoon', '商汤'], ['minimax', 'MiniMax Code', 'MiniMax'],
        ['lobsterai', 'LobsterAI', '有道'], ['gemini', 'Gemini Code Assist', 'Google'],
        ['loomy', 'Loomy', '讯飞'], ['kimi', 'Kimi', '月之暗面'],
        ['comate', 'Comate', '百度'], ['mimo', 'MiMo', '小米'],
        ['codearts', 'CodeArts Agent', '华为云'], ['zcode', 'ZCode', '中国'],
        ['zcode-global', 'ZCode', '全球'], ['freebuff', 'Freebuff', '额度池'],
        ['tabbit', 'Tabbit', '美团'], ['doubaowork', '豆包工作', '字节'],
        ['miaoshou', '妙手', '美团'], ['joycode', 'JoyCode', '京东'],
        ['codebuff', 'CodeBuddy', '腾讯'],
      ],
    },
  ]

  const CHANNEL_TOTAL = GROUPS.reduce((n, g) => n + g.items.length, 0);

  const SCENES = {
    agent: {
      title: '编码 Agent 发起多轮长任务',
      group: 'free-long',
      entry: ['收到 POST /v1/chat/completions', 'model: "free-long"（模型组名，不是具体模型）'],
      pick: ['解析模型组', '组内 3 个免费渠道按轮询指针排队，先试 <code>AMD · DeepSeek-V4-Flash</code>'],
      first: ['首个免费渠道接单', '命中你的第二个 apiKey 槽，<code>stream</code> 开始返回'],
      tail: ['续写完成', '剩余工具调用轮次跑完，<code>finish_reason: stop</code>'],
      verdict: '上下文没有重建，Agent 侧感觉不到切换。',
    },
    chat: {
      title: '普通问答补全',
      group: 'quick',
      entry: ['收到 POST /v1/chat/completions', 'model: "quick"'],
      pick: ['解析模型组', '2 个可用成员，额度耗尽的 1 个已被跳过'],
      first: ['首个免费渠道接单', '<code>SenseNova · kimi-k3</code> 直接返回，无转移'],
      tail: ['流式返回', '整段回复完成，本次未触发切换'],
      verdict: '组内第一个成员就正常，一次命中。',
    },
    list: {
      title: '客户端启动时拉模型清单',
      group: '—',
      entry: ['收到 GET /v1/models', '客户端在初始化模型选择器'],
      pick: ['本机聚合', '汇总已启用渠道的模型 id 与全部模型组别名'],
      first: ['无需上游请求', '清单来自本机缓存与内置元数据'],
      tail: ['返回 200', 'IDE / CLI 的模型下拉里出现组别名'],
      verdict: '这个接口在本机聚合，不经过渠道转发。',
    },
  };

  const FAULTS = {
    none: null,
    '429': {
      kind: 'fail', head: '第 4 轮被限流', detail: '上游返回 <code>429 too_many_requests</code>',
      swKind: 'switch', swHead: '故障转移', swDetail: '组内指针后移，改用 <code>SenseNova · glm-5.2</code>',
      okHead: '下一个渠道续写', verdict: '换的是渠道，不是 key——限流按渠道计。',
    },
    quota: {
      kind: 'fail', head: '免费额度用光', detail: '该渠道今日免费额度耗尽，标记为不可用',
      swKind: 'switch', swHead: '跳过并重排', swDetail: '落到 <code>OpenRouter · ERNIE-5.5-Flash</code>',
      okHead: '下一个渠道续写', verdict: '额度耗尽的渠道会被暂时跳过，签到或次日重置后自动回到池里。',
    },
    expire: {
      kind: 'fail', head: 'apiKey 失效', detail: '当前 key 槽鉴权失败，这一槽不可用',
      swKind: 'switch', swHead: '换 key 槽重试', swDetail: '同渠道按槽轮换，改用第二个 apiKey 槽',
      okHead: '同渠道续写', verdict: '鉴权失败优先换 key 槽，不换渠道，模型行为保持一致。',
    },
    timeout: {
      kind: 'fail', head: '首字超时', detail: '等待超过阈值，本次请求中断',
      swKind: 'switch', swHead: '超时转移', swDetail: '重试组内下一个渠道；整组都失败则把上游错误原样返回',
      okHead: '下一个渠道返回', verdict: '超时不会静默吞掉——全部失败时你会看到真实错误码。',
    },
  };

  /* ---------------- 步骤渲染 ---------------- */

  function step({ kind, head, detail, ms }) {
    const li = document.createElement('li');
    li.dataset.kind = kind || 'in';
    li.innerHTML =
      '<div class="st-t"><b></b>' + (ms ? '<span></span>' : '') + '</div>' +
      '<div class="st-d"></div>';
    $('b', li).textContent = head;
    if (ms) li.querySelector('.st-t span').textContent = ms;
    $('.st-d', li).innerHTML = detail || '';
    return li;
  }

  function buildSteps(sceneKey, faultKey) {
    const sc = SCENES[sceneKey] || SCENES.agent;
    const f = FAULTS[faultKey];
    const out = [
      { kind: 'in', head: sc.entry[0], detail: sc.entry[1], ms: '0ms' },
      { kind: 'select', head: sc.pick[0], detail: sc.pick[1] },
      { kind: 'call', head: sc.first[0], detail: sc.first[1], ms: sceneKey === 'list' ? '' : '310ms 首字' },
    ];
    if (sceneKey !== 'list' && f) {
      out.push({ kind: f.kind, head: f.head, detail: f.detail, ms: '1.9s' });
      out.push({ kind: f.swKind, head: f.swHead, detail: f.swDetail, ms: '120ms' });
    }
    const tailHead = sceneKey === 'list' ? sc.tail[0] : f ? f.okHead : sc.tail[0];
    out.push({ kind: 'ok', head: tailHead, detail: sc.tail[1], ms: 'done' });
    return out;
  }

  function play(list, host, done) {
    host.innerHTML = '';
    const items = list.map(s => { const li = step(s); host.appendChild(li); return li; });
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const unit = reduce ? 0 : Number(getComputedStyle(document.documentElement).getPropertyValue('--site-motion') || 1) * 260;
    items.forEach((li, i) => setTimeout(() => li.classList.add('shown'), i * unit + 40));
    if (done) setTimeout(done, items.length * unit + 60);
  }

  /* ---------------- 页头：钉住态 / 移动端菜单 / 区块高亮 ---------------- */

  const head = $('#siteHead');
  const onScroll = () => head.classList.toggle('pinned', scrollY > 12);
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  const nav = $('.nav');
  const menuBtn = $('#menuBtn');
  menuBtn.addEventListener('click', () => {
    const open = nav.classList.toggle('open');
    menuBtn.setAttribute('aria-expanded', String(open));
    menuBtn.textContent = open ? '收起' : '菜单';
  });
  nav.addEventListener('click', e => {
    if (e.target.closest('a') && nav.classList.contains('open')) {
      nav.classList.remove('open');
      menuBtn.setAttribute('aria-expanded', 'false');
      menuBtn.textContent = '菜单';
    }
  });
  addEventListener('keydown', e => {
    if (e.key === 'Escape' && nav.classList.contains('open')) menuBtn.click();
  });

  const links = $$('.nav a');
  const byId = new Map(links.map(a => [a.getAttribute('href').slice(1), a]));
  const spy = new IntersectionObserver(es => {
    es.forEach(en => {
      const a = byId.get(en.target.id);
      if (!a) return;
      if (en.isIntersecting) {
        links.forEach(l => l.removeAttribute('aria-current'));
        a.setAttribute('aria-current', 'true');
      }
    });
  }, { rootMargin: '-45% 0px -50% 0px' });
  ['features', 'cases', 'demo', 'channels', 'install', 'ai-install', 'update', 'notice', 'contact', 'faq'].forEach(id => { const el = $('#' + id); if (el) spy.observe(el); });

  /* ---------------- 面板示意：页签 + 示例请求 ---------------- */

  const MOCK = {
    overview: ['总览', '网关在线，模型组正在轮询。', [
      ['网关端口', '127.0.0.1:18682', 'on', '运行中'],
      ['管理面板', '仅监听本机回环', 'gold', '安全默认'],
      ['已启用渠道', '凭据与状态来自本机', '', '6 / 35'],
      ['模型组', 'free-long 轮询中', 'hot', '3 成员'],
    ]],
    nokey: ['免密渠道', '不用账号，直接列出并调用免费模型。', [
      ['Kilo', '免 key 免费池', 'on', '正常'],
      ['OpenCode Zen', '免费模型 · 多槽轮换', 'on', '正常'],
    ]],
    providers: ['免费渠道', '内置目录，注册并填入 apiKey 即可启用。', [
      ['AMD · DeepSeek-V4-Flash', '目录内 12 个免费模型', 'on', '正常'],
      ['SenseNova · glm-5.2', '已填入你的 apiKey', 'on', '正常'],
      ['OpenRouter · ERNIE-5.5-Flash', '目录内 16 个免费模型', 'gold', '免费池'],
      ['NVIDIA · 6 个模型', '还没有填 key', '', '待填 key'],
    ]],
    channels: ['转发渠道', '登录你自己的账号，扫码 / 设备码 / 粘贴令牌。', [
      ['TRAE · GLM 5.3', '账号池 3 个', 'on', '正常'],
      ['Cline · DeepSeek V4 Pro', '按账户余额计费', 'on', '正常'],
      ['MiMo · Kimi K3', '今日额度剩余不多', 'hot', '额度低'],
      ['Qoder CN', '尚未登录', '', '待登录'],
    ]],
    groups: ['模型组', '把可用模型编成一组，按序轮询并故障转移。', [
      ['free-long', '编码长任务', 'gold', '轮询 2/3'],
      ['quick', '日常问答', '', '轮询 1/2'],
      ['vision', '图片输入', '', '1 成员'],
    ]],
    settings: ['设置', '数据目录与桌面端、CLI 共用一份。', [
      ['数据目录', '~/.OneModelRouter/data', '', '本机'],
      ['自动签到', '每日按计划领取额度', 'on', '已开启'],
      ['升级源顺序', 'TRAE → githubusercontent → Gitee', '', '并行探测'],
    ]],
  };

  const mockTitle = $('#mockTitle');
  const mockNote = $('#mockNote');
  const mockContent = $('#mockContent');

  function renderMock(key) {
    const [t, n, rows] = MOCK[key];
    mockTitle.textContent = t;
    mockNote.textContent = n;
    const ul = document.createElement('div');
    ul.className = 'rows';
    rows.forEach(([nm, sub, cls, pill]) => {
      const d = document.createElement('div');
      d.className = 'row';
      d.innerHTML = '<span class="nm"></span><span class="pill"></span>';
      const name = $('.nm', d);
      name.textContent = nm;
      const s = document.createElement('span');
      s.className = 'sub';
      s.textContent = sub;
      name.appendChild(s);
      const p = $('.pill', d);
      p.textContent = pill;
      if (cls) p.classList.add(cls);
      ul.appendChild(d);
    });
    mockContent.replaceChildren(ul);
  }

  function activateMockTab(btn) {
    $$('.mock-side button').forEach(b => b.setAttribute('aria-selected', String(b === btn)));
    $('#pane-mock').setAttribute('aria-labelledby', btn.id);
    renderMock(btn.dataset.mock);
  }
  $$('.mock-side button').forEach(btn => btn.addEventListener('click', () => activateMockTab(btn)));

  const heroSteps = $('#heroSteps');
  $$('.seg button[data-scene]').forEach(btn => btn.addEventListener('click', () => {
    $$('.seg button[data-scene]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
    play(buildSteps(btn.dataset.scene, 'none'), heroSteps);
  }));

  /* ---------------- 路由演练 ---------------- */

  const statusEl = $('#sandboxStatus');
  const verdict = $('#verdict');
  const runSteps = $('#runSteps');

  statusEl.dataset.state = '';
  runSteps.innerHTML = '<li class="shown"><div class="st-t"><b>等待发送</b></div><div class="st-d">选好场景和要注入的故障，点「发送这次请求」。</div></li>';

  function runSandbox(scene, fault) {
    const f = FAULTS[fault];
    statusEl.textContent = '推演中…';
    statusEl.dataset.state = 'run';
    verdict.hidden = true;
    play(buildSteps(scene, fault), runSteps, () => {
      const sc = SCENES[scene];
      if (scene === 'list' && f) {
        statusEl.textContent = '清单接口不适用故障';
        statusEl.dataset.state = 'ok';
        verdict.innerHTML = '<b>GET /v1/models 在本机聚合</b>，不经过渠道转发，所以渠道级故障对它没有影响。<span class="mono">真实清单取决于你启用了哪些渠道。</span>';
        verdict.hidden = false;
        return;
      }
      statusEl.textContent = f ? '已转移并完成' : '一次命中完成';
      statusEl.dataset.state = 'ok';
      verdict.innerHTML = '<b>' + (f ? f.verdict : sc.verdict) + '</b><span class="mono">本次演示使用的模型组：' + sc.group + '</span>';
      verdict.hidden = false;
    });
  }

  $('#sandboxForm').addEventListener('submit', e => {
    e.preventDefault();
    runSandbox($('#selScene').value, $('#selFault').value);
  });

  // 进入页面自动播放默认场景
  setTimeout(() => runSandbox($('#selScene').value, $('#selFault').value), 700);

  /* ---------------- 交互演示弹窗 ---------------- */

  const dlg = $('#demoDlg');
  const dlgSteps = $('#dlgSteps');
  const dlgNote = $('#dlgNote');
  let playTimer = [];

  function stopPlay() { playTimer.forEach(clearTimeout); playTimer = []; }

  function dlgPlay() {
    stopPlay();
    dlgSteps.innerHTML = '';
    dlgNote.textContent = '播放中：一次编码请求从进入网关到完成的全过程。';
    const items = buildSteps('agent', '429');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const unit = reduce ? 0 : 520;
    items.forEach((s, i) => playTimer.push(setTimeout(() => {
      const li = step(s);
      li.classList.add('shown');
      dlgSteps.appendChild(li);
      if (i === items.length - 1) dlgNote.textContent = '结论：渠道被限流后组内下一个成员接管，Agent 侧不需要重发整段上下文。以上是本地演示数据。';
    }, i * unit)));
  }

  $('#openDemo').addEventListener('click', () => {
    if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
    dlgPlay();
  });
  $('#closeDemo').addEventListener('click', () => { stopPlay(); dlg.close ? dlg.close() : dlg.removeAttribute('open'); });
  $('#playDemo').addEventListener('click', dlgPlay);
  $('#resetDemo').addEventListener('click', () => {
    stopPlay();
    dlgSteps.innerHTML = '';
    dlgNote.textContent = '已重置，点「播放」再看一次。';
  });
  $('#dlgGo').addEventListener('click', () => { stopPlay(); dlg.close ? dlg.close() : dlg.removeAttribute('open'); });
  dlg.addEventListener('cancel', stopPlay);
  dlg.addEventListener('click', e => { if (e.target === dlg) { stopPlay(); dlg.close(); } });

  /* ---------------- 渠道筛选 ---------------- */

  const chGroups = $('#chGroups');
  const chEmpty = $('#chEmpty');
  const chCount = $('#chCount');

  function chItem([key, name, note], needle) {
    const li = document.createElement('li');
    const box = document.createElement('span');
    box.className = 'ch-nm';
    const b = document.createElement('b');
    const s = document.createElement('span');
    s.className = 'ch-org';
    s.textContent = note;
    const at = needle ? name.toLowerCase().indexOf(needle) : -1;
    if (at >= 0) {
      b.append(name.slice(0, at));
      const mk = document.createElement('mark');
      mk.textContent = name.slice(at, at + needle.length);
      b.append(mk, name.slice(at + needle.length));
    } else b.textContent = name;
    box.append(b, s);

    if (LOGOS[key]) {
      const img = document.createElement('img');
      img.className = 'ch-ic';
      img.width = 22;
      img.height = 22;
      img.alt = '';
      img.loading = 'lazy';
      img.onerror = () => img.replaceWith(letter(name));
      img.src = LOGOS[key];
      li.appendChild(img);
    } else li.appendChild(letter(name));
    li.appendChild(box);
    return li;
  }

  const letter = name => {
    const fb = document.createElement('span');
    fb.className = 'ch-fb';
    fb.setAttribute('aria-hidden', 'true');
    fb.textContent = name[0];
    return fb;
  };

  function renderChannels(q = '') {
    const needle = q.trim().toLowerCase();
    let shown = 0;
    const secs = GROUPS.map((g, i) => {
      const hits = g.items.filter(([key, name, note]) => !needle || (name + ' ' + note + ' ' + key).toLowerCase().includes(needle));
      if (!hits.length) return null;
      shown += hits.length;
      const sec = document.createElement('section');
      sec.className = 'ch-grp';
      const h = document.createElement('h3');
      const no = document.createElement('span');
      no.className = 'ch-no';
      no.textContent = String(i + 1).padStart(2, '0');
      h.append(no, g.title);
      const p = document.createElement('p');
      p.className = 'ch-hint';
      p.textContent = g.hint;
      const ul = document.createElement('ul');
      ul.className = 'ch-list';
      ul.replaceChildren(...hits.map(it => chItem(it, needle)));
      sec.append(h, p, ul);
      return sec;
    }).filter(Boolean);
    chGroups.replaceChildren(...secs);
    chEmpty.hidden = shown > 0;
    chCount.textContent = needle
      ? `匹配 ${shown} 项 / 共 ${CHANNEL_TOTAL} 项`
      : `共 ${CHANNEL_TOTAL} 项 · ${GROUPS.length} 组`;
  }
  $('#chSearch').addEventListener('input', e => renderChannels(e.target.value));

  /* ---------------- 安装方式 + 复制 ---------------- */

  const INSTALL = {
    win: {
      name: 'Windows',
      icon: '<path d="M3 5.5 10.5 4.5v6.8H3zM10.5 12.6 3 12.7v5.8l7.5-1zM11.7 4.3 21 3v8.3h-9.3zM21 12.6V21l-9.3-1.2v-7.2z"/>',
      fmt: 'NSIS 安装版，支持自动升级',
      ext: '.exe',
      lines: [
        ['一行安装脚本', 'powershell -c "irm https://one-model-router.traesite.cn/install.ps1 | iex"'],
        ['Windows 包管理', 'winget install OneModelRouter.OneModelRouter'],
      ],
      note: '也支持 arm64，安装包文件名带 -arm64。脚本会优先走 TRAE 站点，网络不好时自动回退备用源；原生安装包不可用时回退 npm 安装网页版。',
    },
    mac: {
      name: 'macOS',
      icon: '<path d="M16.4 12.7c0-2.2 1.8-3.3 1.9-3.4-1-1.5-2.6-1.7-3.2-1.7-1.4-.1-2.6.8-3.3.8-.7 0-1.7-.8-2.9-.8-1.5 0-2.9.9-3.7 2.2-1.6 2.7-.4 6.8 1.1 9 .8 1.1 1.7 2.3 2.9 2.3 1.2 0 1.6-.7 3-.7s1.8.7 3 .7 2-1.1 2.8-2.2c.9-1.3 1.2-2.5 1.2-2.6 0 0-2.3-.9-2.3-3.5zM14.3 5.6c.6-.7 1-1.7.9-2.7-.9 0-2 .6-2.6 1.3-.6.6-1 1.6-.9 2.6 1 .1 2-.5 2.6-1.2z"/>',
      fmt: 'Apple Silicon 与 Intel 通用 .dmg',
      ext: '.dmg',
      lines: [
        ['一行安装脚本', 'curl -fsSL https://one-model-router.traesite.cn/install.sh | sh'],
      ],
      note: 'Apple Silicon 与 Intel 分别有 arm64 / x64 包。当前发布链是无证书 ad-hoc 签名，首次打开如遇「无法验证开发者」，在 Finder 里右键 →「打开」一次即可。',
    },
    linux: {
      name: 'Linux',
      icon: '<path d="M12 2c-2 0-3 1.8-3 4 0 1.2.2 2 .2 3 0 .8-1.4 1.6-2 3-.5 1.2 0 2 .4 2.6-.3.5-.6 1.4-.3 2.4.3 1 1.3 1.4 2 1.4 1 0 1.7-.5 2.2-1.2.2.3.3.5.5.5s.3-.2.5-.5c.5.7 1.2 1.2 2.2 1.2.7 0 1.7-.4 2-1.4.3-1 0-1.9-.3-2.4.4-.6.9-1.4.4-2.6-.6-1.4-2-2.2-2-3 0-1 .2-1.8.2-3 0-2.2-1-4-3-4z"/>',
      fmt: '.AppImage 通用 / .deb / .rpm',
      ext: '.AppImage',
      lines: [
        ['一行安装脚本（默认装 AppImage 到 ~/.local/bin）', 'curl -fsSL https://one-model-router.traesite.cn/install.sh | sh'],
      ],
      note: 'Debian / Ubuntu 的 deb、RHEL / Fedora 的 rpm 包在卡片里直接下。AppImage 需要 libfuse2（Ubuntu 22.04+ 可加 --appimage-extract-and-run，安装脚本已处理）。',
    },
    npm: {
      name: 'npm',
      icon: '<path d="M2 6h20v2H2zm2 4h16v2H4zm2 4h12v2H6zm2 4h8v2H8z"/>',
      fmt: '无桌面壳，适合服务器 / 无 GUI',
      ext: '',
      lines: [
        ['全局安装', 'npm i -g one-model-router'],
        ['后台启动', 'omr start --detach'],
      ],
      note: '装完自动启动并打印登录地址，管理界面在浏览器 127.0.0.1:18681/admin；数据目录与桌面端共用。',
    },
  };

  const installBody = $('#installBody');
  const dlCards = $('#dlCards');

  /* ---------------- 最新版安装包 ---------------- */

  const RELEASE_FEEDS = [
    'https://gitee.com/laojiaogroup/OneModelRouter/raw/master/update/latest.json',
    'https://one-model-router.traesite.cn/latest.json',
    'https://raw.githubusercontent.com/bothua111/OneModelRouter/gh-pages/latest.json',
    'https://gh-proxy.com/https://github.com/bothua111/OneModelRouter/releases/latest/download/latest.json',
  ];
  const RELEASE_PAGE = 'https://github.com/bothua111/OneModelRouter/releases/latest';
  // GitHub API 实时源：CORS 友好（Access-Control-Allow-Origin: *）且永远指向最新 Release，
  // 不依赖官网随发版重新发布；从 assets 文件名反推 platforms（命名规则与 gen-feed.cjs 一致）。
  const GITHUB_API_RELEASE = 'https://api.github.com/repos/bothua111/OneModelRouter/releases/latest';
  const ASSET_PLATFORMS = [
    [/^OneModelRouter-Setup-(\d+\.\d+\.\d+)-x64\.exe$/, 'windows-x64', 'x64'],
    [/^OneModelRouter-Setup-(\d+\.\d+\.\d+)-arm64\.exe$/, 'windows-arm64', 'arm64'],
    [/^OneModelRouter-(\d+\.\d+\.\d+)-arm64\.dmg$/, 'macos-arm64', 'arm64'],
    [/^OneModelRouter-(\d+\.\d+\.\d+)-arm64\.zip$/, 'macos-arm64-zip', 'arm64'],
    [/^OneModelRouter-(\d+\.\d+\.\d+)-x64\.dmg$/, 'macos-x64', 'x64'],
    [/^OneModelRouter-(\d+\.\d+\.\d+)-x64\.zip$/, 'macos-x64-zip', 'x64'],
    [/^OneModelRouter-(\d+\.\d+\.\d+)-x86_64\.AppImage$/, 'linux-appimage-x64', 'x64'],
    [/^OneModelRouter-(\d+\.\d+\.\d+)-arm64\.AppImage$/, 'linux-appimage-arm64', 'arm64'],
    [/^OneModelRouter-(\d+\.\d+\.\d+)-amd64\.deb$/, 'linux-deb-x64', 'x64'],
    [/^OneModelRouter-(\d+\.\d+\.\d+)-arm64\.deb$/, 'linux-deb-arm64', 'arm64'],
    [/^OneModelRouter-(\d+\.\d+\.\d+)-x86_64\.rpm$/, 'linux-rpm-x64', 'x64'],
  ];

  function feedFromGitHubApi(j) {
    if (!j || !j.tag_name || !Array.isArray(j.assets)) return null;
    const version = String(j.tag_name).replace(/^v/, '');
    const platforms = {};
    for (const a of j.assets) {
      for (const [re, key, arch] of ASSET_PLATFORMS) {
        const m = re.exec(a.name || '');
        if (!m || m[1] !== version) continue;
        const entry = {
          file: a.name,
          arch,
          size: a.size || 0,
          url: a.browser_download_url,
          giteeUrl: 'https://gitee.com/laojiaogroup/OneModelRouter/releases/download/stable/' + a.name,
        };
        const digest = a.digest && String(a.digest).startsWith('sha256:') ? String(a.digest).slice(7) : '';
        if (digest) entry.sha256 = digest;
        platforms[key] = entry;
        break;
      }
    }
    if (!platforms['windows-x64']) return null;
    platforms.windows = platforms['windows-x64'];
    return { version, publishedAt: j.published_at, url: j.html_url, platforms, __live: true };
  }

  let releasePromise = null;
  let activeCard = null;

  function getRelease() {
    if (!releasePromise) releasePromise = (async () => {
      // 同源快照先到先用，保证按钮立刻可用；远程源随后并行探测，若有更高版本再升级
      const local = await (async () => {
        try {
          const r = await fetch('release.json', { cache: 'no-store' });
          if (!r.ok) return null;
          const j = await r.json();
          return j && j.version && j.platforms ? { ...j, __live: false } : null;
        } catch { return null; }
      })();
      if (local) lastFeed = local;
      const fetchJson = async url => {
        try {
          const ctl = new AbortController();
          const timer = setTimeout(() => ctl.abort(), 6000);
          const r = await fetch(url, { cache: 'no-store', signal: ctl.signal });
          clearTimeout(timer);
          if (!r.ok) return null;
          return r.json();
        } catch { return null; }
      };
      const remotes = RELEASE_FEEDS.map(async url => {
        const j = await fetchJson(url);
        return j && j.version && j.platforms ? { ...j, __live: true } : null;
      });
      remotes.push(fetchJson(GITHUB_API_RELEASE).then(feedFromGitHubApi));
      Promise.all(remotes).then(list => {
        const best = list.filter(Boolean).sort((a, b) => cmpVer(b.version, a.version))[0];
        if (best && (!lastFeed || cmpVer(best.version, lastFeed.version) > 0)) {
          lastFeed = best;
          applyFeedToHero();
          if (activeCard && activeCard.isConnected) fillRelease(activeCard, best);
        }
      });
      return local || null;
    })();
    return releasePromise;
  }

  function applyFeedToHero() {
    const os = visitorOS || 'win';
    const main = pickPlatform((lastFeed && lastFeed.platforms) || {}, os);
    if (!main || !main.url) return;
    $('#dlHero').href = main.url;
    $('#dlHero').textContent = '下载最新版 ' + (INSTALL[os].ext || '');
  }

  const cmpVer = (a, b) => String(a).split('.').map(Number).reduce((n, x, i) => n + (x || 0) * Math.pow(10, 8 - 2 * i), 0);
  let lastFeed = null;

  const fmtSize = b => (b ? (b / 1048576).toFixed(1) + ' MB' : '');

  const isAppleSilicon = () => /arm|aarch64/i.test(navigator.userAgent) || /arm/i.test(navigator.platform || '');

  const pickPlatform = (P, os) => {
    if (os === 'win') return P.windows || P['windows-x64'];
    if (os === 'mac') return isAppleSilicon() ? (P['macos-arm64'] || P['macos-x64']) : (P['macos-x64'] || P['macos-arm64']);
    return P['linux-appimage-x64'] || P['linux-appimage-arm64'];
  };

  const altPlatforms = (P, os) => {
    if (os === 'win') return [['arm64 版', P['windows-arm64']]];
    if (os === 'mac') {
      const arm = P['macos-arm64'], x64 = P['macos-x64'];
      const list = [];
      if (arm) list.push(['Apple Silicon 版', arm]);
      if (x64) list.push(['Intel 版', x64]);
      return list;
    }
    if (os === 'linux') return [['arm64', P['linux-appimage-arm64']], ['.deb', P['linux-deb-x64']], ['.rpm', P['linux-rpm-x64']]];
    return [];
  };

  function detectOS() {
    const ua = navigator.userAgent;
    if (/Android/i.test(ua)) return 'linux';
    if (/Windows/i.test(ua)) return 'win';
    if (/Macintosh|Mac OS|iPhone|iPad|iPod/i.test(ua)) return 'mac';
    if (/Linux|X11|CrOS/i.test(ua)) return 'linux';
    return null;
  }
  const visitorOS = detectOS();

  function dlCard(os) {
    const it = INSTALL[os];
    const el = document.createElement('article');
    el.className = 'dl-card';
    el.setAttribute('role', 'listitem');
    el.dataset.os = os;
    el.innerHTML =
      '<span class="dl-os" aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor">' + it.icon + '</svg></span>' +
      '<div class="dl-info"><b>' + it.name + '</b><span class="dl-meta" data-meta>正在获取最新版本…</span></div>' +
      '<div class="dl-acts">' +
      '<a class="btn btn-primary btn-sm" data-primary href="' + RELEASE_PAGE + '" target="_blank" rel="noopener">前往发布页</a>' +
      '<a class="dl-alt" data-gitee target="_blank" rel="noopener" hidden>Gitee 下载</a>' +
      '<span class="dl-alts" data-alts></span>' +
      '</div>' +
      '<span class="dl-flag" data-flag hidden>推荐 · 你的系统</span>';
    return el;
  }

  async function fillRelease(card, feedOverride) {
    const os = card.dataset.os;
    const meta = card.querySelector('[data-meta]');
    const pri = card.querySelector('[data-primary]');
    const gitee = card.querySelector('[data-gitee]');
    const alts = card.querySelector('[data-alts]');
    const feed = feedOverride || await getRelease();
    if (!card.isConnected) return;
    if (!feed) { meta.textContent = '版本以发布页为准'; return; }
    const P = feed.platforms || {};
    const main = pickPlatform(P, os);
    if (!main) { meta.textContent = 'v' + feed.version; return; }
    meta.replaceChildren();
    const v = document.createElement('b');
    v.textContent = 'v' + feed.version;
    meta.append(v, ' · ' + fmtSize(main.size) + (feed.__live ? '' : ' · 快照'));
    if (main.url) { pri.href = main.url; pri.textContent = '下载最新版 ' + (INSTALL[os].ext || ''); }
    if (main.giteeUrl) { gitee.href = main.giteeUrl; gitee.hidden = false; }
    alts.replaceChildren(...altPlatforms(P, os).filter(([, info]) => info && info.url).map(([label, info]) => {
      const a = document.createElement('a');
      a.className = 'dl-alt';
      a.href = info.url;
      a.target = '_blank';
      a.rel = 'noopener';
      a.textContent = label;
      return a;
    }));
  }

  function selectOS(os) {
    $$('#installTabs button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.os === os)));
    renderInstall(os);
    const P = (lastFeed && lastFeed.platforms) || {};
    const main = pickPlatform(P, os);
    if (main && main.url) {
      $('#dlHero').href = main.url;
      $('#dlHero').textContent = '下载最新版 ' + (INSTALL[os].ext || '');
    }
  }

  function renderInstall(key) {
    // 下载包卡片只放在 Windows 页签，且只留 Windows 卡片；卡片下方补一行一键安装脚本
    if (key === 'win') {
      const card = dlCard('win');
      dlCards.replaceChildren(card);
      activeCard = card;
      fillRelease(card);
      if (visitorOS === 'win') card.querySelector('[data-flag]').hidden = false;

      const it = INSTALL.win;
      const box = document.createElement('div');
      box.className = 'step-line';
      const [cap, cmd] = it.lines[0];
      const w = document.createElement('div');
      const h = document.createElement('h4');
      h.textContent = cap;
      const pre = document.createElement('pre');
      pre.className = 'code mono';
      pre.textContent = cmd;
      const btn = document.createElement('button');
      btn.className = 'btn btn-sm btn-ghost';
      btn.type = 'button';
      btn.textContent = '复制命令';
      btn.addEventListener('click', () => copy(cmd, btn));
      w.append(h, pre, btn);
      box.appendChild(w);
      installBody.replaceChildren(box);
      return;
    }
    dlCards.replaceChildren();
    activeCard = null;

    const it = INSTALL[key];
    const box = document.createElement('div');
    box.className = 'step-line';
    it.lines.forEach(([cap, cmd]) => {
      const w = document.createElement('div');
      const h = document.createElement('h4');
      h.textContent = cap;
      const pre = document.createElement('pre');
      pre.className = 'code mono';
      pre.textContent = cmd;
      const btn = document.createElement('button');
      btn.className = 'btn btn-sm btn-ghost';
      btn.type = 'button';
      btn.textContent = '复制命令';
      btn.addEventListener('click', () => copy(cmd, btn));
      w.append(h, pre, btn);
      box.appendChild(w);
    });
    const p = document.createElement('p');
    p.className = 'sec-note';
    p.style.marginTop = 'calc(var(--site-space) * 6px)';
    p.textContent = it.note;
    box.appendChild(p);
    installBody.replaceChildren(box);
  }

  $$('#installTabs button').forEach(btn => btn.addEventListener('click', () => {
    $$('#installTabs button').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
    selectOS(btn.dataset.os);
  }));

  const hint = $('#osHint');
  if (visitorOS) {
    hint.innerHTML = '已识别你在用 <strong>' + INSTALL[visitorOS].name + '</strong>，已切到对应安装方式。';
  } else {
    hint.textContent = '没能识别你的系统，按平台切换查看对应命令。';
  }

  /* ---------------- AI 安装提示词（通用版） ---------------- */

  const GENERIC_PROMPT = [
    '请帮我在本机安装并启动「一模路通 OneModelRouter」（本地模型路由网关），每步做完告诉我结果：',
    '',
    '1. 优先用一键安装脚本（自动取最新版并校验 sha256）：',
    '   Windows：powershell -c "irm https://one-model-router.traesite.cn/install.ps1 | iex"',
    '   macOS / Linux：curl -fsSL https://one-model-router.traesite.cn/install.sh | sh',
    '2. 脚本失败再手动下载：先到 Gitee https://gitee.com/laojiaogroup/OneModelRouter/releases，没有该包再到 GitHub ' + RELEASE_PAGE + '（Windows .exe；macOS 按芯片选 arm64/x64 .dmg；Linux .AppImage 或 .deb/.rpm）。',
    '3. 启动服务，打开管理面板 http://127.0.0.1:18681/admin 确认正常；端口冲突就换端口（如 --port 19000 --admin-port 19001），启动失败把 logs 里的报错发我。',
    '',
    '只从上述官方地址下载，最后告诉我面板地址和如何添加免费渠道。',
  ].join('\n');

  const promptBox = $('#promptBox2');
  promptBox.textContent = GENERIC_PROMPT;

  $('#copyPrompt2').addEventListener('click', e => copy(promptBox.textContent, e.currentTarget));

  dlCards.replaceChildren();
  const startOS = visitorOS || 'win';
  selectOS(startOS);
  getRelease().then(feed => {
    if (!feed) return;
    applyFeedToHero();
  });
  /* ---------------- 复制 ---------------- */

  async function copy(text, btn) {
    const old = btn.textContent;
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
      document.body.appendChild(ta);
      ta.select();
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      ta.remove();
    }
    btn.textContent = ok ? '已复制' : '复制失败，请手动选中文本';
    setTimeout(() => { btn.textContent = old; }, ok ? 1600 : 2600);
  }

  $$('[data-copy-target]').forEach(btn => btn.addEventListener('click', () => {
    const src = $('#' + btn.dataset.copyTarget);
    if (src) copy(src.textContent, btn);
  }));

  $('#cfgSnip').textContent =
    'baseURL : http://127.0.0.1:18682/v1\napiKey  : ••••••••••（任意非空即可）\nmodel   : 你的模型组名，或具体模型 id';
  $('#verifyOut').textContent = 'curl http://127.0.0.1:18682/v1/models';

  /* ---------------- 首屏初始化 ---------------- */

  renderChannels();
  renderMock('overview');
  play(buildSteps('agent', 'none'), heroSteps);
})();
