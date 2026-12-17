const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { buildGeneratePayload } = require('../utils/contracts');

function loadScript(relativePath, modules, globals = {}) {
  const filename = path.join(__dirname, '..', relativePath);
  const context = {
    module: { exports: {} },
    require: name => {
      if (!(name in modules)) throw new Error(`Unexpected dependency: ${name}`);
      return modules[name];
    },
    ...globals,
  };
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), context, { filename });
  return context.module.exports;
}

test('preview and generation use backend fields and a user-accessible model', async () => {
  const calls = [];
  const request = async options => {
    calls.push(options);
    if (options.url === '/api/model_list') return [
      { id: 1, model_name: 'deepseek-flash', provider_id: 'deepseek', api_key: 'private', base_url: 'https://example.test' },
      { id: 2, model_name: 'unavailable' },
    ];
    if (options.url === '/api/video_info') return { cover_url: 'http://i0.hdslb.com/cover.jpg', duration: 311.4 };
    return { task_id: 'task-1' };
  };
  const { modelApi } = loadScript('services/model.js', { '../utils/request': { request } });
  const note = loadScript('services/note.js', {
    '../utils/request': { request },
    '../.env.js': { API_BASE: 'https://noteflow.test' },
    '../utils/auth': {},
    '../utils/markdown-parser': require('../utils/markdown-parser'),
    '../utils/contracts': require('../utils/contracts'),
    '../utils/platform-detector': require('../utils/platform-detector'),
  });
  const models = await modelApi.getAvailableModels();
  assert.equal(models.length, 1);
  assert.deepEqual({ ...models[0] }, { id: 1, name: 'deepseek-flash', provider_id: 'deepseek' });
  const url = 'https://www.bilibili.com/video/BV1Mdnh6ZEZi/';
  const preview = await note.getVideoInfo(url);
  await note.generateNote({ url, platform: 'bilibili', model: models[0] });
  assert.equal(calls[0].url, '/api/model_list');
  assert.equal(calls[1].data.video_url, url);
  assert.equal(calls[1].data.platform, 'bilibili');
  assert.equal(preview.cover_url, 'https://i0.hdslb.com/cover.jpg');
  assert.equal(calls[2].data.model_name, 'deepseek-flash');
  assert.equal(calls[2].data.provider_id, 'deepseek');
  assert.equal('api_key' in calls[2].data, false);
  assert.equal(calls[2].data.quality, 'medium');
  assert.equal(buildGeneratePayload({ model: { model_name: 'native-name' } }).model_name, 'native-name');
});

test('returning to Notes preserves the selected filter and rendered cards during refresh', async () => {
  let page;
  const first = [{ id: 'done', status: 'success', terminal: true }];
  let failRefresh;
  let calls = 0;
  let stoppedRefreshes = 0;
  loadScript('pages/tasks/tasks.js', {
    '../../services/note': {
      listTasks: () => ++calls === 1
        ? Promise.resolve(first)
        : new Promise((_, reject) => { failRefresh = reject; }),
    },
    '../../utils/task-polling': { start() {}, stop() {} },
    '../../utils/contracts': require('../utils/contracts'),
    '../../utils/navigation': {},
    '../../utils/auth': { getAccessToken: () => 'test-session' },
  }, {
    wx: {
      getStorageSync: () => 'test-session',
      showToast() {},
      stopPullDownRefresh() { stoppedRefreshes += 1; },
    },
    Page: (definition) => {
      page = { ...definition, setData(patch) { Object.assign(this.data, patch); } };
    },
  });

  page.onShow();
  await page.loadTasks();
  page.onFilterChange({ currentTarget: { dataset: { filter: 'success' } } });
  page.onHide();
  page.onShow();
  page.onHide();
  page.onShow();
  assert.equal(calls, 2);
  assert.equal(page.data.loading, false);
  assert.equal(page.data.filter, 'success');
  assert.equal(page.data.filteredTasks[0].id, 'done');
  const refresh = page.onPullDownRefresh();
  assert.equal(stoppedRefreshes, 0);
  assert.equal(calls, 2);
  failRefresh(new Error('offline'));
  await refresh;
  assert.equal(stoppedRefreshes, 1);
  assert.equal(page.data.loadError, '');
  assert.equal(page.data.filteredTasks[0].id, 'done');
});

