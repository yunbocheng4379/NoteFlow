const noteApi = require('../../services/note');
const shareApi = require('../../services/share');
const chatApi = require('../../services/chat');
const { modelApi } = require('../../services/model');
const markdownParser = require('../../utils/markdown-parser');

function formatTimestamp(seconds) {
  const whole = Math.max(0, Math.floor(seconds));
  const parts = [Math.floor(whole / 60) % 60, whole % 60];
  if (whole >= 3600) parts.unshift(Math.floor(whole / 3600));
  return parts.map((part) => String(part).padStart(2, '0')).join(':');
}

function originalLinkAt(note, seconds) {
  const { platform, video_id: videoId } = note;
  let url = note.video_url;
  if (platform === 'bilibili' && /^BV[0-9A-Za-z]+$/.test(videoId) && (!url || /^https?:\/\/b23\.tv\//i.test(url))) {
    url = `https://www.bilibili.com/video/${videoId}/`;
  }
  if (platform === 'youtube' && /^[0-9A-Za-z_-]{11}$/.test(videoId) && (!url || /\/shorts\//.test(url))) {
    url = `https://www.youtube.com/watch?v=${videoId}`;
  }
  if (!/^https?:\/\/[^/]+/i.test(url)) return '';
  if (platform !== 'bilibili' && platform !== 'youtube') return url;
  const [address, fragment] = url.split('#', 2);
  const [path, query = ''] = address.split('?', 2);
  const params = query.split('&').filter((value) => value && !/^(?:t|start)=/i.test(value));
  params.push(`t=${Math.max(0, Math.floor(seconds))}`);
  return `${path}?${params.join('&')}${fragment ? `#${fragment}` : ''}`;
}

Page({
  data: {
    noteId: '', note: null, loading: true, loadError: '', mdNodes: [], activeTab: 'note',
    chatMessages: [], chatInput: '', chatSending: false, chatLoading: false, chatError: '', chatIndexed: false,
    chatModel: null, outline: [], outlineOpen: false, sourceOpen: false, sourcePreview: [],
    sourceCount: 0, sourceVisible: 0, shareToken: '', shareOpen: false, shareBusy: false, shareError: '',
  },

  onLoad(options) {
    wx.hideShareMenu?.();
    if (!options.id) { this.setData({ loading: false, loadError: '笔记 ID 无效' }); return; }
    this.setData({ noteId: options.id });
    this.loadNote();
  },

  async loadNote() {
    if (this._loadingNote) return;
    this._loadingNote = true;
    this.setData({ loading: true, loadError: '' });
    try {
      const response = await noteApi.getTaskDetail(this.data.noteId);
      const note = { ...response, title: response.title || '未命名笔记', content: response.content || '' };
      const mdNodes = markdownParser.parse(note.content);
      const outline = mdNodes.flatMap((node, index) => /^h[1-4]$/.test(node.type)
        ? [{ index, level: node.type, label: node.content.map((part) => part.content).join('') }] : []);
      const segments = note.result?.transcript?.segments;
      this._sourceSegments = (Array.isArray(segments) ? segments : []).filter(
        (segment) => Number.isFinite(segment.start) && segment.start >= 0 && segment.text?.trim(),
      );
      this.setData({ note, mdNodes, outline, sourceCount: this._sourceSegments.length, loading: false });
      this.updateSourcePreview(12);
      wx.setNavigationBarTitle({ title: note.title.slice(0, 20) });
      this.loadChatConfig();
    } catch (error) {
      this.setData({ loading: false, loadError: error.message || '笔记加载失败，请重试' });
    } finally {
      this._loadingNote = false;
    }
  },

  async loadChatConfig() {
    try {
      const models = await modelApi.getAvailableModels();
      this.setData({ chatModel: models[0] || null });
    } catch { /* Q&A can show a clear model error when first used. */ }
  },

  onTabChange(event) { this.setData({ activeTab: event.currentTarget.dataset.tab }); },
  onImageTap() {},
  onChatInput(event) { this.setData({ chatInput: event.detail.value, chatError: '' }); },

  async ensureChatIndex() {
    if (this.data.chatIndexed) return true;
    await chatApi.indexNote(this.data.noteId);
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const status = await chatApi.getChatStatus(this.data.noteId);
      if (status?.indexed || status?.status === 'indexed') { this.setData({ chatIndexed: true }); return true; }
      if (status?.status === 'failed') throw new Error('笔记索引失败，请稍后重试');
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    throw new Error('笔记准备超时，请稍后再试');
  },

  async onSendMessage() {
    const question = this.data.chatInput.trim();
    if (!question || this.data.chatSending) return;
    if (!this.data.chatModel) {
      this.setData({ chatError: '暂无可用问答模型，请稍后重试' });
      return;
    }
    const userMessage = { role: 'user', content: question, timestamp: new Date().toISOString() };
    const history = [...this.data.chatMessages, userMessage];
    this.setData({ chatMessages: history, chatInput: '', chatSending: true, chatLoading: true, chatError: '' });
    try {
      await this.ensureChatIndex();
      const response = await chatApi.ask({
        taskId: this.data.noteId,
        question,
        history: history.slice(0, -1),
        providerId: this.data.chatModel.provider_id,
        modelName: this.data.chatModel.name,
      });
      const answer = response?.answer || response?.content || '暂时没有找到答案。';
      this.setData({ chatMessages: [...history, { role: 'assistant', content: answer, timestamp: new Date().toISOString() }], chatSending: false, chatLoading: false });
    } catch (error) {
      this.setData({ chatSending: false, chatLoading: false, chatError: error.message || '回答失败，请重新发送' });
    }
  },

  onRetryChat() {
    if (this.data.chatMessages.length) {
      const lastUser = [...this.data.chatMessages].reverse().find((message) => message.role === 'user');
      if (lastUser) {
        const index = this.data.chatMessages.lastIndexOf(lastUser);
        this.setData({ chatInput: lastUser.content, chatMessages: this.data.chatMessages.slice(0, index) });
        this.onSendMessage();
      }
    }
  },

  onToggleOutline() { this.setData({ outlineOpen: !this.data.outlineOpen }); },

  onJumpToHeading(event) {
    const index = event.currentTarget.dataset.index;
    this.setData({ outlineOpen: false }, () => this.selectComponent('#note-reader')?.scrollToHeading(index));
  },

  onToggleSource() { this.setData({ sourceOpen: !this.data.sourceOpen }); },

  updateSourcePreview(count) {
    const sourcePreview = this._sourceSegments.slice(0, count).map(({ start, text }) => ({
      start, text, time: formatTimestamp(start),
    }));
    this.setData({ sourcePreview, sourceVisible: sourcePreview.length });
  },

  onMoreTimestamps() { this.updateSourcePreview(this.data.sourceVisible + 12); },

  onCopyTimestamp(event) {
    const { note } = this.data;
    const start = Number(event.currentTarget.dataset.start);
    if (!Number.isFinite(start)) return;
    const url = originalLinkAt(note, start);
    const supportsSeekLink = url && ['bilibili', 'youtube'].includes(note.platform);
    wx.setClipboardData({ data: supportsSeekLink ? url : [formatTimestamp(start), url].filter(Boolean).join(' ') });
  },

  onAddToCollection() {
    wx.navigateTo({ url: `/subpackages/collections/pages/list/list?taskId=${encodeURIComponent(this.data.noteId)}` });
  },

  onFlashcards() {
    wx.navigateTo({ url: `/subpackages/flashcards/pages/generate/generate?id=${encodeURIComponent(this.data.noteId)}` });
  },

  async onShareNote() {
    if (this.data.shareBusy) return;
    if (this.data.shareOpen) { this.setData({ shareOpen: false }); return; }
    this.setData({ shareOpen: true, shareBusy: true, shareError: '' });
    try {
      const result = await shareApi.getStatus(this.data.noteId);
      this.setData({ shareToken: result.is_active ? result.share_token : '' });
    } catch (error) {
      this.setData({ shareToken: '', shareError: error.message || '无法读取分享状态' });
    } finally {
      this.setData({ shareBusy: false });
    }
  },

  onEnableShare() {
    if (this.data.shareBusy) return;
    wx.showModal({
      title: '开启笔记分享？', content: '收到卡片的人可以阅读这份笔记。你可以随时关闭分享。',
      success: ({ confirm }) => { if (confirm) this.updateShare(true); },
    });
  },

  onDisableShare() { this.updateShare(false); },

  async updateShare(enable) {
    if (this.data.shareBusy) return;
    this.setData({ shareBusy: true, shareError: '' });
    try {
      const result = enable ? await shareApi.enableShare(this.data.noteId) : await shareApi.disableShare(this.data.noteId);
      this.setData({ shareToken: result.is_active ? result.share_token : '' });
    } catch (error) {
      this.setData({ shareError: error.message || '更新分享失败，请重试' });
    } finally {
      this.setData({ shareBusy: false });
    }
  },

  onCopyContent() {
    if (!this.data.note?.content) return;
    wx.setClipboardData({ data: this.data.note.content, success: () => wx.showToast({ title: '已复制笔记', icon: 'success' }) });
  },

  onDeleteNote() {
    wx.showModal({ title: '删除这份笔记？', content: '删除后无法恢复。', confirmColor: '#C66B5D', success: async ({ confirm }) => {
      if (!confirm) return;
      try { await noteApi.deleteTask(this.data.noteId); wx.showToast({ title: '已删除', icon: 'success' }); setTimeout(() => wx.navigateBack(), 400); }
      catch (error) { wx.showToast({ title: error.message || '删除失败', icon: 'none' }); }
    } });
  },

  onShareAppMessage() {
    const { note, shareToken } = this.data;
    if (!shareToken) return { title: 'NoteFlow', path: '/pages/home/home' };
    return { title: note.title, path: `/subpackages/share/pages/view/view?id=${encodeURIComponent(shareToken)}` };
  },
});
