export const intent = 'Inspect leaseRenewal';
export const diagnostic = 'ERROR queue stalled D731';
export const relevant = 'leaseRenewal R482';
export const records = Array.from({ length: 360 }, (_, i) =>
  i === 117 ? diagnostic : i === 249 ? relevant : `worker ${i} processed batch ${1000 + i}`,
);
export const fixtures = {
  'code.ts': records.map((message, i) =>
    `export function worker${i}() {\n  return ${JSON.stringify(message)};\n}`,
  ).join('\n'),
  'worker.log': records.map((message, i) => `event=${i} service=queue ${message}`).join('\n'),
  'events.json': JSON.stringify(records.map((message, id) => ({ id, message })), null, 2),
};
