import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { parseDoubaoAccountState } from './doubao-account-state.mjs';

const execFileAsync = promisify(execFile);
const PROCESS_SCRIPT = String.raw`
$items = @(Get-CimInstance Win32_Process -ErrorAction Stop |
  Where-Object { $_.Name -match '(?i)^(?:doubao(?:ai)?|doubaowork)\.exe$|豆包\.exe' -or $_.ExecutablePath -match '(?i)\\Doubao(?:Work)?\\|\\豆包\\' } |
  ForEach-Object { [PSCustomObject]@{ pid = [int]$_.ProcessId; process = [string]$_.Name } })
ConvertTo-Json -InputObject $items -Compress
`;


/**
 * Reads only visible account/settings dialogs from a Doubao page through local CDP.
 * It deliberately avoids the page body so chat conversation text is never collected.
 * Cookies, storage, network requests, and authentication secrets are never queried.
 */
const TRUSTED_DOUBAO_WORK_HOSTS = new Set(['doubaowork-chat', 'doubaowork-launcher', 'doubaowork-background']);

function isTrustedDoubaoPageUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:') return url.hostname === 'doubao.com' || url.hostname.endsWith('.doubao.com');
    return url.protocol === 'doubaowork:' && TRUSTED_DOUBAO_WORK_HOSTS.has(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

async function readDoubaoTargetText(target) {
  if (!isTrustedDoubaoPageUrl(target.url)) {
    throw new Error('Untrusted Doubao page origin.');
  }
  const targetUrl = new URL(target.url);
  const socketUrl = new URL(target.webSocketDebuggerUrl);
  if (socketUrl.protocol !== 'ws:' || !['127.0.0.1', 'localhost', '::1'].includes(socketUrl.hostname) || socketUrl.port !== '9222') throw new Error('Untrusted local CDP endpoint.');
  if (typeof WebSocket !== 'function') throw new Error('WebSocket is unavailable.');
  // The quota detail is a dedicated, trusted iframe target in Doubao Work 2.39.21.
  // Read only that quota page's visible body text; never read chat-page body text.
  const isQuotaTarget = targetUrl.pathname === '/member/quota-balance-detail';
  const expression = isQuotaTarget
    ? 'String(document.body?.innerText || "").slice(0, 60000)'
    : 'Array.from(document.querySelectorAll(\'[role="dialog"],[aria-modal="true"],[class*="modal"],[class*="Modal"],[class*="dialog"],[class*="Dialog"]\')).filter(el => el.getClientRects().length && /可用额度|订阅与额度管理|豆包号|登录豆包|手机号登录|扫码登录/.test(el.innerText || "")).map(el => (el.innerText || "").slice(0, 30000)).join("\\n").slice(0, 60000)';
  const socket = new WebSocket(socketUrl.href);
  const response = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { try { socket.close(); } catch {} reject(new Error('CDP timeout')); }, 3500);
    socket.addEventListener('open', () => {
      socket.send(JSON.stringify({
        id: 1,
        method: 'Runtime.evaluate',
        params: { expression, returnByValue: true, awaitPromise: false },
      }));
    }, { once: true });
    socket.addEventListener('message', event => {
      let message;
      try { message = JSON.parse(String(event.data)); } catch { return; }
      if (message.id !== 1) return;
      clearTimeout(timer);
      if (message.error) reject(new Error('CDP evaluation failed'));
      else resolve(message.result?.result?.value || '');
      try { socket.close(); } catch {}
    });
    socket.addEventListener('error', () => { clearTimeout(timer); reject(new Error('CDP connection failed')); }, { once: true });
  });
  return typeof response === 'string' ? response : '';
}

function normalizeProcesses(value) {
  if (!value) return [];
  const parsed = typeof value === 'string' ? JSON.parse(value) : value;
  const rows = Array.isArray(parsed) ? parsed : [parsed];
  return rows.filter(row => row && typeof row === 'object' && Number.isSafeInteger(Number(row.pid)) && Number(row.pid) > 0
    && typeof row.process === 'string' && row.process.length <= 260)
    .map(row => ({ pid: Number(row.pid), process: row.process }));
}

/**
 * Detects only the presence of the official desktop process.
 * It deliberately does not inspect Chromium profiles, cookies, tokens, passwords,
 * browser databases, or private application storage.
 */
