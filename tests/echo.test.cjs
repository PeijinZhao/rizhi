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

test('suggestTerms: 少于 3 条、含常见字、已有的词都不建议', () => {
  const hits = Echo.collect([
    entry('爱情让人思念', '2024-01-01'), entry('爱情与思念', '2024-01-02'), entry('思念是爱情的影子', '2024-01-03'),
    entry('爱情里的嫉妒', '2024-01-04'), entry('爱情和嫉妒', '2024-01-05'),
  ], {name: '爱情'});
  const terms = Echo.suggestTerms(hits, idf, {name: '爱情', terms: ['爱情'], exclude_terms: []}).map(t => t.term);
  assert(terms.includes('思念'));
  assert(!terms.includes('嫉妒'));        // 只有 2 条
  assert(!terms.some(t => /[的了是在我你他]/.test(t)));
  assert(!terms.some(t => '爱情'.includes(t) || t.includes('爱情')));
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
