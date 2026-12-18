const {test} = require('node:test'), assert = require('node:assert/strict');
const src = require('node:fs').readFileSync(require.resolve('../rizhi/web/95_echo_core.js'), 'utf8');
const Echo = Function(src + '\nreturn EchoCore;')();

const idf = () => 1;
const cache = new Map();
const grams = e => { if (!cache.has(e.id)) cache.set(e.id, Echo.bigrams(e.text)); return cache.get(e.id); };
const sim = (a, b) => {
  const x = grams(a), y = grams(b);
  let d = 0;
  for (const g of x) if (y.has(g)) d++;
  return d ? d / Math.sqrt(x.size * y.size) : 0;
};
let k = 0;
const entry = (text, ts, b = 0, extra = {}) => ({id: 'e' + String(++k).padStart(5, '0'), text, ts, b, ...extra});
const ids = hits => hits.map(h => h.e.id);

test('collect: 排除词先抹掉，想法和批注也算，剔除的条目不出现', () => {
  const cute = entry('她很可爱', '2024-01-01'), both = entry('可爱的人也需要爱', '2024-01-02');
  const thought = entry('无关的一句', '2024-01-03', 0, {th: '关于爱的想法'});
  const noted = entry('另一句', '2024-01-04', 0, {note: '这里讲的是爱'});
  const removed = entry('爱是恒久忍耐', '2024-01-05');
  const hits = Echo.collect([removed, cute, both, thought, noted],
    {name: '爱', terms: ['爱'], exclude_terms: ['可爱'], excluded: [removed.id]});
  assert.deepEqual(ids(hits), [both.id, thought.id, noted.id]);
  assert.deepEqual(hits[0].matched, ['爱']);
});

test('collect: 没写主题词时用主题名，结果按时间排，没有时间的在最后', () => {
  const a = entry('孤独是常态', ''), b = entry('孤独的人', '2025-03-01'), c = entry('也很孤独', '2023-01-01');
  assert.deepEqual(ids(Echo.collect([a, b, c], {name: '孤独'})), [c.id, b.id, a.id]);
});

test('monthly: 中间没有划线的月份也输出，占比等于条数除以当月总数', () => {
  const all = [entry('爱情一', '2024-01-05'), entry('别的', '2024-01-06'), entry('爱情二', '2024-03-01')];
  const out = Echo.monthly(Echo.collect(all, {name: '爱情'}), all);
  assert.deepEqual(out.map(m => m.month), ['2024-01', '2024-02', '2024-03']);
  assert.deepEqual(out.map(m => [m.n, m.total, m.share]), [[1, 2, 0.5], [0, 0, 0], [1, 1, 1]]);
});

test('motifs: 结果确定，孤句不成组，一组不超过 30 条，已确认母题里的条目不参与', () => {
  const same = Array.from({length: 40}, (_, i) => entry('他把心爱的姑娘理想化了第' + i + '次', `2024-${String(i % 12 + 1).padStart(2, '0')}-01`, i % 5));
  const alone = entry('完全不同的一句话', '2024-05-01');
  const other = [entry('婚姻是一座围城外面的人想进去', '2023-01-01', 1), entry('婚姻是围城，里面的人想出来', '2025-01-01', 2)];
  const hits = Echo.collect([...same, alone, ...other], {name: 'x', terms: ['理想', '完全', '婚姻']});
  const one = Echo.motifs(hits, sim), two = Echo.motifs(hits, sim);
  assert.deepEqual(one.groups.map(ids), two.groups.map(ids));
  assert(one.groups.every(g => g.length >= 2 && g.length <= 30));
  assert(ids(one.loose).includes(alone.id));
  assert(one.groups.some(g => ids(g).includes(other[0].id) && ids(g).includes(other[1].id)));
  const confirmed = [{id: 'm1', ids: other.map(e => e.id)}];
  const three = Echo.motifs(hits, sim, {confirmed});
  assert(!three.groups.flat().some(h => other.some(e => e.id === h.e.id)));
  assert(!ids(three.loose).includes(other[0].id));
});

test('describe: 跨 3 本书、跨 12 个月才算回声；名字里不含主题词', () => {
  const g = (last) => [entry('天地之间的规律是理想', '2023-02-01', 0), entry('理想化的天地之间', '2023-08-01', 1),
                       entry('天地构成的规律', last, 2)].map(e => ({e}));
  const yes = Echo.describe(g('2024-02-20'), idf, ['理想']);
  assert.deepEqual([yes.books, yes.spanMonths, yes.echo, yes.first], [3, 12, true, '2023-02-01']);
  assert.equal(Echo.describe(g('2024-01-20'), idf, ['理想']).echo, false);
  assert(!yes.label.includes('理想'));
  assert(yes.label.length > 0);
});

