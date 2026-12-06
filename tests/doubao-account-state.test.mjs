import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDoubaoAccountState } from '../electron/doubao-account-state.mjs';

const panel = `小张不胜
豆包号：965584760
账号管理
标准套餐
订阅与额度管理
可用额度
3,016 套餐 0 | 赠送 3,016
活动赠送额度
12月15日 12:06 到期
已用 184/200
活动赠送额度
12月18日 18:16 到期
已用 0/200
活动赠送额度
12月21日 17:31 到期
已用 0/200
活动赠送额度
12月23日 21:59 到期
已用 0/400
标准套餐
12月11日 15:40 到期
已用 2,100/2,100`;

test('parses plan, aggregate balances, and individual gift-credit expiry rows', () => {
  const result = parseDoubaoAccountState(panel, { checkedAt: '2026-12-06T00:00:00.000Z' });
  assert.equal(result.status, 'available');
  assert.equal(result.loginStatus, 'logged-in');
  assert.equal(result.planName, '标准套餐');
  assert.equal(result.totalAvailable, 3016);
  assert.equal(result.packageRemaining, 0);
  assert.equal(result.giftRemaining, 3016);
  assert.equal(result.giftEntries.length, 4);
  assert.deepEqual(result.giftEntries[0], { expiresAtLabel: '12月15日 12:06', used: 184, total: 200, remaining: 16 });
  assert.equal(result.giftDetailsComplete, false, 'visible rows need not include all gift credits');
});

test('detects a logged-out login page without inventing quota balances', () => {
  const result = parseDoubaoAccountState('登录豆包\n手机号登录\n扫码登录');
  assert.equal(result.status, 'unavailable');
  assert.equal(result.loginStatus, 'logged-out');
  assert.equal(result.totalAvailable, undefined);
});

test('does not infer logout when the page contains no explicit login/logout evidence', () => {
  const result = parseDoubaoAccountState('标准套餐\n可用额度\n3,016 套餐 0 赠送 3,016');
  assert.equal(result.loginStatus, 'unknown');
  assert.equal(result.status, 'available');
});

test('rejects malformed usage rows and bounds the input size', () => {
  const result = parseDoubaoAccountState('豆包号：123\n可用额度\n10 套餐 0 赠送 10\n活动赠送额度\n已用 12/10');
  assert.equal(result.giftEntries.length, 0);
  assert.equal(result.loginStatus, 'logged-in');
});
