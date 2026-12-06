import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const PROCESS_SCRIPT = String.raw`
$items = @(Get-CimInstance Win32_Process -ErrorAction Stop |
  Where-Object { $_.Name -match '(?i)^doubao(?:ai)?\.exe$|豆包\.exe' -or $_.ExecutablePath -match '(?i)\\Doubao\\|\\豆包\\' } |
  ForEach-Object { [PSCustomObject]@{ pid = [int]$_.ProcessId; process = [string]$_.Name } })
ConvertTo-Json -InputObject $items -Compress
`;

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
          const result = {
            supported: true,
            status: processes.length ? 'running' : 'not-running',
            processes,
            checkedAt: now().toISOString(),
            accountDiscovery: 'unsupported',
            profileAccess: 'not-attempted',
            message: processes.length
              ? '已发现豆包桌面客户端进程；客户端登录身份、套餐和额度尚无法通过受支持接口读取。'
              : '未发现正在运行的豆包桌面客户端。此结果不代表本机未安装客户端。',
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
