import { readFileSync, writeFileSync } from 'node:fs';
import { parseDocument, isMap, isSeq, Scalar } from 'yaml';

const src = readFileSync('model.ossie.yaml', 'utf8');
const doc = parseDocument(src, { keepSourceTokens: true });
const opts = { lineWidth: 0, flowCollectionPadding: false };

const roundtrip = doc.toString(opts);
const results = [];
results.push(['no-op round trip is byte-identical', roundtrip === src]);

// helpers: find dataset / field by name
const ds = (n) => doc.get('datasets').items.find((d) => d.get('name') === n);
const fieldIdx = (seq, n) => seq.items.findIndex((f) => f.get('name') === n);

// 1. change an expression (keep trailing comment on that line? it belongs to the scalar)
ds('orders').getIn(['metrics', 0, 'expression']).set('sql', 'SUM(net_amount) - SUM(refund_amount)');
// 2. add a metric with ai_context
const metrics = ds('orders').get('metrics');
const m = doc.createNode({ name: 'avg_order_value', expression: { sql: 'revenue / orders' }, ai_context: 'Net revenue per distinct order.' });
metrics.add(m);
// 3. rename a dimension
ds('orders').getIn(['dimensions', 1]).set('name', 'ship_country');
// 4. delete a dimension in another dataset
const segSeq = ds('customers').get('dimensions');
segSeq.items.splice(fieldIdx(segSeq, 'segment'), 1);
segSeq.add(doc.createNode({ name: 'tier', expression: { sql: 'loyalty_tier' } }));
// 5. reorder: move 'orders' metric before 'revenue'
const [moved] = metrics.items.splice(fieldIdx(metrics, 'orders'), 1);
metrics.items.unshift(moved);
// 6. multi-line ai_context as block scalar
const blk = new Scalar('Revenue is net of tax and shipping.\nRefunds are subtracted on refund date.');
blk.type = Scalar.BLOCK_LITERAL;
ds('orders').getIn(['metrics', 1]).set('ai_context', blk);

const out = doc.toString(opts);
writeFileSync('model.edited.yaml', out);

const comments = src.split('\n').map((l) => l.match(/#.*/)?.[0]).filter(Boolean);
const lost = comments.filter((c) => !out.includes(c));
results.push(['all comments preserved', lost.length === 0, lost]);
results.push(['top description folded scalar kept', out.includes('description: >\n')]);
results.push(['flow sequences kept', out.includes('primary_key: [ order_id, line_no ]') || out.includes('primary_key: [order_id, line_no]')]);
results.push(['flow map kept', /expression: \{ ?sql: ship_country ?\}/.test(out)]);
results.push(['reparse equals intended data', JSON.stringify(parseDocument(out).toJS()) === JSON.stringify(doc.toJS())]);
for (const r of results) console.log(r[1] ? 'PASS' : 'FAIL', r[0], r[2] ?? '');