export function createDoubaoLocalDiscovery({
  platform = process.platform,
  runPowerShell = async script => {
    const { stdout } = await execFileAsync('powershell.exe', [
      '-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script,
    ], { windowsHide: true, timeout: 5000, maxBuffer: 256 * 1024 });
    return stdout.trim();
  },
  now = () => new Date(),
  readPageText = target => readDoubaoTargetText(target),
  probeCdp = async () => {
    try {
      const response = await fetch('http://127.0.0.1:9222/json/version', { signal: AbortSignal.timeout(700) });
      if (!response.ok) return { available: false };
      const info = await response.json();
      if (typeof info.Browser !== 'string' || !info.Browser.startsWith('Chrome/')) return { available: false };
      const targetsResponse = await fetch('http://127.0.0.1:9222/json/list', { signal: AbortSignal.timeout(700) });
      const targets = targetsResponse.ok ? await targetsResponse.json() : [];
      const validTargets = Array.isArray(targets)
        ? targets.filter(x => x && ['page', 'iframe'].includes(x.type)
          && typeof x.url === 'string' && isTrustedDoubaoPageUrl(x.url)
          && typeof x.webSocketDebuggerUrl === 'string')
          .slice(0, 60)
          .map(x => ({ type: x.type, title: String(x.title || '').slice(0, 160), url: x.url.slice(0, 1000), webSocketDebuggerUrl: x.webSocketDebuggerUrl }))
        : [];
      return { available: true, browser: info.Browser.slice(0, 80), pageCount: validTargets.filter(x => x.type === 'page').length, targets: validTargets };
    } catch { return { available: false }; }
  },
} = {}) {
  let cached = null;
  let cachedAt = 0;
  let pending = null;
  return {
    async scan({ force = false } = {}) {
      const timestamp = now().toISOString();
      if (platform !== 'win32') return {
        supported: false, status: 'unsupported-platform', processes: [], checkedAt: timestamp,
        accountDiscovery: 'unavailable',
        message: '本机豆包客户端自动检测目前仅支持 Windows。',
      };
      if (!force && cached && Date.now() - cachedAt < 8000) return structuredClone(cached);
      if (pending) return structuredClone(await pending);
      pending = (async () => {
        try {
          const processes = normalizeProcesses(await runPowerShell(PROCESS_SCRIPT));
          const cdp = processes.length ? await probeCdp() : { available: false };
          let accountState = null;
          if (cdp.available && Array.isArray(cdp.targets)) {
            const quotaTarget = cdp.targets.find(item => {
              try {
                return isTrustedDoubaoPageUrl(item.url)
                  && new URL(item.url).pathname === '/member/quota-balance-detail';
              } catch { return false; }
            });
            const visibleAccountTargets = cdp.targets.filter(item => {
              if (!isTrustedDoubaoPageUrl(item.url) || item === quotaTarget) return false;
              try {
                const url = new URL(item.url);
                // Only inspect the visible account/settings dialog on the Doubao Work shell
                // or its account-settings iframe. Never read chat page body text.
                return (url.protocol === 'doubaowork:' && ['doubaowork-chat', 'doubaowork-launcher'].includes(url.hostname))
                  || (url.protocol === 'https:' && url.hostname === 'www.doubao.com'
                    && url.pathname === '/flow-account/setting-flow-pc');
              } catch { return false; }
            }).slice(0, 4);
            if (quotaTarget) {
              try {
                const quotaText = await readPageText(quotaTarget);
                const identityTexts = [];
                for (const item of visibleAccountTargets) {
                  try {
                    const visibleDialogText = await readPageText(item);
                    if (visibleDialogText) identityTexts.push(visibleDialogText);
                  } catch { /* A closed or unavailable settings dialog is not a scan failure. */ }
                }
                accountState = parseDoubaoAccountState(
                  [quotaText, ...identityTexts].filter(Boolean).join('\\n'),
                  { checkedAt: now().toISOString() },
                );
              } catch {
                accountState = { status: 'unavailable', loginStatus: 'unknown', checkedAt: now().toISOString(), message: '豆包页面已发现，但未能安全读取订阅额度页面。' };
              }
            }
          }
          const result = {
            supported: true,
            status: processes.length ? 'running' : 'not-running',
            processes,
            checkedAt: now().toISOString(),
            accountDiscovery: accountState?.status === 'available' ? 'visible-panel-only' : 'unsupported',
            profileAccess: 'not-attempted',
            cdp: { status: cdp.available ? 'available' : 'not-enabled', browser: cdp.browser || null, pageCount: cdp.pageCount ?? 0, port: 9222 },
            accountState,
            message: !processes.length
              ? '未发现正在运行的豆包桌面客户端。此结果不代表本机未安装客户端。'
              : cdp.available
                ? accountState?.status === 'available' ? '已发现豆包客户端，并读取到订阅额度页面。' : '已发现豆包客户端及本机调试端口；请打开「订阅与额度管理」页面后重新检测。'
                : '已发现豆包客户端，但未检测到本机调试端口。需完全退出客户端后，使用 --remote-debugging-port=9222 参数重新启动。不要添加 --remote-allow-origins=*。',
          };
          cached = result;
          cachedAt = Date.now();
          return structuredClone(result);
        } catch (error) {
          const result = {
            supported: true, status: 'scan-error', processes: [], checkedAt: now().toISOString(),
            accountDiscovery: 'unsupported', profileAccess: 'not-attempted',
            message: error.code === 'ENOENT'
              ? '未找到 PowerShell，无法检测本机豆包客户端。'
              : '本机客户端检测失败，请检查 Windows 系统进程查询权限。',
          };
          cached = result;
          cachedAt = Date.now();
          return structuredClone(result);
        }
      })();
      try { return await pending; } finally { pending = null; }
    },
  };
}

export { normalizeProcesses as normalizeDoubaoProcesses };
