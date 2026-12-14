const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('only the development simulator uses the local backend', () => {
  const source = fs.readFileSync(path.join(__dirname, '../.env.js'), 'utf8');
  const cases = [
    ['devtools', 'develop', 'http://127.0.0.1:8483'],
    ['devtools', 'trial', 'https://www.noteflow.vip'],
    ['devtools', 'release', 'https://www.noteflow.vip'],
    ['ios', 'develop', 'https://www.noteflow.vip'],
    ['android', 'release', 'https://www.noteflow.vip'],
  ];
  for (const [platform, envVersion, expected] of cases) {
    const sandbox = {
      module: { exports: {} },
      wx: {
        getDeviceInfo: () => ({ platform }),
        getAccountInfoSync: () => ({ miniProgram: { envVersion } }),
      },
    };
    vm.runInNewContext(source, sandbox);
    assert.equal(sandbox.module.exports.API_BASE, expected, `${platform} / ${envVersion}`);
  }
});

function harness(base, failure, suppressToast = true) {
  const calls = [];
  const toasts = [];
  const sandbox = {
    module: { exports: {} },
    require: name => ({
      '../.env.js': { API_BASE: base, REQUEST_TIMEOUT: 30000 },
      './auth': { clearSession: () => assert.fail('network failure must not erase a session') },
      './contracts': { unwrapResponse: response => response },
    })[name],
    wx: {
      getStorageSync: () => '',
      request: options => { calls.push(options); options.fail(failure); },
      showToast: options => toasts.push(options),
    },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../utils/request.js'), 'utf8'), sandbox);
  return { promise: sandbox.module.exports.request({ url: '/api/auth/wechat-login', method: 'POST', noAuth: true, suppressToast }), calls, toasts };
}

test('unavailable local backend explains how to recover even when toast is suppressed', async () => {
  const failure = { errMsg: 'request:fail net::ERR_CONNECTION_REFUSED' };
  const { promise, calls, toasts } = harness('http://127.0.0.1:8483', failure);
  await assert.rejects(promise, error => error.code === -1 && error.message.includes('启动 NoteFlow 后端') && error.detail === failure);
  assert.equal(toasts.length, 0);
  assert.equal(calls.length, 1);
});

test('timeouts preserve the correct cause in the rejected login error', async () => {
  const { promise, toasts } = harness('http://127.0.0.1:8483', { errMsg: 'request:fail timeout' }, false);
  await assert.rejects(promise, error => error.message.includes('请求超时'));
  assert.equal(toasts[0].title, '请求超时，请稍后重试');
});

test('domain restrictions are distinct from an unavailable backend', async () => {
  const { promise } = harness('https://www.noteflow.vip', { errMsg: 'request:fail url not in domain list' });
  await assert.rejects(promise, error => error.message.includes('域名校验'));
});

test('missing network error detail still rejects instead of throwing in callback', async () => {
  const { promise, calls } = harness('https://www.noteflow.vip', undefined);
  await assert.rejects(promise, error => error.code === -1 && error.message.includes('网络连接失败'));
  assert.equal(calls.length, 1, 'do not silently switch data environments');
});
