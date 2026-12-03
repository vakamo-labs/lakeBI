import { describe, expect, it } from 'vitest';
import { ModelDoc, ModelEditError } from '../src/builder/modelDoc';
import { datasetFromTable, icebergType, ossieType, suggestRelationships, aggSql } from '../src/builder/catalog';

const SRC = `# Shop model
version: "0.3.0.dev0"
name: shop
datasets:
  # the fact
  - name: orders
    source: wh.main.orders
    primary_key: [order_id]
    fields:
      - { name: order_id, expression: { sql: order_id }, datatype: Integer } # key
      - { name: customer_id, expression: { sql: customer_id }, datatype: Integer }
`;

describe('ModelDoc', () => {
  it('keeps comments through edits', () => {
    const d = ModelDoc.parse(SRC);
    d.addField('orders', { name: 'amount', sql: 'amount', datatype: 'Decimal' });
    d.addMetric('orders', { name: 'revenue', sql: 'SUM(amount)', datatype: 'Decimal' });
    const out = d.toString();
    expect(out).toContain('# Shop model');
    expect(out).toContain('# the fact');
    expect(out).toContain('# key');
    expect(out).toContain('{ name: amount, expression: { sql: amount }, datatype: Decimal }');
    expect(d.toJS().datasets![0].metrics![0].name).toBe('revenue');
  });

  it('adds datasets, relationships and model metrics', () => {
    const d = ModelDoc.blank('m');
    d.addDataset({ name: 'customers', source: 'wh.main.customers', primaryKey: ['customer_id'], fields: [{ name: 'customer_id', sql: 'customer_id', datatype: 'Integer' }] });
    d.addDataset({ name: 'orders', source: 'wh.main.orders', fields: [{ name: 'customer_id', sql: 'customer_id' }] });
    d.addRelationship({ name: 'o_c', from: 'orders', to: 'customers', fromColumns: ['customer_id'], toColumns: ['customer_id'] });
    d.addMetric(null, { name: 'n', sql: 'COUNT(customers.customer_id)' });
    const js = d.toJS();
    expect(js.relationships![0]).toEqual({ name: 'o_c', from: 'orders', to: 'customers', from_columns: ['customer_id'], to_columns: ['customer_id'] });
    expect(js.metrics![0].expression!.sql).toBe('COUNT(customers.customer_id)');
    expect(() => d.addDataset({ name: 'orders', source: 'x', fields: [] })).toThrow(ModelEditError);
    expect(d.removeDataset('customers')).toEqual(['o_c']);
    expect(d.toJS().relationships).toBeUndefined();
  });

  it('updates and removes fields and metrics', () => {
    const d = ModelDoc.parse(SRC);
    d.updateField('orders', 'customer_id', { name: 'cust', description: 'buyer', datatype: '' });
    const f = d.toJS().datasets![0].fields![1];
    expect(f).toEqual({ name: 'cust', expression: { sql: 'customer_id' }, description: 'buyer' });
    d.removeField('orders', 'cust');
    expect(d.toJS().datasets![0].fields).toHaveLength(1);
    d.addMetric(null, { name: 'x', sql: 'COUNT(orders.order_id)' });
    d.removeMetric(null, 'x');
    expect(d.toJS().metrics).toBeUndefined();
  });

  it('stores the diagram layout in a vendor extension', () => {
    const d = ModelDoc.parse(SRC);
    d.setLayout('orders', { x: 10.4, y: 20 });
    expect(d.layout()).toEqual({ orders: { x: 10, y: 20 } });
    expect(d.toString()).toContain('vendor_name: LakeBI');
    d.removeDataset('orders');
    expect(d.layout()).toEqual({});
  });

  it('refuses YAML that is not a mapping', () => {
    expect(() => ModelDoc.parse('- a')).toThrow(ModelEditError);
    expect(() => ModelDoc.parse('a: [')).toThrow(ModelEditError);
  });
});

