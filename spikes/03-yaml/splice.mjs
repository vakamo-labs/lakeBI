// Variant B: edit by splicing only the changed node's source range; untouched bytes stay identical.
import { readFileSync } from 'node:fs';
import { parseDocument, stringify } from 'yaml';
const src = readFileSync('model.ossie.yaml', 'utf8');
const doc = parseDocument(src);
const ds = (n) => doc.get('datasets').items.find((d) => d.get('name') === n);

const edits = []; // [start, end, text]
// scalar edit: expression
const sqlNode = ds('orders').getIn(['metrics', 0, 'expression']).get('sql', true);
edits.push([sqlNode.range[0], sqlNode.range[1], 'SUM(net_amount) - SUM(refund_amount)']);
// scalar edit: rename dimension
const nameNode = ds('orders').getIn(['dimensions', 1]).get('name', true);
edits.push([nameNode.range[0], nameNode.range[1], 'ship_country']);
// structural edit: append a metric -> serialize new item with the seq's indentation, insert at seq end
const metrics = ds('orders').get('metrics');
const last = metrics.items.at(-1);
const indent = ' '.repeat(src.lastIndexOf('\n', last.range[0]) === -1 ? 0 : last.range[0] - src.lastIndexOf('\n', last.range[0]) - 1);
const item = stringify([{ name: 'avg_order_value', expression: { sql: 'revenue / orders' } }], { lineWidth: 0 })
  .trimEnd().split('\n').map((l) => indent.slice(2) + l).join('\n');
edits.push([last.range[2], last.range[2], item + '\n']);

let out = src;
for (const [s, e, t] of edits.sort((a, b) => b[0] - a[0])) out = out.slice(0, s) + t + out.slice(e);
const changed = out.split('\n').filter((l, i, a) => !src.split('\n').includes(l));
console.log(parseDocument(out).errors.length === 0 ? 'PASS reparses' : 'FAIL', '\nchanged/added lines:\n' + changed.join('\n'));
