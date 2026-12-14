const { getCurrentUser, linkWechat, sendCode } = require('../../utils/auth');
const { request } = require('../../utils/request');

Page({
  data: { user: null, phone: '', code: '', busy: false, sending: false, seconds: 0, error: '', afterLogin: false },

  onLoad(options) {
    this.setData({ afterLogin: options.afterLogin === '1' });
    this.loadAccount();
  },

  onUnload() { clearInterval(this.countdown); },

  async loadAccount() {
    if (!wx.getStorageSync('access_token')) {
      wx.redirectTo({ url: '/pages/login/login' });
      return;
    }
    this.setData({ error: '' });
    try {
      const user = await getCurrentUser();
      this.setData({ user });
      getApp().globalData.userInfo = user;
    } catch (error) {
      this.setData({ error: error.message || '账号信息加载失败' });
    }
  },

  onPhoneInput(event) { this.setData({ phone: event.detail.value.trim(), error: '' }); },
  onCodeInput(event) { this.setData({ code: event.detail.value.trim(), error: '' }); },

  async onSendCode() {
    const { phone, sending, seconds, busy } = this.data;
    if (sending || seconds || busy) return;
    if (!/^1\d{10}$/.test(phone)) {
      this.setData({ error: '请输入正确的手机号' });
      return;
    }
    this.setData({ sending: true, error: '' });
    try {
      await sendCode(phone, 'bind');
      this.setData({ seconds: 60 });
      this.countdown = setInterval(() => {
        const remaining = this.data.seconds - 1;
        this.setData({ seconds: remaining });
        if (!remaining) clearInterval(this.countdown);
      }, 1000);
      wx.showToast({ title: '验证码已发送', icon: 'success' });
    } catch (error) {
      this.setData({ error: error.message || '验证码发送失败' });
    } finally {
      this.setData({ sending: false });
    }
  },

  async onBindPhone() {
    const { phone, code, busy, sending, user } = this.data;
    if (busy || sending || user?.phone) return;
    if (!/^1\d{10}$/.test(phone) || !/^\d{6}$/.test(code)) {
      this.setData({ error: '请输入正确的手机号和 6 位验证码' });
      return;
    }
    this.setData({ busy: true, error: '' });
    try {
      await request({
        url: '/api/auth/bind-phone', method: 'POST', suppressToast: true, data: { phone, code },
      });
      const updatedUser = { ...user, phone };
      this.setData({ user: updatedUser, phone: '', code: '', seconds: 0 });
      getApp().globalData.userInfo = updatedUser;
      clearInterval(this.countdown);
      wx.showToast({ title: '手机号已绑定', icon: 'success' });
    } catch (error) {
      this.setData({ error: error.message || '绑定失败，请重试' });
    } finally {
      this.setData({ busy: false });
    }
  },

  onLinkWechat() {
    if (this.data.busy || this.data.sending || this.data.user?.wechat_linked) return;
    wx.showModal({
      title: '绑定当前微信',
      content: '绑定后，可以使用这个微信登录当前 NoteFlow 账号。',
      success: async ({ confirm }) => {
        if (!confirm || this.data.busy || this.data.sending || this.data.user?.wechat_linked) return;
        this.setData({ busy: true, error: '' });
        try {
          const user = await linkWechat();
          this.setData({ user });
          getApp().globalData.userInfo = user;
          wx.showToast({ title: '微信已绑定', icon: 'success' });
        } catch (error) {
          this.setData({ error: error.message || '微信绑定失败，请重试' });
        } finally {
          this.setData({ busy: false });
        }
      },
    });
  },

  onHome() { wx.switchTab({ url: '/pages/home/home' }); },
});