test('suggestTerms: 少于 3 条、含常见字、已有的词、全库里到处都有的词都不建议', () => {
  const hits = Echo.collect([
    entry('一个爱情让人思念', '2024-01-01'), entry('一个爱情与思念', '2024-01-02'), entry('思念是爱情的影子', '2024-01-03'),
    entry('一个爱情里的嫉妒', '2024-01-04'), entry('爱情和嫉妒', '2024-01-05'),
  ], {name: '爱情'});
  // 假装全库 1000 条：「一个」到处都有，其他词很少见
  const df = {'一个': 400};
  const libIdf = g => Math.log(1 + 1000 / (1 + (df[g] || 5)));
  const terms = Echo.suggestTerms(hits, libIdf, {name: '爱情', terms: ['爱情'], exclude_terms: []}).map(t => t.term);
  assert(terms.includes('思念'));
  assert(!terms.includes('一个'));        // 命中里 3 条，但全库里同样常见
  assert(!terms.includes('嫉妒'));        // 只有 2 条
  assert(!terms.some(t => /[的了是在我你他]/.test(t)));
  assert(!terms.some(t => '爱情'.includes(t) || t.includes('爱情')));
});

test('describe: 名字优先用几条划线共有的一段话，不用主题词，不用零碎的英文字母', () => {
  const g = [entry('春天的河水很慢', '2024-11-01'), entry('我记得河水很慢的那一年', '2024-11-02')].map(e => ({e}));
  assert.equal(Echo.describe(g, idf, ['春']).label, '河水很慢');
  assert.equal(Echo.describe(g, idf, ['河水']).label, '水很慢');
  const latin = [entry('the river is slow 是一句英文', '2025-06-01'), entry('river 这个词', '2026-05-01')].map(e => ({e}));
  assert.equal(Echo.describe(latin, idf, ['爱']).label, 'river');
  const none = [entry('甲乙', '2025-06-01'), entry('丙丁', '2026-05-01')].map(e => ({e}));
  assert.notEqual(Echo.describe(none, idf, []).label, '');
});

test('速度：7,100 条里收集加分月不超过 100 毫秒，600 条归组不超过 400 毫秒', () => {
  const words = '爱情 孤独 自由 时间 死亡 记忆 勇气 意义 命运 幸福 痛苦 思念'.split(' ');
  const all = Array.from({length: 7100}, (_, i) => entry(
    `第${i}句里写着${words[i % 12]}和${words[(i * 7) % 12]}，也写着别的东西${i % 97}`,
    `20${21 + i % 6}-${String(i % 12 + 1).padStart(2, '0')}-01`, i % 350));
  let t = performance.now();
  const hits = Echo.collect(all, {name: '爱情', terms: ['爱情', '思念']});
  Echo.monthly(hits, all);
  assert(performance.now() - t < 100, 'collect + monthly ' + (performance.now() - t));
  t = performance.now();
  Echo.motifs(hits.slice(0, 600), sim);
  assert(performance.now() - t < 400, 'motifs ' + (performance.now() - t));
});

test('aiLines: 只发 id、书名、年份、原文，不含想法和批注；没归组的优先，最多 300 条，原文截到 200 字', () => {
  const long = '天'.repeat(250);
  const a = entry('甲句', '2023-05-01', 0, {th: '我的想法', note: '我的批注'}), b = entry(long, '', 1), c = entry('丙\t句\n换行', '2024-02-02', 0);
  const hits = [a, b, c].map(e => ({e}));
  const lines = Echo.aiLines(hits, i => ['书甲', '书乙'][i], [{ids: [a.id]}], 300);
  assert.deepEqual(lines.map(x => x.id), [b.id, c.id, a.id]);
  const all = lines.map(x => x.line).join('\n');
  assert(!all.includes('我的想法') && !all.includes('我的批注'));
  const [id, book, year, text] = lines[0].line.split('\t');
  assert.deepEqual([id, book, year, Array.from(text).length], [b.id, '书乙', '不详', 200]);
  assert.equal(lines[1].line, c.id + '\t书甲\t2024\t丙 句 换行');
  assert.equal(Echo.aiLines(hits, () => 'x', [], 2).length, 2);
  const prompt = Echo.aiPrompt('天', lines);
  assert(prompt.startsWith('下面是同一个读者在不同年份、不同书里划下的句子，主题是「天」。'));
  assert(prompt.endsWith(lines[2].line));
});

