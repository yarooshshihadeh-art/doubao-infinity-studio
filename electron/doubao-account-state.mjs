/**
 * Parses only the user-visible Doubao subscription/credit panel text.
 * It never reads cookies, tokens, browser storage, or conversation history.
 */
function amount(value) {
  const parsed = Number(String(value ?? '').replace(/,/g, ''));
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function findLine(lines, predicate, start = 0, limit = 5) {
  for (let i = start; i < Math.min(lines.length, start + limit); i++) {
    if (predicate(lines[i])) return i;
  }
  return -1;
}

export function parseDoubaoAccountState(source, { checkedAt = new Date().toISOString() } = {}) {
  const text = typeof source === 'string' ? source.slice(0, 300_000) : '';
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const normalized = lines.join(' ');
  // The visible Doubao panel renders the aggregate as:
  // "3,016 套餐 0 | 赠送 3,016". The separator is presentation, not a field.
  const summary = normalized.match(/可用额度(?:\s*可用额度)*\s*([\d,]+)\s*套餐\s*([\d,]+)\s*(?:[|｜·]\s*)?赠送\s*([\d,]+)/);
  const packageName = lines.map(line => line.match(/(?:^|\\s)(标准套餐|加强套餐|基础套餐|专业套餐|超级套餐)(?:\\s|$)/)?.[1]).find(Boolean) || null;
  // Account names are read only from the visible account-management list.
  // Doubao Work currently renders each account nickname twice in each row.
  const addAccountIndex = lines.findIndex(line => /添加账号/.test(line));
  const accountListLines = addAccountIndex >= 0 ? lines.slice(Math.max(0, addAccountIndex - 14), addAccountIndex) : [];
  const ignoredAccountLabels = /^(搜索|账号管理|豆包飞书账号管理|个人资料|订阅与额度管理|标准套餐|加强套餐|基础套餐|专业套餐|超级套餐)$/;
  const accountNameCounts = new Map();
  for (const line of accountListLines) {
    if (ignoredAccountLabels.test(line) || /豆包号|^[+\\d* -]+$/.test(line) || line.length > 40) continue;
    accountNameCounts.set(line, (accountNameCounts.get(line) || 0) + 1);
  }
  const visibleAccounts = [...accountNameCounts.entries()]
    .filter(([, count]) => count >= 2)
    .map(([nickname]) => ({ nickname }));
  const idLineIndex = lines.findIndex(line => /豆包号\\s*[:：]/.test(line));
  const currentAccountName = idLineIndex > 0 ? lines[idLineIndex - 1] : null;
  for (const account of visibleAccounts) account.selected = account.nickname === currentAccountName;
  const giftEntries = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/活动赠送额度/.test(lines[i])) continue;
    const expiryIndex = findLine(lines, line => /到期/.test(line), i + 1, 3);
    const usedIndex = findLine(lines, line => /已用\s*[\d,]+\s*\/\s*[\d,]+/.test(line), i + 1, 4);
    if (usedIndex < 0) continue;
    const usage = lines[usedIndex].match(/已用\s*([\d,]+)\s*\/\s*([\d,]+)/);
    const used = amount(usage?.[1]);
    const total = amount(usage?.[2]);
    if (used === null || total === null || used > total) continue;
    giftEntries.push({
      expiresAtLabel: expiryIndex >= 0 ? lines[expiryIndex].replace(/\s*到期\s*/, '').trim() : null,
      used,
      total,
      remaining: total - used,
    });
  }

  let loginStatus = 'unknown';
  if (/豆包号\s*[:：]\s*\d+/.test(normalized) || /退出登录/.test(normalized)) loginStatus = 'logged-in';
  else if (/登录豆包|手机号登录|扫码登录|立即登录/.test(normalized)) loginStatus = 'logged-out';

  if (!summary) {
    return {
      status: 'unavailable', loginStatus, planName: packageName, visibleAccounts, currentAccountName,
      checkedAt, source: 'doubao-visible-subscription-panel',
      message: '未识别到可用额度摘要；请打开豆包「订阅与额度管理」页面后重新检测。',
    };
  }

  const totalAvailable = amount(summary[1]);
  const packageRemaining = amount(summary[2]);
  const giftRemaining = amount(summary[3]);
  if ([totalAvailable, packageRemaining, giftRemaining].some(value => value === null)
    || packageRemaining + giftRemaining !== totalAvailable) {
    return {
      status: 'unavailable', loginStatus, planName: packageName,
      checkedAt, source: 'doubao-visible-subscription-panel',
      message: '额度汇总字段不完整或不一致；未显示推测数值。',
    };
  }
  return {
    status: 'available',
    loginStatus,
    planName: packageName,
    visibleAccounts,
    currentAccountName,
    totalAvailable,
    packageRemaining,
    giftRemaining,
    giftEntries,
    giftDetailsComplete: giftEntries.reduce((sum, item) => sum + item.remaining, 0) === giftRemaining,
    checkedAt,
    source: 'doubao-visible-subscription-panel',
    message: loginStatus === 'unknown'
      ? '已读取额度；当前页面未能确认登录状态。'
      : '已读取豆包套餐与额度信息。',
  };
}
