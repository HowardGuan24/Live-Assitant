const $ = (id) => document.getElementById(id),
  esc = (x) =>
    String(x ?? '').replace(
      /[&<>"']/g,
      (c) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        })[c],
    ),
  num = (x) => x.toLocaleString('zh-CN'),
  sg = (x) => (x > 0 ? '+' + num(x) : num(x)),
  pad = (x) => String(x).padStart(2, '0'),
  tm = (n, full = false) => {
    n = Math.floor(n);
    return (
      (full || n >= 3600 ? pad(Math.floor(n / 3600)) + ':' : '') +
      pad(Math.floor(n / 60) % 60) +
      ':' +
      pad(n % 60)
    );
  },
  pct = (x) => (100 * x).toFixed(1) + '%',
  sum = (rows, k) => rows.reduce((s, x) => s + x[k], 0),
  median = (a) => {
    a = [...a].sort((x, y) => x - y);
    return (a[Math.floor(a.length / 2)] + a[Math.ceil(a.length / 2) - 1]) / 2;
  };
function clock(s) {
  s = String(s ?? '')
    .trim()
    .replace(',', '.');
  if (
    !/^(?:\d+:){0,2}\d+(?:\.\d+)?$/.test(s) ||
    s
      .split(':')
      .slice(1)
      .some((i) => +i >= 60)
  )
    throw Error('无法识别相对时间「' + s + '」，请用秒数或 时:分:秒。');
  return s.split(':').reduce((x, y) => 60 * x + Number(y), 0);
}
function csv(src) {
  const sep = src.split(/\r?\n/)[0].includes('\t') ? '\t' : ',';
  let rows = [],
    row = [],
    v = '',
    q = false;
  for (let i = 0; i <= src.length; i++) {
    let c = src[i] ?? '\n';
    if (c === '"') {
      if (q && src[i + 1] === '"') {
        v += '"';
        i++;
      } else q = !q;
    } else if (!q && (c === sep || c === '\n')) {
      row.push(v.trim());
      v = '';
      if (c === '\n') {
        if (row.some(Boolean)) rows.push(row);
        row = [];
      }
    } else v += c;
  }
  if (q) throw Error('CSV 中有未闭合的引号。');
  let h = (rows.shift() || []).map((x) => x.toLowerCase());
  if (!rows.length || new Set(h).size !== h.length)
    throw Error('CSV 为空或表头重复。');
  return rows.map((r, i) => {
    if (r.length !== h.length)
      throw Error('CSV 第 ' + (i + 2) + ' 行列数与表头不一致。');
    return Object.fromEntries(r.map((x, j) => [h[j], x]));
  });
}
function metrics(s) {
  let field = (x, k, n, req = true, dec = false) => {
    if (x == null || x === '') {
      if (!req) return null;
      throw Error('第 ' + n + ' 行缺少' + k + '。');
    }
    if (
      !/^\d+(\.\d+)?$/.test(x) ||
      (!dec && !Number.isSafeInteger(+x)) ||
      +x > 1e10
    )
      throw Error(
        '第 ' +
          n +
          ' 行' +
          k +
          '格式有误，请填非负' +
          (dec ? '数字' : '整数') +
          '。',
      );
    return +x;
  };
  let rows = (Array.isArray(s) ? s : csv(s)).map((r, i) => ({
    t: clock(r.time ?? r['时间']),
    a: field(r.enter ?? r['进入人数'], '进入人数', i + 2),
    b: field(r.leave ?? r['离开人数'], '离开人数', i + 2),
    on: field(r.online ?? r['期初在线'], '期初在线', i + 2, false),
    spend: field(r.spend ?? r['投流消耗'], '投流消耗', i + 2, false, true),
  }));
  let step = rows[1]?.t;
  if (
    rows[0].t !== 0 ||
    ![30, 60].includes(step) ||
    rows.some((r, i) => r.t !== i * step)
  )
    throw Error(
      '流量表需从 00:00 开始，连续等间隔 30 秒或 60 秒，至少两行。请检查重复或缺失的时间。',
    );
  if (rows.length > 2880) throw Error('请分批导入，每批不超过 2,880 行流量。');
  for (let k of ['on', 'spend'])
    if (rows.some((x) => x[k] != null) && rows.some((x) => x[k] == null))
      throw Error('可选列请整列填写或整列留空，不能用 0 代替缺失值。');
  if (rows.some((r) => r.on != null && r.on + r.a < r.b))
    throw Error('某时段离开人数超过期初在线与进入人数之和，请核对口径。');
  return { rows, step };
}
function texts(s, kind) {
  let out = [];
  if (
    typeof s === 'string' &&
    kind === 'lines' &&
    /\d\d:\d\d[,.]\d+\s*-->/.test(s)
  ) {
    for (let block of s
      .replace(/\r/g, '')
      .trim()
      .split(/\n\s*\n/)) {
      let m = block.match(/([\d:,.]+)\s*-->\s*([\d:,.]+)[^\n]*\n([\s\S]+)/);
      if (!m) {
        if (block.startsWith('WEBVTT')) continue;
        throw Error('未能解析一段字幕，请核对 SRT 时间码。');
      }
      out.push({ t: clock(m[1]), end: clock(m[2]), text: m[3].trim() });
    }
  } else
    out = (Array.isArray(s) ? s : csv(s)).map((r) => ({
      t: clock(r.time ?? r['时间']),
      text: r.text ?? r['内容'],
      name: r.name ?? r['昵称'] ?? '观众',
    }));
  if (!out.length || out.some((r) => !r.text || r.end <= r.t))
    throw Error('话术或弹幕缺少内容，或字幕时间顺序有误。');
  return out.sort((a, b) => a.t - b.t);
}
function align(raw, step) {
  let bins = [],
    ratio = step / raw.step;
  for (let i = 0; i < raw.rows.length; i += ratio) {
    let cut = raw.rows.slice(i, i + ratio),
      { on, t, frame } = cut[0],
      a = sum(cut, 'a'),
      b = sum(cut, 'b');
    bins.push({
      t,
      frame,
      a,
      b,
      on,
      spend: cut[0].spend == null ? null : sum(cut, 'spend'),
      net: a - b,
      rate: on != null && on + a ? b / (on + a) : null,
      lines: [],
      chats: [],
      c: 0,
    });
  }
  for (let k of ['lines', 'chats'])
    for (let x of raw[k]) {
      let i = Math.floor(x.t / step);
      while (
        i < bins.length &&
        (i === Math.floor(x.t / step) || x.end > i * step)
      ) {
        bins[i][k].push(x);
        i++;
      }
    }
  bins.forEach((r) => (r.c = r.chats.length));
  return bins;
}
const themes = [
  [
    '价格公布',
    /到手|价格|售价|只要|\d+\s*[元块]|卖\d|多少钱/,
    '先演示差异，再说到手价和包含项。',
    '同款报价后 60 秒的离场占比',
  ],
  [
    '福利引导',
    /领取|领一|来领|领滤|福袋|抽奖|优惠券|福利|新手礼/,
    '保留福利入口，领完后立即演示产品。',
    '福利结束后 60 秒的离场占比',
  ],
  [
    '互动提问',
    /评论区|打个|投个票|想看|扣[一1]|打在/,
    '复用具体的二选一问题，并当场回应答案。',
    '提问后 60 秒每百人次评论数',
  ],
  [
    '操作演示',
    /演示|注水|看我|水流|粉层|对比|展示/,
    '保留近景演示，开头先说清要解决的问题。',
    '相同演示阶段的离场占比',
  ],
  [
    '购买指引',
    /链接|下单|购物车|拍下/,
    '明确商品编号和规格，再说明如何下单。',
    '同款上链接后的规格疑问条数',
  ],
  [
    '售后说明',
    /售后|保修|退货|运费/,
    '提前说明售后范围，固定一条简短答疑。',
    '售后相关重复提问数',
  ],
];
const topics = [
  ['价格', /贵|便宜|价格|多少钱|预算|\d+\s*元|优惠|券|\d{2,}.*[套包含]/],
  ['规格', /容量|大小|尺寸|包含|套装|单壶|几号|多大/],
  ['购买', /链接|下单|怎么领|怎么拍|点哪里/],
  ['售后', /售后|退货|保修|运费|发货/],
];
function topic(r) {
  return topics
    .map(([name, re]) => ({
      name,
      n: r.chats.filter((x) => re.test(x.text)).length,
    }))
    .sort((a, b) => b.n - a.n)[0];
}
function theme(r) {
  let text = r.lines.map((x) => x.text).join(' ');
  return (
    themes.find((x) => x[1].test(text)) || [
      text ? '主播讲解' : '话术缺失',
      null,
      '核对回放，选一句开场话术在下场做对照。',
      '相似时段的离场人数与进人数',
    ]
  );
}
function ranks(b, k, n = 3) {
  return b
    .filter((x) => x[k] > 0)
    .sort((x, y) => y[k] - x[k] || x.t - y.t)
    .slice(0, n);
}
const labels = { a: '进人', b: '离场', c: '互动' };
function diagnose(b, r, step) {
  let i = b.indexOf(r),
    prev = b.slice(Math.max(0, i - 300 / step), i),
    base = prev.length >= 2 ? prev : b.filter((x) => x !== r),
    bn =
      prev.length >= 2
        ? '前 ' +
          ((prev.length * step) % 60 === 0
            ? (prev.length * step) / 60 + ' 分钟'
            : prev.length * step + ' 秒')
        : '其余时段';
  let ma = median(base.map((x) => x.a)),
    mb = median(base.map((x) => x.b)),
    mc = median(base.map((x) => x.c)),
    sp = r.spend == null ? null : median(base.map((x) => x.spend));
  let [title, _, todo, measure] = theme(r),
    who = '主播',
    key = topic(r);
  let reason = '波动较小',
    signal = '先对照相邻时段，再决定是否调整讲解。';
  if (r.net < 0 && r.a < ma * 0.65 && ma - r.a > r.b - mb) {
    reason = '进人放缓';
    who = '投流';
    signal = '进人减少比离场增加更明显，先核对流量来源和投放计划。';
    todo = '核对该段投流启停和自然推荐，下场保持同款讲解不变做对照。';
    measure = '相同预算下每分钟进人量';
  } else if (r.b > mb * 1.35 && r.b > mb + 2) {
    reason = '离场增多';
    signal = '离场高于基线，需区分人群变化和讲解影响。';
    if (key.name === '价格' && key.n >= 2) {
      signal = '有观众在问价格或优惠，回看报价时是否讲清了包含项。';
      todo = '先做使用对比，再分开报单品价和套装价。';
      measure = '同款报价后 60 秒的离场占比';
    }
  } else if (r.a > ma * 1.35 && r.a > ma + 2) {
    reason = '进人增多';
    signal = '检查新客进场时，主播是否及时交代商品和福利入口。';
    who = '运营';
    todo = '在进人高峰安排 10 秒商品介绍，提示主播接住新客。';
    measure = '同等进人量下随后 60 秒的净增';
  } else if (r.c > mc * 1.5 && r.c > mc + 2) {
    reason = '评论集中';
    signal = '回看提问与回答，区分主动互动和重复追问。';
  }
  if (!r.lines.length) {
    title = '缺少话术';
    if (who === '主播') {
      who = '运营';
      todo = '补齐带时间戳的主播原话，核对投流记录后再定改法。';
      measure = '该时段的原话和投放记录';
    }
  }
  let evidence =
    key.n >= 2
      ? r.c + ' 条弹幕中有 ' + key.n + ' 条提到' + key.name + '。'
      : r.c
        ? r.c + ' 条弹幕，未见集中关键词。'
        : '本段没有弹幕记录。';
  let paid =
    sp == null
      ? '缺少投流数据，无法排除流量来源变化。'
      : '本段投流 ¥' +
        +r.spend.toFixed(2) +
        '，' +
        bn +
        '中位数 ¥' +
        +sp.toFixed(2) +
        '。';
  return {
    reason,
    title,
    signal,
    evidence,
    paid,
    todo,
    measure,
    who,
    ma,
    mb,
    bn,
  };
}
