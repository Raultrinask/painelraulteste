const assert = require('node:assert/strict');
const { normalizeSelectionIds, TASKS_BY_ID } = require('../src/electron/handlers/cleanup.cjs');

const selected = ['browser_chrome_cache', 'gpu_cache', 'chrome_cache', 'gpu_cache'];
const normalized = normalizeSelectionIds(selected);

assert.deepEqual(
  normalized,
  ['browser_chrome_cache', 'gpu_cache'],
  'A seleção deve ser reduzida aos IDs reais e deduplicados.'
);
assert.ok(TASKS_BY_ID.browser_chrome_cache, 'O ID real do scan deve existir no mapeamento de tarefas.');
assert.ok(TASKS_BY_ID.gpu_cache, 'O alias do GPU deve resolver para o ID real da tarefa.');
assert.deepEqual(
  normalizeSelectionIds(['nao-existe', '', null]),
  [],
  'IDs desconhecidos não podem virar execução implícita de tarefas.'
);

console.log('cleanup selection test: OK');
