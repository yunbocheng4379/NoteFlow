let openingPage = false;

function openPage(url, errorMessage) {
  if (openingPage) return;
  openingPage = true;
  wx.navigateTo({
    url,
    fail: () => wx.showToast({ title: errorMessage, icon: 'none' }),
    complete: () => { openingPage = false; },
  });
}

function openNote(taskId) {
  if (!taskId) {
    wx.showToast({ title: '找不到这份笔记，请刷新列表后重试', icon: 'none' });
    return;
  }
  openPage(`/pages/note-detail/note-detail?id=${encodeURIComponent(taskId)}`, '笔记详情打开失败，请重试');
}

function openAccount() {
  openPage('/pages/account/account', '账号与安全页面打开失败，请重试');
}

module.exports = { openNote, openAccount };
