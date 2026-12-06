import test from 'node:test';
import assert from 'node:assert/strict';
import { createDoubaoLocalDiscovery, normalizeDoubaoProcesses } from '../electron/doubao-local-discovery.mjs';

test('local Doubao discovery only reports process presence and never claims account authentication', async () => {
  let calls = 0;
  const service = createDoubaoLocalDiscovery({
    platform: 'win32',
    runPowerShell: async () => { calls++; return JSON.stringify([{ pid: 1234, process: 'Doubao.exe' }]); },
    probeCdp: async () => ({ available: true, browser: 'Chrome/147.0.0.0', pageCount: 2 }),
  });
  const first = await service.scan();
  assert.equal(first.status, 'running');
  assert.deepEqual(first.processes, [{ pid: 1234, process: 'Doubao.exe' }]);
  assert.equal(first.accountDiscovery, 'unsupported');
  assert.equal(first.profileAccess, 'not-attempted');
  assert.equal(first.cdp.status, 'available');
  assert.equal(first.cdp.pageCount, 2);
  assert.match(first.message, /请打开「订阅与额度管理」页面/);
  assert.equal(JSON.stringify(first).includes('cookie'), false);
  const second = await service.scan();
  assert.deepEqual(second, first);
  assert.equal(calls, 1, 'cached scans should not repeatedly spawn PowerShell');
});


test('Windows process filter includes the installed DoubaoWork.exe desktop client', async () => {
  let script = '';
  const service = createDoubaoLocalDiscovery({
    platform: 'win32',
    runPowerShell: async value => {
      script = value;
      return JSON.stringify([{ pid: 62004, process: 'DoubaoWork.exe' }]);
    },
    probeCdp: async () => ({ available: false }),
  });
  const result = await service.scan();
  assert.match(script, /doubaowork/i);
  assert.match(script, /Doubao\(\?:Work\)\?/);
  assert.equal(result.status, 'running');
  assert.deepEqual(result.processes, [{ pid: 62004, process: 'DoubaoWork.exe' }]);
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


test('local Doubao discovery reports a missing CDP port without attempting profile access', async () => {
  const service = createDoubaoLocalDiscovery({
    platform: 'win32',
    runPowerShell: async () => JSON.stringify([{ pid: 1234, process: 'Doubao.exe' }]),
    probeCdp: async () => ({ available: false }),
  });
  const result = await service.scan();
  assert.equal(result.status, 'running');
  assert.equal(result.cdp.status, 'not-enabled');
  assert.equal(result.cdp.port, 9222);
  assert.equal(result.profileAccess, 'not-attempted');
  assert.match(result.message, /remote-debugging-port=9222/);
  assert.match(result.message, /不要添加 --remote-allow-origins/);
});


test('desktop UI prioritizes automatic discovery and polls every ten seconds', async () => {
  const { readFile } = await import('node:fs/promises');
  const html = await readFile(new URL('../public/desktop.html', import.meta.url), 'utf8');
  const js = await readFile(new URL('../public/desktop.js', import.meta.url), 'utf8');
  assert.match(html, /自动发现优先/);
  assert.match(html, /手动添加账号/);
  assert.match(js, /refreshLocalDoubao\(\);/);
  assert.ok(js.includes('setInterval(()=>{if(!dialog.open&&!closing)void refreshLocalDoubao().catch(()=>{});},10000);'));
});


test('local Doubao discovery parses visible quota text from the trusted DoubaoWork custom scheme', async () => {
  const service = createDoubaoLocalDiscovery({
    platform: 'win32',
    runPowerShell: async () => JSON.stringify([{ pid: 1234, process: 'Doubao.exe' }]),
    probeCdp: async () => ({ available: true, browser: 'Chrome/147', pageCount: 1, targets: [{ url: 'doubaowork://doubaowork-chat/chat', webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/1' }] }),
    readPageText: async () => '豆包号：123\n标准套餐\n可用额度\n3,016 套餐 0 | 赠送 3,016',
  });
  const result = await service.scan();
  assert.equal(result.accountState.status, 'available');
  assert.equal(result.accountState.planName, '标准套餐');
  assert.equal(result.accountState.giftRemaining, 3016);
  assert.equal(result.accountState.loginStatus, 'logged-in');
});


test('local Doubao discovery ignores untrusted custom-scheme hosts', async () => {
  let reads = 0;
  const service = createDoubaoLocalDiscovery({
    platform: 'win32',
    runPowerShell: async () => JSON.stringify([{ pid: 1234, process: 'DoubaoWork.exe' }]),
    probeCdp: async () => ({ available: true, browser: 'Chrome/147', pageCount: 1, targets: [{ url: 'doubaowork://attacker-host/chat', webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/1' }] }),
    readPageText: async () => { reads++; return '豆包号：123'; },
  });
  const result = await service.scan();
  assert.equal(reads, 0);
  assert.equal(result.accountState, null);
  assert.equal(result.accountDiscovery, 'unsupported');
});


test('local Doubao discovery prefers the visible quota-balance-detail iframe over the chat shell', async () => {
  const readTargets = [];
  const service = createDoubaoLocalDiscovery({
    platform: 'win32',
    runPowerShell: async () => JSON.stringify([{ pid: 62004, process: 'DoubaoWork.exe' }]),
    probeCdp: async () => ({
      available: true,
      browser: 'Chrome/147.0.0.0',
      pageCount: 2,
      targets: [
        { type: 'page', url: 'doubaowork://doubaowork-chat/chat', webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/chat' },
        { type: 'iframe', url: 'https://www.doubao.com/member/quota-balance-detail?is_work=1', webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/quota' },
      ],
    }),
    readPageText: async target => {
      readTargets.push(target.url);
      return '标准套餐\n可用额度\n3,016 套餐 0 赠送 3,016\n活动赠送额度\n12月15日 12:06 到期\n已用 184/200';
    },
  });
  const result = await service.scan();
  assert.equal(readTargets.length, 1);
  assert.match(readTargets[0], /quota-balance-detail/);
  assert.equal(result.accountState.status, 'available');
  assert.equal(result.accountState.totalAvailable, 3016);
  assert.equal(result.accountState.giftEntries.length, 1);
});


test('local Doubao discovery combines quota iframe with visible account settings dialog only', async () => {
  const reads = [];
  const service = createDoubaoLocalDiscovery({
    platform: 'win32',
    runPowerShell: async () => JSON.stringify([{ pid: 62004, process: 'DoubaoWork.exe' }]),
    probeCdp: async () => ({
      available: true,
      browser: 'Chrome/147.0.0.0',
      pageCount: 2,
      targets: [
        { type: 'page', url: 'doubaowork://doubaowork-chat/chat', webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/chat' },
        { type: 'iframe', url: 'https://www.doubao.com/member/quota-balance-detail?is_work=1', webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/quota' },
      ],
    }),
    readPageText: async target => {
      reads.push(target.url);
      if (target.url.includes('quota-balance-detail')) {
        return '可用额度\\n3,016 套餐 0 赠送 3,016\\n活动赠送额度\\n12月15日 12:06 到期\\n已用 184/200';
      }
      return '小张不脏\\n豆包号：965584760\\n账号管理\\n标准套餐';
    },
  });
  const result = await service.scan();
  assert.equal(reads.length, 2);
  assert.match(reads[0], /quota-balance-detail/);
  assert.equal(result.accountState.status, 'available');
  assert.equal(result.accountState.planName, '标准套餐');
  assert.equal(result.accountState.loginStatus, 'logged-in');
  assert.equal(result.accountState.totalAvailable, 3016);
});
