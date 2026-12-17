const kb = require('../../services/knowledge-base');
const { modelApi } = require('../../../../services/model');
const { openNote } = require('../../../../utils/navigation');

const ALL_NOTES = { id: 0, name: '全部笔记' };

Page({
  data: {
    scopes: [ALL_NOTES], scope: null, scopeIndex: 0, models: [], modelIndex: 0,
    messages: [], question: '', loading: true, sending: false, error: '',
  },

  onLoad({ collectionId }) {
    this.requestedScope = Number(collectionId) || 0;
    this.loadOptions();
  },

  async loadOptions() {
    this.setData({ loading: true, error: '' });
    const [models, collections] = await Promise.allSettled([modelApi.getAvailableModels(), kb.listScopes()]);
    const scopes = [ALL_NOTES, ...(collections.value || [])];
    const scopeIndex = scopes.findIndex((scope) => scope.id === this.requestedScope);
    let error = models.reason?.message || collections.reason?.message || '';
    if (!error && scopeIndex < 0) error = '这个合集不可用，请重新选择提问范围';
    this.setData({
      scopes, scope: scopes[scopeIndex] || null, scopeIndex: Math.max(0, scopeIndex),
      models: models.value || [], modelIndex: 0, loading: false, error,
    });
  },

  onScopeChange(event) {
    const scopeIndex = Number(event.detail.value);
    const scope = this.data.scopes[scopeIndex];
    if (!scope || this.data.sending || scope.id === this.data.scope?.id) return;
    this.requestedScope = scope.id;
    this.conversationId = null;
    this.setData({ scope, scopeIndex, messages: [], error: '' });
  },

  onReset() {
    if (this.data.sending) return;
    this.conversationId = null;
    this.setData({ messages: [], question: '', error: '' });
  },

  onModelChange(event) { this.setData({ modelIndex: Number(event.detail.value) }); },
  onInput(event) { this.setData({ question: event.detail.value }); },
  onSource(event) { openNote(event.currentTarget.dataset.id); },

  async onSend() {
    const { scope, question, models, modelIndex, messages, sending } = this.data;
    const model = models[modelIndex];
    const prompt = question.trim();
    if (!scope || !model || !prompt || sending) return;
    this.setData({ sending: true, error: '', question: '', messages: [...messages, { role: 'user', content: prompt }] });
    try {
      if (!this.conversationId) {
        const conversation = await kb.createConversation();
        if (!conversation?.id) throw new Error('无法创建问答会话');
        this.conversationId = conversation.id;
      }
      const answer = await kb.ask({
        conversation_id: this.conversationId, question: prompt,
        provider_id: model.provider_id, model_name: model.name,
        ...(scope.id ? { collection_id: scope.id } : {}),
      });
      this.setData({ messages: [...this.data.messages, answer] });
    } catch (error) {
      this.setData({ question: prompt, messages, error: error.message || '问答失败，请重试' });
    } finally {
      this.setData({ sending: false });
    }
  },
});
