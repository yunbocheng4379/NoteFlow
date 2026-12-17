const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const auth = require('../utils/auth');

async function withMockWechat(response, run) {
  const previousWx = global.wx;
  const previousGetApp = global.getApp;
  const storage = new Map();
  const app = { globalData: { token: '', isLoggedIn: false, userInfo: null, credits: 0 } };
  const requests = [];

  global.getApp = () => app;
  global.wx = {
    getStorageSync: (key) => storage.get(key) || '',
    setStorageSync: (key, value) => storage.set(key, value),
    removeStorageSync: (key) => storage.delete(key),
    login: ({ success }) => success({ code: 'mini-program-code' }),
    request: (options) => {
      requests.push(options);
      options.success(response);
    },
  };

  try {
    return await run({ app, requests, storage });
  } finally {
    global.wx = previousWx;
    global.getApp = previousGetApp;
  }
}

test('wechat login sends a code and persists the system token', async () => {
  await withMockWechat(
    { statusCode: 200, data: { code: 0, msg: 'success', data: { token: 'wechat-jwt', user: { id: 7 } } } },
    async ({ app, requests, storage }) => {
      const user = await auth.wechatLogin();

      assert.equal(user.id, 7);
      assert.equal(requests.length, 1);
      assert.match(requests[0].url, /\/api\/auth\/wechat-login$/);
      assert.deepEqual(requests[0].data, { code: 'mini-program-code' });
      assert.equal(requests[0].header.Authorization, undefined);
      assert.equal(storage.get('access_token'), 'wechat-jwt');
      assert.equal(app.globalData.token, 'wechat-jwt');
    },
  );
});

test('production WeChat success saves the session and opens phone binding', async () => {
  await withMockWechat(
    { statusCode: 200, data: { code: 0, msg: 'success', data: { token: 'wechat-jwt', user: { id: 7, phone: null } } } },
    async ({ storage }) => {
      let page;
      let visited;
      wx.redirectTo = ({ url }) => { visited = url; };
      const source = fs.readFileSync(path.join(__dirname, '../pages/login/login.js'), 'utf8');
      vm.runInNewContext(source, {
        require: () => auth,
        wx,
        Page: definition => { page = definition; },
      });
      page.setData = data => Object.assign(page.data, data);

      await page.onWechatLogin();

      assert.equal(page.data.error, '');
      assert.equal(storage.get('access_token'), 'wechat-jwt');
      assert.equal(visited, '/pages/account/account?afterLogin=1');
    },
  );
});

test('account login sends the account/password contract and persists the system token', async () => {
  await withMockWechat(
    { statusCode: 200, data: { code: 200, data: { token: 'account-jwt', user: { id: 8 } } } },
    async ({ app, requests, storage }) => {
      const user = await auth.emailLogin('person@example.com', 'correct-password');

      assert.equal(user.id, 8);
      assert.equal(requests.length, 1);
      assert.match(requests[0].url, /\/api\/auth\/login$/);
      assert.deepEqual(requests[0].data, {
        account: 'person@example.com',
        password: 'correct-password',
      });
      assert.equal(requests[0].header.Authorization, undefined);
      assert.equal(storage.get('access_token'), 'account-jwt');
      assert.equal(app.globalData.token, 'account-jwt');
    },
  );
});

test('SMS login requests a login code and opens the existing account session', async () => {
  await withMockWechat(
    { statusCode: 200, data: { code: 200, data: { token: 'phone-jwt', user: { id: 10 } } } },
    async ({ requests, storage }) => {
      const phone = '13800138000';
      await auth.sendCode(phone);
      const user = await auth.phoneLogin(phone, '123456');

      assert.equal(user.id, 10);
      assert.equal(storage.get('access_token'), 'phone-jwt');
      assert.match(requests[0].url, /\/api\/auth\/send-code$/);
      assert.deepEqual(requests[0].data, { target: phone, target_type: 'phone', purpose: 'login' });
      assert.match(requests[1].url, /\/api\/auth\/login-by-code$/);
      assert.deepEqual(requests[1].data, { target: phone, target_type: 'phone', code: '123456' });
      assert.ok(requests.every(request => !request.header.Authorization));
    },
  );
});