describe('catalog helpers', () => {
  it('maps types', () => {
    expect(ossieType('decimal(10,2)')).toBe('Decimal');
    expect(ossieType('timestamptz')).toBe('DateTimeTz');
    expect(ossieType('long')).toBe('Integer');
    expect(icebergType('DECIMAL(10,2)')).toBe('decimal(10,2)');
    expect(icebergType('BIGINT')).toBe('long');
    expect(icebergType('TIMESTAMP WITH TIME ZONE')).toBe('timestamptz');
    expect(aggSql('count_distinct', 'x')).toBe('COUNT(DISTINCT x)');
  });

  it('drafts datasets and suggests relationships', () => {
    const c = datasetFromTable({ namespace: ['main'], name: 'Customers' }, { columns: [{ name: 'id', type: 'long' }, { name: 'Full Name', type: 'string' }] }, 'wh.main.Customers', []);
    expect(c.name).toBe('customers');
    expect(c.primaryKey).toEqual(['id']);
    expect(c.fields[1]).toEqual({ name: 'full_name', sql: '"Full Name"', datatype: 'String' });
    const o = datasetFromTable({ namespace: ['main'], name: 'orders' }, { columns: [{ name: 'order_id', type: 'long' }, { name: 'customer_id', type: 'long' }] }, 'wh.main.orders', ['customers']);
    expect(o.primaryKey).toEqual(['order_id']);
    const s = suggestRelationships({
      datasets: [
        { name: c.name, source: c.source, primary_key: c.primaryKey, fields: c.fields.map((f) => ({ name: f.name })) },
        { name: o.name, source: o.source, primary_key: o.primaryKey, fields: o.fields.map((f) => ({ name: f.name })) },
      ],
    });
    expect(s).toEqual([{ name: 'orders_customer', from: 'orders', to: 'customers', fromColumns: ['customer_id'], toColumns: ['id'] }]);
  });
});

import { diffColumns, tableOfSource } from '../src/builder/catalog';

describe('relationship guesses and table sync', () => {
  const ds = (name: string, fields: string[], pk = ['id']) => ({ name, source: `wh.ns.${name}`, primary_key: pk, fields: fields.map((f) => ({ name: f })) });
  it('does not relate two tables only because both are keyed `id`', () => {
    expect(suggestRelationships({ datasets: [ds('employee', ['id', 'name', 'started']), ds('salary', ['id', 'name', 'salary'])] })).toEqual([]);
  });
  it('guesses the new foreign key column', () => {
    expect(suggestRelationships({ datasets: [ds('employee', ['id', 'name']), ds('salary', ['id', 'employee_id', 'salary'])] })).toEqual([
      { name: 'salary_employee', from: 'salary', to: 'employee', fromColumns: ['employee_id'], toColumns: ['id'] },
    ]);
  });
  it('finds new and vanished columns', () => {
    const d = { fields: [{ name: 'id', expression: { sql: 'id' } }, { name: 'full_name', expression: { sql: '"Full Name"' } }, { name: 'old', expression: { sql: 'old' } }, { name: 'calc', expression: { sql: 'id * 2' } }] };
    const r = diffColumns(d, [{ name: 'id', type: 'long' }, { name: 'Full Name', type: 'string' }, { name: 'employee_id', type: 'long' }]);
    expect(r.added.map((c) => c.name)).toEqual(['employee_id']);
    expect(r.removed).toEqual(['old']);
    expect(tableOfSource('wh.a.b.t', 'wh')).toEqual({ namespace: ['a', 'b'], name: 't' });
    expect(tableOfSource('a.t', 'wh')).toEqual({ namespace: ['a'], name: 't' });
  });
});

import { replaceIdent } from '../src/builder/modelDoc';

