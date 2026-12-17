const noteApi = require('../../services/note');
const pollingManager = require('../../utils/task-polling');
const { normalizeTask } = require('../../utils/contracts');
const { openNote } = require('../../utils/navigation');
const { getAccessToken, onSessionCleared } = require('../../utils/auth');

function filterTasks(tasks, filter, keyword = '') {
  const terms = keyword.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return tasks.filter((task) => {
    const matchesStatus = filter === 'all' || task.status === filter || (filter === 'processing' && !task.terminal);
    if (!matchesStatus) return false;
    const searchable = [task.title, task.platform, task.model_name, task.video_url].join(' ').toLowerCase();
    return terms.every((term) => searchable.includes(term));
  });
}

Page({
  data: {
    tasks: [],
    filteredTasks: [],
    filter: 'all',
    keyword: '',
    retrying: {},
    filters: [
      { key: 'all', label: '全部' },
      { key: 'processing', label: '生成中' },
      { key: 'success', label: '已完成' },
      { key: 'failed', label: '失败' },
    ],
    loading: false,
    loadError: '',
    isLoggedIn: false,
  },

  onLoad() {
    this._unsubscribeSession = onSessionCleared(() => this.syncSession(''));
    this.syncSession(getAccessToken());
  },

  onShow() {
    this._visible = true;
    const token = getAccessToken();
    this.syncSession(token);
    if (token) this.loadTasks();
  },

  syncSession(token) {
    if ((this._token || '') === token) return;
    this.stopRefresh();
    this.stopPagePolling();
    this._token = token;
    this._hasLoaded = false;
    this.setData({ isLoggedIn: Boolean(token), tasks: [], filteredTasks: [], filter: 'all', keyword: '', retrying: {}, loading: Boolean(token), loadError: '' });
  },

  onHide() {
    this._visible = false;
    this.stopRefresh();
    this.stopPagePolling();
  },

  onUnload() {
    this._unsubscribeSession?.();
    this.onHide();
  },

  async onPullDownRefresh() {
    if (this._pullRefresh) return;
    const refresh = this.loadTasks();
    this._pullRefresh = refresh;
    try {
      await refresh;
    } finally {
      if (this._pullRefresh === refresh) this.stopRefresh();
    }
  },

  stopRefresh() {
    if (!this._pullRefresh) return;
    this._pullRefresh = null;
    wx.stopPullDownRefresh();
  },

  async loadTasks() {
    const token = this._token;
    if (!token) return;
    if (this._taskRequest?.token === token) return this._taskRequest.promise;
    if (!this._hasLoaded && !this.data.loading) this.setData({ loading: true, loadError: '' });

    const request = { token, promise: this.refreshTasks(token) };
    this._taskRequest = request;
    try {
      await request.promise;
    } finally {
      if (this._taskRequest === request) this._taskRequest = null;
    }
  },

  async refreshTasks(token) {
    try {
      const tasks = await noteApi.listTasks({}, { suppressToast: true });
      if (token !== wx.getStorageSync('access_token')) return;
      const listChanged = !this._hasLoaded || JSON.stringify(tasks) !== JSON.stringify(this.data.tasks);
      if (listChanged) this.updateTasks(tasks);
    } catch (error) {
      if (token !== wx.getStorageSync('access_token')) return;
      if (!this._hasLoaded) this.setData({ loading: false, loadError: error.message || '笔记加载失败，请重试' });
      else if (this._pullRefresh && this._visible) wx.showToast({ title: '笔记刷新失败，请重试', icon: 'none' });
    }
    if (this._visible) this.startPagePolling(this.data.tasks);
  },

  updateTasks(tasks) {
    if (this._visible) {
      const pendingIds = new Set(tasks.filter((task) => !task.terminal).map((task) => task.id));
      this.data.tasks.filter((task) => !task.terminal && !pendingIds.has(task.id))
        .forEach((task) => pollingManager.stop(task.id));
    }
    this._hasLoaded = true;
    this.setData({ tasks, filteredTasks: filterTasks(tasks, this.data.filter, this.data.keyword), loading: false, loadError: '' });
  },

  onRetry() {
    this.loadTasks();
  },

  onSearch(event) {
    const keyword = event.detail.value;
    this.setData({ keyword, filteredTasks: filterTasks(this.data.tasks, this.data.filter, keyword) });
  },

  async onRetryTask(event) {
    const id = event.currentTarget.dataset.id;
    const token = this._token;
    if (!token || this.data.retrying[id]) return;
    this.setData({ retrying: { ...this.data.retrying, [id]: true } });
    try {
      const result = await noteApi.retryTask(id);
      if (getAccessToken() !== token) return;
      if (!result?.task_id) throw new Error('未能创建重试任务');
      this.setData({ filter: 'all', keyword: '' });
      if (this._taskRequest?.token === token) await this._taskRequest.promise;
      if (getAccessToken() !== token) return;
      await this.loadTasks();
      if (getAccessToken() === token) {
        this.setData({ filteredTasks: filterTasks(this.data.tasks, 'all') });
        wx.showToast({ title: '已按原设置重新排队', icon: 'none' });
      }
    } catch (error) {
      if (getAccessToken() === token) wx.showToast({ title: error.message || '重试失败，请稍后再试', icon: 'none' });
    } finally {
      if (getAccessToken() === token) this.setData({ retrying: { ...this.data.retrying, [id]: false } });
    }
  },

  onFilterChange(event) {
    const filter = event.currentTarget.dataset.filter;
    if (filter !== this.data.filter) this.setData({ filter, filteredTasks: filterTasks(this.data.tasks, filter, this.data.keyword) });
  },

  startPagePolling(tasks) {
    tasks.filter((task) => !task.terminal).forEach((task) => {
      pollingManager.start(task.id, (result) => {
        if (!this._visible || this._token !== wx.getStorageSync('access_token')) return;
        const nextTasks = this.data.tasks.map((item) => {
          if (item.id !== task.id) return item;
          const updated = { ...item, status: result?.status || item.status, message: result?.message || item.message };
          return normalizeTask(updated);
        });
        if (JSON.stringify(nextTasks) !== JSON.stringify(this.data.tasks)) {
          this.setData({ tasks: nextTasks, filteredTasks: filterTasks(nextTasks, this.data.filter, this.data.keyword) });
          if (result?.status && normalizeTask(result).terminal) this.loadTasks();
        }
      });
    });
  },

  stopPagePolling() {
    this.data.tasks.filter((task) => !task.terminal).forEach((task) => pollingManager.stop(task.id));
  },

  onTaskTap(event) {
    const task = event.detail?.task;
    if (!task) return;
    if (task.status === 'success') {
      openNote(task.id || task.task_id);
    } else if (task.status === 'failed') {
      wx.showToast({ title: task.message || '这份笔记生成失败', icon: 'none' });
    } else {
      wx.showToast({ title: task.statusLabel || '笔记正在生成中', icon: 'none' });
    }
  },

  onTaskLongPress(event) {
    const task = event.detail?.task;
    if (!task?.id) return;
    wx.showActionSheet({
      itemList: ['删除笔记'],
      itemColor: '#C66B5D',
      success: async ({ tapIndex }) => {
        if (tapIndex !== 0) return;
        try {
          await noteApi.deleteTask(task.id);
          pollingManager.stop(task.id);
          const tasks = this.data.tasks.filter((item) => item.id !== task.id);
          this.setData({ tasks, filteredTasks: filterTasks(tasks, this.data.filter, this.data.keyword) });
          wx.showToast({ title: '已删除', icon: 'success' });
        } catch (error) {
          wx.showToast({ title: error.message || '删除失败，请重试', icon: 'none' });
        }
      },
    });
  },

  onGoHome() {
    wx.switchTab({ url: '/pages/home/home' });
  },

  onGoLogin() {
    wx.navigateTo({ url: '/pages/login/login' });
  },

  onShareAppMessage() {
    return { title: '我的笔记 · NoteFlow', path: '/pages/tasks/tasks' };
  },
});