test('an old Notes request cannot populate a newly signed-in account', async () => {
  let page;
  let token = 'first-session';
  const requests = [];
  loadScript('pages/tasks/tasks.js', {
    '../../services/note': { listTasks: () => new Promise((resolve) => requests.push(resolve)) },
    '../../utils/task-polling': { start() {}, stop() {} },
    '../../utils/contracts': require('../utils/contracts'),
    '../../utils/navigation': {},
    '../../utils/auth': { getAccessToken: () => token },
  }, {
    wx: { getStorageSync: () => token },
    Page: (definition) => {
      page = { ...definition, setData(patch) { Object.assign(this.data, patch); } };
    },
  });

  page.onShow();
  const oldRequest = page.loadTasks();
  token = 'second-session';
  page.onShow();
  requests[0]([{ id: 'old-note', status: 'success', terminal: true }]);
  await oldRequest;
  assert.equal(page.data.tasks.length, 0);

  requests[1]([{ id: 'new-note', status: 'success', terminal: true }]);
  await page.loadTasks();
  assert.equal(page.data.filteredTasks[0].id, 'new-note');
});

test('logout updates the home, notes and tools tabs once and leaves guest switches idle', () => {
  let token = 'signed-in';
  const app = { globalData: { token, credits: 100, userInfo: { username: 'demo' } } };
  const wx = {
    getStorageSync: () => token,
    removeStorageSync: (key) => { if (key === 'access_token') token = ''; },
  };
  const getApp = () => app;
  const contracts = require('../utils/contracts');
  const auth = loadScript('utils/auth.js', { './contracts': contracts }, { wx, getApp });
  const protectedCall = () => assert.fail('guest tabs must not send protected requests');
  const modules = {
    '../../services/note': { listTasks: protectedCall },
    '../../services/profile': { getProfile: protectedCall },
    '../../services/model': { modelApi: { getAvailableModels: protectedCall } },
    '../../utils/auth': auth,
    '../../utils/contracts': contracts,
    '../../utils/navigation': {},
    '../../utils/platform-detector': {},
    '../../utils/task-polling': {},
  };

  const pages = ['home', 'tasks', 'tools'].map(name => {
    let page;
    loadScript(`pages/${name}/${name}.js`, modules, {
      wx, getApp,
      Page: (definition) => {
        page = { ...definition, updates: 0, setData(patch) { this.updates += 1; Object.assign(this.data, patch); } };
      },
    });
    page.onLoad();
    return page;
  });
  auth.clearSession();
  for (const page of pages) {
    assert.equal(page.data.isLoggedIn ?? page.data.signedIn, false);
    assert.equal(page.updates, 2);
    page.onShow();
    page.onShow();
    assert.equal(page.updates, 2);
    page.onUnload();
  }
});

test('note and account navigation show a message when the page cannot open', () => {
  const paths = [];
  const messages = [];
  const { openNote, openAccount } = loadScript('utils/navigation.js', {}, {
    wx: {
      navigateTo: (options) => paths.push(options),
      showToast: ({ title }) => messages.push(title),
    },
  });
  openNote('note-with-#');
  openNote('note-with-#');
  assert.equal(paths.length, 1);
  paths[0].fail();
  paths[0].complete();
  openAccount();
  paths[1].fail();
  paths[1].complete();
  openNote();

  assert.deepEqual(paths.map(({ url }) => url), [
    '/pages/note-detail/note-detail?id=note-with-%23',
    '/pages/account/account',
  ]);
  assert.match(messages[0], /笔记详情打开失败/);
  assert.match(messages[1], /账号与安全页面打开失败/);
  assert.match(messages[2], /找不到这份笔记/);
});

function pollingHarness(request, maxAttempts = 1) {
  const timers = [];
  const manager = loadScript('utils/task-polling.js', {
    '../.env.js': { POLLING_INTERVAL: 3000, MAX_POLLING_ATTEMPTS: maxAttempts },
    './request': { request },
    './contracts': require('../utils/contracts'),
  }, {
    setTimeout: fn => { timers.push(fn); return timers.length; },
    clearTimeout: () => {},
  });
  return { manager, timers };
}

test('success on the last poll is delivered once without a following timeout', async () => {
  const { manager, timers } = pollingHarness(async () => ({ status: 'SUCCESS' }));
  const events = [];
  manager.start('t1', result => events.push(result.status));
  await new Promise(setImmediate);
  assert.deepEqual(events, ['SUCCESS']);
  assert.equal(manager.activeCount, 0);
  assert.equal(timers.length, 0);
});

test('cancelled in-flight polling cannot update a resumed page', async () => {
  let resolve;
  const pending = new Promise(done => { resolve = done; });
  const { manager, timers } = pollingHarness(() => pending, 10);
  const events = [];
  manager.start('t1', result => events.push(result));
  manager.pauseAll();
  resolve({ status: 'SUCCESS' });
  await new Promise(setImmediate);
  assert.equal(events.length, 0);
  assert.equal(timers.length, 0);
});

