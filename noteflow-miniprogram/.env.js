// NoteFlow Mini Program - Environment Configuration
//
// The simulator uses the local backend. Phones and released builds share the PC backend.
function isLocalSimulator() {
  if (typeof wx === 'undefined') return false;
  const device = wx.getDeviceInfo?.() || wx.getSystemInfoSync?.() || {};
  const version = wx.getAccountInfoSync?.().miniProgram?.envVersion;
  return device.platform === 'devtools' && version !== 'release' && version !== 'trial';
}

const API_ENV = isLocalSimulator() ? 'local' : 'production';
const API_BASES = {
  local: 'http://127.0.0.1:8483',
  production: 'https://www.noteflow.vip',
};

const ENV = {
  API_ENV,
  API_BASE: API_BASES[API_ENV],

  // Request timeout in milliseconds
  REQUEST_TIMEOUT: 30000,

  // Task polling interval in milliseconds
  POLLING_INTERVAL: 3000,

  // Allow long videos to finish (up to 30 minutes, excluding request time).
  MAX_POLLING_ATTEMPTS: 600,

  // Image proxy endpoint
  IMAGE_PROXY_PATH: '/api/image_proxy',

  // Supported platforms
  PLATFORMS: ['bilibili', 'youtube', 'douyin', 'kuaishou', 'local'],

  // App version
  VERSION: '1.0.0',
};

module.exports = ENV;
