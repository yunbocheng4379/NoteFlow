const { wechatLogin, emailLogin, phoneLogin, sendCode } = require('../../utils/auth');

Page({
  data: {
    account: '', password: '', phone: '', code: '', error: '',
    loading: false, sending: false, seconds: 0, fallbackVisible: false, smsMode: false,
  },

  onShow() {
    if (wx.getStorageSync('access_token')) wx.switchTab({ url: '/pages/home/home' });
  },

  onUnload() { clearInterval(this.countdown); },

  onAccountInput(event) { this.setData({ account: event.detail.value, error: '' }); },
  onPasswordInput(event) { this.setData({ password: event.detail.value, error: '' }); },
  onPhoneInput(event) { this.setData({ phone: event.detail.value.trim(), error: '' }); },
  onCodeInput(event) { this.setData({ code: event.detail.value.trim(), error: '' }); },
  onShowFallback() { this.setData({ fallbackVisible: true, error: '' }); },

  onToggleSmsMode() {
    if (this.data.loading || this.data.sending) return;
    this.setData({ fallbackVisible: true, smsMode: !this.data.smsMode, error: '' });
  },

  async onSendCode() {
    const { phone, seconds, sending, loading } = this.data;
    if (seconds || sending || loading) return;
    if (!/^1\d{10}$/.test(phone)) {
      this.setData({ error: '请输入已绑定的手机号' });
      return;
    }
    this.setData({ sending: true, error: '' });
    try {
      await sendCode(phone);
      this.setData({ seconds: 60 });
      this.countdown = setInterval(() => {
        const seconds = this.data.seconds - 1;
        this.setData({ seconds });
        if (!seconds) clearInterval(this.countdown);
      }, 1000);
    } catch (error) {
      this.setData({ error: error.message || '验证码发送失败，请重试' });
    } finally {
      this.setData({ sending: false });
    }
  },

  async onPhoneLogin() {
    const { phone, code, sending, loading } = this.data;
    if (sending || loading) return;
    if (!/^1\d{10}$/.test(phone) || !/^\d{6}$/.test(code)) {
      this.setData({ error: '请输入已绑定的手机号和 6 位验证码' });
      return;
    }
    this.setData({ loading: true, error: '' });
    try { await phoneLogin(phone, code); this.finishLogin(); }
    catch (error) { this.setData({ loading: false, error: error.message || '验证码登录失败' }); }
  },

  async onWechatLogin() {
    if (this.data.loading || this.data.sending) return;
    this.setData({ loading: true, error: '' });
    try {
      const user = await wechatLogin();
      if (!user?.phone) {
        this.setData({ loading: false });
        wx.redirectTo({
          url: '/pages/account/account?afterLogin=1',
          fail: () => this.finishLogin(),
        });
        return;
      }
      this.finishLogin();
    }
    catch (error) { this.setData({ loading: false, error: error.message || '微信登录失败，请改用账号登录' }); }
  },

  async onAccountLogin() {
    if (this.data.loading) return;
    const account = this.data.account.trim();
    const password = this.data.password;
    if (!account) { this.setData({ error: '请输入邮箱、用户名或手机号' }); return; }
    if (!password) { this.setData({ error: '请输入密码' }); return; }
    this.setData({ loading: true, error: '' });
    try { await emailLogin(account, password); this.finishLogin(); }
    catch (error) { this.setData({ loading: false, error: error.message || '登录失败，请检查账号和密码' }); }
  },

  finishLogin() {
    this.setData({ loading: false });
    wx.showToast({ title: '欢迎回来', icon: 'success', duration: 900 });
    setTimeout(() => {
      const pages = getCurrentPages();
      if (pages.length > 1) wx.navigateBack();
      else wx.switchTab({ url: '/pages/home/home' });
    }, 900);
  },
});
