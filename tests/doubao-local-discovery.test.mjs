import test from 'node:test';
import assert from 'node:assert/strict';
import { createDoubaoLocalDiscovery, normalizeDoubaoProcesses } from '../electron/doubao-local-discovery.mjs';

test('local Doubao discovery only reports process presence and never claims account authentication', async () => {
  let calls = 0;
  const service = createDoubaoLocalDiscovery({
    platform: 'win32',
    runPowerShell: async () => { calls++; return JSON.stringify([{ pid: 1234, process: 'Doubao.exe' }]); },
  });
  const first = await service.scan();
  assert.equal(first.status, 'running');
  assert.deepEqual(first.processes, [{ pid: 1234, process: 'Doubao.exe' }]);
  assert.equal(first.accountDiscovery, 'unsupported');
  assert.equal(first.profileAccess, 'not-attempted');
  assert.match(first.message, /尚无法/);
  assert.equal(JSON.stringify(first).includes('cookie'), false);
  const second = await service.scan();
  assert.deepEqual(second, first);
  assert.equal(calls, 1, 'cached scans should not repeatedly spawn PowerShell');
});

test('local Doubao discovery reports not-running without claiming the app is not installed', async () => {
  const service = createDoubaoLocalDiscovery({ platform: 'win32', runPowerShell: async () => '[]' });
  const result = await service.scan();
  assert.equal(result.status, 'not-running');
  assert.match(result.message, /不代表本机未安装/);
});

test('local Doubao discovery gracefully reports unsupported platform and PowerShell errors', async () => {
  const unsupported = await createDoubaoLocalDiscovery({ platform: 'darwin' }).scan();
  assert.equal(unsupported.status, 'unsupported-platform');
  assert.equal(unsupported.supported, false);
  const failed = await createDoubaoLocalDiscovery({
    platform: 'win32',
    runPowerShell: async () => { const error = new Error('missing'); error.code = 'ENOENT'; throw error; },
  }).scan();
  assert.equal(failed.status, 'scan-error');
  assert.match(failed.message, /PowerShell/);
});

test('local process normalization rejects malformed rows and supports one process object', () => {
  assert.deepEqual(normalizeDoubaoProcesses(JSON.stringify({ pid: '45', process: '豆包.exe' })), [{ pid: 45, process: '豆包.exe' }]);
  assert.deepEqual(normalizeDoubaoProcesses([{ pid: 0, process: 'x' }, { pid: 1, process: 'y'.repeat(261) }, null]), []);
  assert.deepEqual(normalizeDoubaoProcesses(''), []);
});