describe('renames follow references', () => {
  const SHOP = `name: shop
datasets:
  - name: orders
    source: wh.s.orders
    primary_key: [order_id]
    fields:
      - { name: order_id, expression: { sql: order_id } }
      - { name: customer_id, expression: { sql: customer_id } }
    metrics:
      - { name: n, expression: { sql: "COUNT(DISTINCT customer_id) FILTER (WHERE customer_id <> 'customer_id')" } }
  - name: customers
    source: wh.s.customers
    primary_key: [customer_id]
    fields:
      - { name: customer_id, expression: { sql: customer_id } }
relationships:
  - { name: o_c, from: orders, to: customers, from_columns: [customer_id], to_columns: [customer_id] }
metrics:
  - { name: per_customer, expression: { sql: AGG(orders.n) / COUNT(DISTINCT orders.customer_id) } }
`;
  it('renames a field in keys, relationships and expressions, not in strings', () => {
    const d = ModelDoc.parse(SHOP);
    d.renameField('orders', 'customer_id', 'buyer_id');
    const js = d.toJS();
    expect(js.relationships![0].from_columns).toEqual(['buyer_id']);
    expect(js.relationships![0].to_columns).toEqual(['customer_id']);
    expect(js.datasets![0].metrics![0].expression!.sql).toBe("COUNT(DISTINCT buyer_id) FILTER (WHERE buyer_id <> 'customer_id')");
    expect(js.metrics![0].expression!.sql).toBe('AGG(orders.n) / COUNT(DISTINCT orders.buyer_id)');
    expect(js.datasets![0].fields![1].expression!.sql).toBe('customer_id');
  });
  it('renames a dataset and a metric', () => {
    const d = ModelDoc.parse(SHOP);
    d.renameDataset('orders', 'sales');
    d.renameMetric('sales', 'n', 'buyers');
    const js = d.toJS();
    expect(js.relationships![0].from).toBe('sales');
    expect(js.metrics![0].expression!.sql).toBe('AGG(sales.buyers) / COUNT(DISTINCT sales.customer_id)');
    d.renameField('customers', 'customer_id', 'id');
    expect(d.toJS().datasets![1].primary_key).toEqual(['id']);
    expect(d.toJS().relationships![0].to_columns).toEqual(['id']);
  });
  it('replaces whole identifiers only', () => {
    expect(replaceIdent('a + ab + x.a + "a"', 'a', 'z', { bare: true })).toBe('z + ab + x.a + "a"');
  });
});

describe('layout of lists', () => {
  it('a new model keeps one dataset and one field per line', () => {
    const d = ModelDoc.blank('m');
    d.addDataset({ name: 'salary', source: 'wh.ns.salary', primaryKey: ['id'], fields: [{ name: 'id', sql: 'id', datatype: 'Integer' }] });
    d.addRelationship({ name: 'r', from: 'salary', to: 'salary', fromColumns: ['id'], toColumns: ['id'] });
    const out = d.toString();
    expect(out).toContain('datasets:\n  - name: salary\n');
    expect(out).toContain('    fields:\n      - { name: id, expression: { sql: id }, datatype: Integer }');
    expect(out).toContain('relationships:\n  - { name: r');
  });
  it('repairs a model saved on one line', () => {
    const d = ModelDoc.parse('name: test\ndatasets: [ { name: salary, source: a.b.c, fields: [ { name: id, expression: { sql: id } } ] } ]\n');
    expect(d.toString()).toContain('datasets:\n  - name: salary\n    source: a.b.c\n    fields:\n      - { name: id, expression: { sql: id } }');
  });
});

describe('LakeBI vendor section', () => {
  it('migrates the early lakebi/layout form and can export without it', () => {
    const d = ModelDoc.parse('version: "0.3.0.dev0"\nname: m\ndatasets:\n  - { name: a, source: x.y.a }\nnonportable_extensions:\n  - vendor_name: lakebi\n    data:\n      layout:\n        a: { x: 1, y: 2 }\n');
    expect(d.toString()).toContain('vendor_name: LakeBI');
    expect(d.toString()).toContain('erLayout:');
    expect(d.layout()).toEqual({ a: { x: 1, y: 2 } });
    expect(d.withoutVendor()).not.toContain('nonportable_extensions');
    expect(d.withoutVendor()).toContain('name: a');
  });
});
