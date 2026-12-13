import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const prompt = 'Plot total SALES by calendar day using ORDERDATE.';
const user = {
  role: 'user',
  content: 'Columns: SALES (number), ORDERDATE (date). ' + prompt,
};
const parameters = {
  type: 'object',
  properties: {
    op: { type: 'string', enum: ['sum'] },
    value: { type: 'string', enum: ['SALES'] },
    group: { type: 'string', enum: ['ORDERDATE'] },
    bucket: { type: 'string', enum: ['day'] },
  },
  required: ['op', 'value', 'group', 'bucket'],
  additionalProperties: false,
};
const callSchema = {
  type: 'object',
  properties: {
    name: { type: 'string', enum: ['chart_csv'] },
    arguments: parameters,
  },
  required: ['name', 'arguments'],
  additionalProperties: false,
};

function readNative(calls) {
  if (calls?.length !== 1 || calls[0]?.type !== 'function') {
    throw new Error('Expected one function call');
  }
  const { name, arguments: args } = calls[0].function;
  if (typeof args !== 'string') throw new Error('Expected JSON arguments');
  return { name, arguments: JSON.parse(args) };
}

function readTagged(text) {
  const value = text?.trim() ?? '';
  const begin = '<tool_call>';
  const end = '</tool_call>';
  if (!value.startsWith(begin) || !value.endsWith(end)) {
    throw new Error('Expected one complete tool-call block');
  }
  return JSON.parse(value.slice(begin.length, -end.length));
}

function validateDailySales(call) {
  const expected = { op: 'sum', value: 'SALES', group: 'ORDERDATE', bucket: 'day' };
  const args = call?.arguments;
  if (call?.name !== 'chart_csv' || !args || Array.isArray(args) ||
      Object.keys(args).length !== 4 ||
      !Object.entries(expected).every(([key, value]) =>
        Object.hasOwn(args, key) && args[key] === value)) {
    throw new Error('Call is outside the daily sales request');
  }
  return args;
}

const args = { op: 'sum', value: 'SALES', group: 'ORDERDATE', bucket: 'day' };
const json = JSON.stringify({ name: 'chart_csv', arguments: args });
const results = [
  readNative([{ type: 'function', function: { name: 'chart_csv', arguments: JSON.stringify(args) } }]),
  readTagged(`<tool_call>${json}</tool_call>`),
  JSON.parse(json),
];
// This smoke test uses a fixed unquoted fixture. The dashboard handles general CSV parsing.
const [, ...rows] = readFileSync(new URL('./sales.csv', import.meta.url), 'utf8').trim().split(/\r?\n/);
for (const call of results) {
  validateDailySales(call);
  const sums = new Map();
  for (const row of rows) {
    const [date, amount] = row.split(',');
    sums.set(date, (sums.get(date) ?? 0) + Math.round(Number(amount) * 100));
  }
  assert.deepEqual([...sums], [['2026-01-01', 900], ['2026-01-02', 700]]);
}
assert.throws(() => validateDailySales({ name: 'chart_csv', arguments: { ...args, group: 'SHIPDATE' } }));
assert.throws(() => readTagged(`<tool_call>${json}</tool_call><tool_call>${json}</tool_call>`));
console.log('All three response formats: 2026-01-01 = 9.00, 2026-01-02 = 7.00. Invalid calls rejected.');