test('phone binding requests a separate code under the signed-in account', async () => {
  await withMockWechat(
    { statusCode: 200, data: { code: 200, data: { sent: true } } },
    async ({ requests, storage }) => {
      storage.set('access_token', 'bound-jwt');
      await auth.sendCode('13800138000', 'bind');

      assert.deepEqual(requests[0].data, { target: '13800138000', target_type: 'phone', purpose: 'bind' });
      assert.equal(requests[0].header.Authorization, 'Bearer bound-jwt');
    },
  );
});

test('wechat login errors are rendered even before the account fallback is opened', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../pages/login/login.wxml'), 'utf8');
  const fallbackStart = wxml.indexOf('wx:if="{{!fallbackVisible}}"');
  const errorIndex = wxml.indexOf('class="form-error"');
  const accountButtonIndex = wxml.indexOf('class="account-button"');

  assert.notEqual(fallbackStart, -1);
  assert.notEqual(errorIndex, -1);
  assert.notEqual(accountButtonIndex, -1);
  assert.ok(errorIndex > accountButtonIndex, 'login error must be outside the account form');
});

test('home defers protected configuration until a token is available', () => {
  const source = fs.readFileSync(path.join(__dirname, '../pages/home/home.js'), 'utf8');

  const onLoad = source.match(/onLoad\(\)\s*\{([\s\S]*?)\n  \},/)?.[1];
  assert.ok(onLoad);
  assert.doesNotMatch(onLoad, /loadConfig\(/);
  assert.match(source, /if \(token\) this\.loadConfig\(\)/);
});

test('core pages consume the direct service exports', () => {
  const expectations = [
    ['../pages/home/home.js', /const noteApi = require\('\.\.\/\.\.\/services\/note'\);/],
    ['../pages/tasks/tasks.js', /const noteApi = require\('\.\.\/\.\.\/services\/note'\);/],
    ['../pages/note-detail/note-detail.js', /const noteApi = require\('\.\.\/\.\.\/services\/note'\);/],
    ['../pages/note-detail/note-detail.js', /const chatApi = require\('\.\.\/\.\.\/services\/chat'\);/],
    ['../pages/note-detail/note-detail.js', /const markdownParser = require\('\.\.\/\.\.\/utils\/markdown-parser'\);/],
    ['../pages/profile/profile.js', /const profileApi = require\('\.\.\/\.\.\/services\/profile'\);/],
    ['../pages/profile/profile.js', /const noteApi = require\('\.\.\/\.\.\/services\/note'\);/],
  ];

  for (const [relativePath, pattern] of expectations) {
    const source = fs.readFileSync(path.join(__dirname, relativePath), 'utf8');
    assert.match(source, pattern, `${relativePath} must use a direct service export`);
  }
});

test('login entry views use native navigation and canonical tap bindings', () => {
  const expectations = [
    ['../pages/profile/profile.wxml', /<navigator[^>]+class="login-card(?: [^"]*)?"[^>]+url="\/pages\/login\/login"/],
    ['../pages/tasks/tasks.wxml', /<navigator[^>]+class="login-card(?: [^"]*)?"[^>]+url="\/pages\/login\/login"/],
    ['../pages/home/home.wxml', /<navigator wx:if="\{\{!isLoggedIn\}\}"[^>]+url="\/pages\/login\/login"/s],
    ['../pages/login/login.wxml', /bindtap="onWechatLogin"/],
    ['../pages/login/login.wxml', /bindtap="onShowFallback"/],
    ['../pages/login/login.wxml', /bindtap="onAccountLogin"/],
    ['../pages/login/login.wxml', /bindtap="onPhoneLogin"/],
  ];

  for (const [relativePath, pattern] of expectations) {
    const source = fs.readFileSync(path.join(__dirname, relativePath), 'utf8');
    assert.match(source, pattern, `${relativePath} must use bindtap for interactive login flow`);
  }
});

test('profile login navigation reports a navigation failure', () => {
  const source = fs.readFileSync(path.join(__dirname, '../pages/profile/profile.js'), 'utf8');

  assert.match(
    source,
    /wx\.navigateTo\(\{\s*url: ['"]\/pages\/login\/login['"],\s*fail:/s,
    'profile login navigation must expose failures to the user',
  );
});