test('aiGroups: 只认发出去的 id，每组 2～40 条，名字 1～12 字，一条只进一组，坏格式返回 null', () => {
  const sent = ['e1', 'e2', 'e3', 'e4', 'e5'];
  const reply = '```json\n' + JSON.stringify({groups: [
    {label: '天地无私', ids: ['e1', 'e2', 'e2'], why: '天不偏爱谁'},
    {label: '外来的 id', ids: ['e3', 'zz9']},
    {label: '名字太长了超过十二个字的组名', ids: ['e3', 'e4']},
    {label: '只剩一条', ids: ['e1', 'e5']},
    {label: '  ', ids: ['e3', 'e4']},
    {label: '规律', ids: ['e3', 'e4', 'e5']},
  ]}) + '\n```';
  assert.deepEqual(Echo.aiGroups(reply, sent), [
    {label: '天地无私', ids: ['e1', 'e2'], why: '天不偏爱谁'},
    {label: '规律', ids: ['e3', 'e4', 'e5'], why: ''},
  ]);
  const many = Array.from({length: 41}, (_, i) => 'x' + i);
  assert.deepEqual(Echo.aiGroups(JSON.stringify({groups: [{label: '太多', ids: many}]}), many), []);
  assert.equal(Echo.aiGroups('抱歉，我不能', sent), null);
  assert.equal(Echo.aiGroups('{"stances":[]}', sent), null);
});

test('spacePlan: 根节点是主题（问题），母题是观点并直接引用 entry_id，每条看法是思考节点、正文以日期开头', () => {
  const nodes = Echo.spacePlan({title: '天', summary: '11 条', motifs: [
    {label: '规律', ids: ['e1', 'e2', 'e3'], books: 2, first: '2023-02', last: '2024-08'},
  ], reflections: [
    {created: '2026-12-18T10:00:00Z', body: '后来\n第二句', motif: ''},
    {created: '2026-11-01T10:00:00Z', body: '先写的一句', motif: '规律'},
  ]});
  assert.deepEqual(nodes.map(n => [n.key, n.parent, n.type, n.title]), [
    ['root', null, '问题', '天'], ['m0', 'root', '观点', '规律'], ['r0', 'm0', '思考', '先写的一句'], ['r1', 'root', '思考', '后来'],
  ]);
  assert.deepEqual(nodes[1].refs, ['e1', 'e2', 'e3']);
  assert(nodes[3].text.startsWith('2026-12-18\n\n后来'));
  assert(['问题', '观点', '思考'].includes(nodes[2].type));
});

test('exportMarkdown: 主题、母题和原文（书名、日期）、看法按时间排，带修改历史', () => {
  const md = Echo.exportMarkdown({name: '天', terms: ['天', '天地'], exclude: ['天下'], stats: '3 条 · 2 本书', date: '2026-12-18',
    groups: [{label: '规律', books: 2, first: '2023-02', last: '2024-08', items: [{text: '天行有常', book: '荀子', date: '2023-02'}]},
             {label: '天·地', auto: true, items: [{text: '天长地久', book: '道德经', date: ''}]}],
    reflections: [{created: '2026-12-18T00:00:00Z', body: '后写', motif: '', older: [{created: '2026-11-02T00:00:00Z', body: '旧的'}]},
                  {created: '2026-11-01T00:00:00Z', body: '先写', motif: '规律'}]});
  assert(md.startsWith('# 回声 · 天\n\n主题词：天、天地　排除：天下\n3 条 · 2 本书\n导出于 2026-12-18\n'));
  assert(md.includes('### 规律\n\n2 本书 · 2023-02 → 2024-08\n\n> 天行有常\n>\n> ——《荀子》 2023-02'));
  assert(md.includes('### 天·地（自动归组，未确认）'));
  assert(md.indexOf('2026-11-01（针对「规律」）：先写') < md.indexOf('2026-12-18：后写\n  - 此前 2026-11-02：旧的'));
  assert(Echo.exportMarkdown({name: '空'}).endsWith('## 我现在怎么看\n\n还没写过。\n'));
});

test('peakMonth: 划线很少的月份不算占比最高', () => {
  const s = [{month: '2023-02', n: 2, total: 8, share: 0.25}, {month: '2024-04', n: 30, total: 400, share: 0.075},
             {month: '2026-12', n: 40, total: 120, share: 1 / 3}, {month: '2025-01', n: 0, total: 260, share: 0},
             {month: '2025-03', n: 3, total: 70, share: 0.043}, {month: '2025-05', n: 1, total: 55, share: 0.018}];
  assert.equal(Echo.peakMonth(s).month, '2026-12');
  // 每个月都只有几条（比如示例数据）时照常比
  assert.equal(Echo.peakMonth([{month: '2023-02', n: 1, total: 3, share: 1 / 3}, {month: '2023-03', n: 1, total: 4, share: 0.25}]).month, '2023-02');
  assert.equal(Echo.peakMonth([{month: '2024-01', n: 0, total: 0, share: 0}]), null);
});
