const cards = require('../../services/flashcard');
const { openNote } = require('../../../../utils/navigation');

const progressKey = (id) => `flashcard-progress:${id}`;

Page({
  data: { id: 0, deck: null, sets: [], current: null, index: 0, revealed: false, loading: true, error: '' },

  onLoad({ id }) { this.setData({ id: Number(id) || 0 }); this.loadCards(); },

  async loadCards() {
    this.setData({ loading: true, error: '' });
    try {
      if (this.data.id) {
        const deck = await cards.get(this.data.id);
        const saved = Number(wx.getStorageSync(progressKey(deck.id)));
        const index = Number.isSafeInteger(saved) ? Math.max(0, Math.min(saved, deck.cards.length)) : 0;
        this.setData({ deck, index, current: deck.cards[index] || null, revealed: false });
      } else {
        const sets = await cards.list();
        this.setData({ sets });
      }
    } catch (error) {
      this.setData({ error: error.message || '闪记卡加载失败' });
    } finally {
      this.setData({ loading: false });
    }
  },

  onOpenNote() { openNote(this.data.deck.task_id); },
  onReveal() { this.setData({ revealed: true }); },

  onMove(event) {
    const deck = this.data.deck;
    const index = this.data.index + Number(event.currentTarget.dataset.step);
    if (!deck || index < 0 || index > deck.cards.length) return;
    this.goTo(index);
  },

  onRestart() { this.goTo(0); },

  goTo(index) {
    const { deck } = this.data;
    wx.setStorageSync(progressKey(deck.id), index);
    this.setData({ index, current: deck.cards[index] || null, revealed: false });
  },
});
