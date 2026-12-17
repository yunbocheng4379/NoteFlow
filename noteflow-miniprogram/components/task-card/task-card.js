const { relativeTime } = require('../../utils/format');

const PLATFORM_MAP = {
  bilibili: 'B站',
  youtube: 'YouTube',
  douyin: '抖音',
  kuaishou: '快手',
  local: '本地',
};

Component({
  properties: {
    compact: { type: Boolean, value: false },
    task: {
      type: Object,
      value: null,
      observer(newVal) {
        if (newVal) {
          this.processTask(newVal);
        }
      },
    },
  },

  data: {
    platformLabel: '',
    statusText: '',
    statusClass: '',
    relativeTime: '',
    thumbnail: '',
    unavailableThumbnail: '',
  },

  methods: {
    processTask(task) {
      this.setData({
        platformLabel: PLATFORM_MAP[task.platform] || task.platform || '视频',
        statusText: task.statusLabel || this.getStatusText(task.status),
        statusClass: this.getStatusClass(task.status),
        relativeTime: relativeTime(task.created_at, { compact: true }),
        thumbnail: (task.cover_url || task.video_thumbnail || '').replace(/^http:\/\/((?:[^/]+\.)?(?:hdslb\.com|ytimg\.com))(?=\/)/i, 'https://$1'),
      });
    },

    getStatusText(status) {
      const map = {
        pending: '排队中',
        downloading: '下载中',
        transcribing: '转写中',
        generating: '生成中',
        success: '已完成',
        failed: '失败',
      };
      return map[status] || status;
    },

    getStatusClass(status) {
      if (status === 'success') return 'status-success';
      if (status === 'failed') return 'status-error';
      return 'status-processing';
    },

    onThumbnailError(event) {
      const { thumbnail } = event.currentTarget.dataset;
      if (thumbnail === this.data.thumbnail) {
        this.setData({ unavailableThumbnail: thumbnail });
      }
    },

    onTap() {
      this.triggerEvent('notetap', { task: this.properties.task });
    },

    onLongPress() {
      this.triggerEvent('notelongpress', { task: this.properties.task });
    },
  },
});
