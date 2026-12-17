const { parseUrl } = require('../../utils/platform-detector');
const noteApi = require('../../services/note');
const { modelApi } = require('../../services/model');
const profileApi = require('../../services/profile');
const pollingManager = require('../../utils/task-polling');
const { mapTaskStatus } = require('../../utils/contracts');
const { openNote } = require('../../utils/navigation');
const { getAccessToken, onSessionCleared } = require('../../utils/auth');
const app = getApp();
const CONFIG_REFRESH_MS = 30_000;

Page({
  data: {
    videoUrl: '', urlParsed: false, urlLoading: false, urlError: '', videoInfo: null,
    localMedia: null, uploadProgress: 0, uploading: false, uploadError: '',
    models: [], styles: [], selectedModel: null, selectedStyle: null, modelsLoading: false, configError: '',
    modelSelectorVisible: false, recentTasks: [], submitting: false,
    pendingTaskId: '', pendingTaskStatus: 'pending', pendingTaskLabel: '排队中', taskProgress: 12,
    credits: 0, isLoggedIn: false,
  },

  onLoad() {
    this._unsubscribeSession = onSessionCleared(() => this.syncSession(''));
    this.syncSession(getAccessToken());
  },

  onShow() {
    this._visible = true;
    const token = getAccessToken();
    this.syncSession(token);
    if (token && token === app.globalData.token && this.data.credits !== app.globalData.credits) {
      this.setData({ credits: app.globalData.credits });
    }
    if (token) this.loadConfig();
    if (token && this.data.videoUrl && !this.data.urlParsed && !this.data.urlError && !this.data.urlLoading) {
      this.parseVideoUrl();
    }
    if (token && this.data.pendingTaskId) this.startPolling(this.data.pendingTaskId);
    if (token) {
      this.loadRecentTasks(token);
      this.refreshCredits();
    }
  },

  syncSession(token) {
    if ((this._configToken || '') === token) return;
    if (this._parseTimer) clearTimeout(this._parseTimer);
    if (this.data.pendingTaskId) pollingManager.stop(this.data.pendingTaskId);
    this._selectedFile = null;
    this._configToken = token;
    this._configLoadedAt = 0;
    const credits = token && token === app.globalData.token ? app.globalData.credits || 0 : 0;
    this.setData({
      isLoggedIn: Boolean(token), credits, recentTasks: [], models: [], selectedModel: null,
      styles: [], selectedStyle: null, modelsLoading: false, configError: '', pendingTaskId: '',
      modelSelectorVisible: false, submitting: false, localMedia: null, uploading: false, uploadError: '', uploadProgress: 0, urlParsed: false, urlLoading: false, urlError: '', videoInfo: null,
    });
  },

  onUnload() {
    this._unsubscribeSession?.();
    this.onHide();
  },

  onHide() {
    this._visible = false;
    if (this._parseTimer) clearTimeout(this._parseTimer);
    if (this.data.pendingTaskId) pollingManager.stop(this.data.pendingTaskId);
  },

  async loadConfig() {
    const token = wx.getStorageSync('access_token');
    if (!token || this._configLoadingToken === token) return;
    if (this._configLoadedAt && Date.now() - this._configLoadedAt < CONFIG_REFRESH_MS) return;
    this._configLoadingToken = token;
    if (!this.data.models.length) this.setData({ configError: '', modelsLoading: true });
    try {
      const results = await Promise.all([
        modelApi.getAvailableModels(), modelApi.getNoteStyles().catch(() => []),
      ]);
      const models = results[0];
      const stylesResult = results[1];
      if (token !== wx.getStorageSync('access_token')) return;
      const styles = Array.isArray(stylesResult) ? stylesResult : [];
      const selectedModel = models.find(model => model.id === this.data.selectedModel?.id) || models[0] || null;
      const selectedStyle = styles.find(style => style.id === this.data.selectedStyle?.id) || styles[0] || null;
      this._configLoadedAt = Date.now();
      this.setData({ models, styles, selectedModel, selectedStyle, modelsLoading: false, configError: '' });
    } catch (error) {
      if (token === wx.getStorageSync('access_token') && !this.data.models.length) {
        this.setData({ modelsLoading: false, configError: error.message || '模型列表加载失败' });
      }
    } finally {
      if (this._configLoadingToken === token) this._configLoadingToken = null;
    }
  },

  async loadRecentTasks(token) {
    if (this._recentLoadingToken === token) return;
    this._recentLoadingToken = token;
    try {
      const tasks = await noteApi.listTasks({}, { suppressToast: true });
      if (token !== wx.getStorageSync('access_token')) return;
      const recentTasks = tasks.slice(0, 3);
      if (JSON.stringify(recentTasks) !== JSON.stringify(this.data.recentTasks)) this.setData({ recentTasks });
    } catch { /* Keep the latest successful list during a background refresh. */ }
    finally {
      if (this._recentLoadingToken === token) this._recentLoadingToken = null;
    }
  },

  async refreshCredits() {
    const token = wx.getStorageSync('access_token');
    if (!token || this._creditsLoadingToken === token) return;
    this._creditsLoadingToken = token;
    try {
      const profile = await profileApi.getProfile();
      if (token !== wx.getStorageSync('access_token')) return;
      const credits = Number(profile?.credits || 0);
      if (credits !== this.data.credits) this.setData({ credits });
      app.globalData.credits = credits;
    } catch { /* Profile is secondary to the generation flow. */ }
    finally {
      if (this._creditsLoadingToken === token) this._creditsLoadingToken = null;
    }
  },

  onUrlInput(event) {
    const videoUrl = event.detail.value;
    this.setData({ videoUrl, urlParsed: false, urlLoading: false, urlError: '', videoInfo: null });
    if (this._parseTimer) clearTimeout(this._parseTimer);
    if (videoUrl.trim().length >= 5) this._parseTimer = setTimeout(() => this.parseVideoUrl(), 600);
  },

  async parseVideoUrl() {
    const videoUrl = this.data.videoUrl.trim();
    const token = getAccessToken();
    if (!token || this.data.localMedia || this.data.uploading) return;
    const platform = parseUrl(videoUrl);
    if (!platform) {
      this.setData({ urlParsed: false, urlLoading: false, urlError: '暂不支持这个链接，请粘贴 B站、YouTube、抖音或快手视频' });
      return;
    }
    this.setData({ urlLoading: true, urlError: '' });
    try {
      const result = await noteApi.getVideoInfo(videoUrl);
      if (getAccessToken() !== token || this.data.videoUrl.trim() !== videoUrl) return;
      this.setData({ urlParsed: true, urlLoading: false, videoInfo: { title: result?.title || '未命名视频', cover_url: result?.cover_url || result?.thumbnail || '', duration: result?.duration || 0, platform, description: result?.description || '' } });
    } catch (error) {
      if (getAccessToken() === token && this.data.videoUrl.trim() === videoUrl) {
        this.setData({ urlLoading: false, urlError: error.message || '视频信息获取失败，请重试' });
      }
    }
  },

  onRetryParse() { this.parseVideoUrl(); },
  onClearUrl() { this.setData({ videoUrl: '', urlParsed: false, urlError: '', videoInfo: null, urlLoading: false }); },
  onChooseLocalMedia() {
    const token = getAccessToken();
    if (!token) { wx.navigateTo({ url: '/pages/login/login' }); return; }
    if (this.data.uploading || this.data.submitting || this._choosingMedia) return;
    this._choosingMedia = true;
    const fail = ({ errMsg = '' }) => {
      this._choosingMedia = false;
      if (!errMsg.includes('cancel')) wx.showToast({ title: '无法选择文件，请重试', icon: 'none' });
    };
    wx.showActionSheet({
      itemList: ['从相册选视频', '从微信聊天选视频或音频'],
      fail,
      success: ({ tapIndex }) => {
        if (tapIndex === 0) {
          wx.chooseMedia({
            count: 1, mediaType: ['video'], sourceType: ['album'],
            success: ({ tempFiles }) => {
              this._choosingMedia = false;
              const path = tempFiles[0]?.tempFilePath;
              if (path && getAccessToken() === token) this.uploadLocalMedia({ path, name: `相册视频${path.match(/\.[a-z0-9]+$/i)?.[0] || '.mp4'}` });
            },
            fail,
          });
        } else {
          wx.chooseMessageFile({
            count: 1, type: 'all',
            success: ({ tempFiles }) => {
              this._choosingMedia = false;
              if (tempFiles[0] && getAccessToken() === token) this.uploadLocalMedia(tempFiles[0]);
            },
            fail,
          });
        }
      },
    });
  },

  async uploadLocalMedia(file) {
    const token = getAccessToken();
    if (!token || this.data.uploading) return;
    this._selectedFile = file;
    if (this._parseTimer) clearTimeout(this._parseTimer);
    this.setData({
      videoUrl: '', localMedia: null, videoInfo: null, urlLoading: false,
      urlParsed: false, urlError: '', uploading: true, uploadProgress: 0, uploadError: '',
    });
    try {
      const media = await noteApi.uploadMedia(file, (uploadProgress) => {
        if (getAccessToken() === token) this.setData({ uploadProgress });
      });
      if (getAccessToken() !== token) return;
      if (!media?.url?.startsWith('media://')) throw new Error('服务器未返回本地文件地址');
      this.setData({ localMedia: media, videoInfo: { ...media, platform: 'local' }, urlParsed: true, uploading: false });
    } catch (error) {
      if (getAccessToken() === token) this.setData({ uploading: false, uploadError: error.message || '上传失败，请重试' });
    }
  },

  onRetryUpload() { if (this._selectedFile) this.uploadLocalMedia(this._selectedFile); },

  onClearLocalMedia() {
    this._selectedFile = null;
    this.setData({ localMedia: null, videoInfo: null, urlParsed: false, uploadError: '' });
  },

  onOpenModelSelector() { this.setData({ modelSelectorVisible: true }); },
  onCloseModelSelector() { this.setData({ modelSelectorVisible: false }); },

  onSelectModel(event) { this.setData({ selectedModel: event.detail.model }); },
  onSelectStyle(event) { this.setData({ selectedStyle: event.detail.style }); },

  async onSubmit() {
    if (this.data.submitting || this.data.pendingTaskId) return;
    if (!this.data.isLoggedIn) { wx.navigateTo({ url: '/pages/login/login' }); return; }
    const { videoUrl, localMedia, videoInfo, selectedModel, selectedStyle } = this.data;
    const source = localMedia?.url || videoUrl;
    if (!source || !videoInfo) { wx.showToast({ title: '请先识别视频链接或选择本地文件', icon: 'none' }); return; }
    if (!selectedModel || this.data.modelsLoading) { wx.showToast({ title: '当前暂无可用模型', icon: 'none' }); return; }
    const token = getAccessToken();
    this.setData({ submitting: true, urlError: '' });
    try {
      const result = await noteApi.generateNote({ url: source, platform: videoInfo.platform, model: selectedModel, style: selectedStyle });
      if (getAccessToken() !== token) return;
      const taskId = result?.task_id;
      if (!taskId) throw new Error('任务创建失败，未返回任务 ID');
      const taskStatus = mapTaskStatus('PENDING');
      this.setData({ submitting: false, pendingTaskId: taskId, pendingTaskStatus: taskStatus.key, pendingTaskLabel: taskStatus.label, taskProgress: taskStatus.progress });
      if (this._visible) this.startPolling(taskId);
    } catch (error) {
      if (getAccessToken() !== token) return;
      this.setData({ submitting: false });
      wx.showToast({ title: error.message || '提交失败，请稍后重试', icon: 'none' });
    }
  },

  startPolling(taskId) {
    pollingManager.start(taskId, (result) => {
      const taskStatus = mapTaskStatus(result?.status || result?.task_status);
      this.setData({ pendingTaskStatus: taskStatus.key, pendingTaskLabel: result?.message || taskStatus.label, taskProgress: taskStatus.progress });
      if (taskStatus.key === 'success') {
        const token = this._configToken;
        wx.showToast({ title: '笔记已生成', icon: 'success' });
        this.refreshCredits();
        setTimeout(() => {
          if (this._visible && getAccessToken() === token) openNote(taskId);
        }, 500);
        this.setData({ pendingTaskId: '' });
      } else if (taskStatus.terminal) {
        wx.showToast({ title: result?.message || taskStatus.label, icon: 'none' });
        this.setData({ pendingTaskId: '' });
      }
    });
  },

  onViewResult() { if (this.data.pendingTaskId) openNote(this.data.pendingTaskId); },

  onRecentTaskTap(event) {
    const task = event.detail?.task;
    if (task?.status === 'success') {
      openNote(task.id || task.task_id);
    } else if (task?.terminal) {
      wx.showToast({ title: task.message || task.statusLabel || '这份笔记生成失败', icon: 'none' });
    } else {
      wx.switchTab({ url: '/pages/tasks/tasks' });
    }
  },

  onShareAppMessage() { return { title: 'NoteFlow · 把视频变成可复习的笔记', path: '/pages/home/home' }; },
});