test('network failures at the polling limit notify the page', async () => {
  const { manager } = pollingHarness(async () => { throw new Error('offline'); });
  const events = [];
  manager.start('t1', result => events.push(result.status));
  await new Promise(setImmediate);
  assert.deepEqual(events, ['TIMEOUT']);
  assert.equal(manager.activeCount, 0);
});

test('retrying Q&A sends one question and preserves prior successful history', async () => {
  const calls = [];
  let page;
  const model = { name: 'deepseek-flash', provider_id: 'deepseek' };
  loadScript('pages/note-detail/note-detail.js', {
    '../../services/note': {},
    '../../services/share': {},
    '../../services/chat': { ask: async payload => { calls.push(payload); return { answer: 'answer' }; } },
    '../../services/model': { modelApi: {} },
    '../../utils/markdown-parser': {},
  }, { Page: definition => { page = definition; } });
  page.data = {
    ...page.data, noteId: 't1', chatIndexed: true, chatModel: model,
    chatMessages: [
      { role: 'user', content: 'first' },
      { role: 'assistant', content: 'first answer' },
      { role: 'user', content: 'retry question' },
    ],
  };
  page.setData = updates => Object.assign(page.data, updates);
  page.onRetryChat();
  await new Promise(setImmediate);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].question, 'retry question');
  assert.equal(calls[0].providerId, 'deepseek');
  assert.equal(calls[0].history.length, 2);
  assert.equal(page.data.chatMessages.filter(m => m.content === 'retry question').length, 1);
});

test('video previews display fractional durations as whole seconds', () => {
  let component;
  loadScript('components/video-preview/video-preview.js', {}, { Component: definition => { component = definition; } });
  const state = {};
  component.observers.videoInfo.call({ setData: values => Object.assign(state, values) }, { duration: 311.4, platform: 'bilibili' });
  assert.equal(state.durationText, '5:11');
});

test('local media upload sends a private reference to the normal generation flow', async () => {
  const calls = [];
  const progress = [];
  const note = loadScript('services/note.js', {
    '../utils/request': { request: async options => { calls.push(options); return { task_id: 'task-local' }; } },
    '../.env.js': { API_BASE: 'https://noteflow.test' },
    '../utils/auth': { getAccessToken: () => 'test-session' },
    '../utils/markdown-parser': require('../utils/markdown-parser'),
    '../utils/contracts': require('../utils/contracts'),
    '../utils/platform-detector': require('../utils/platform-detector'),
  }, {
    wx: {
      uploadFile(options) {
        calls.push(options);
        queueMicrotask(() => options.success({
          statusCode: 200, data: JSON.stringify({ code: 0, data: { url: 'media://sample/source.wav' } }),
        }));
        return { onProgressUpdate: listener => listener({ progress: 76 }) };
      },
    },
    queueMicrotask,
  });
  const uploaded = await note.uploadMedia({ path: 'wxfile://upload', name: '录音.wav' }, value => progress.push(value));
  await note.generateNote({ url: uploaded.url, platform: 'local', model: { name: 'model', provider_id: 'provider' } });
  assert.equal(calls[0].url, 'https://noteflow.test/api/note-media');
  assert.equal(calls[0].formData.original_name, '录音.wav');
  assert.equal(calls[0].header.Authorization, 'Bearer test-session');
  assert.equal(calls[1].data.video_url, 'media://sample/source.wav');
  assert.deepEqual(progress, [76]);
});

test('knowledge Q&A handles citation events and business errors from the text endpoint', async () => {
  const calls = [];
  let payload = [
    { type: 'sources', sources: [{ task_id: 'note-1', title: '原文' }] },
    { type: 'delta', content: '重点' },
    { type: 'delta', content: '。' },
    { type: 'done' },
  ].map(event => `data: ${JSON.stringify(event)}\r\n\r\n`).join('');
  const kb = loadScript('subpackages/knowledge-base/services/knowledge-base.js', {
    '../../../utils/request': { request: async options => { calls.push(options); return payload; } },
    '../../../utils/contracts': require('../utils/contracts'),
  });
  const result = await kb.ask({ collection_id: 2, question: '重点是什么？' });
  assert.equal(calls[0].dataType, 'text');
  assert.equal(calls[0].data.collection_id, 2);
  assert.equal(result.content, '重点。');
  assert.equal(result.sources[0].task_id, 'note-1');
  payload = JSON.stringify({ code: 400, msg: '合集没有可供提问的笔记' });
  await assert.rejects(() => kb.ask({ collection_id: 2 }), /合集没有可供提问的笔记/);
});
