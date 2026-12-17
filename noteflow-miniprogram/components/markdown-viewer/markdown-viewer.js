Component({
  properties: {
    nodes: {
      type: Array,
      value: [],
    },
  },

  data: {
    imageList: [],
  },

  methods: {
    scrollToHeading(index) {
      const query = this.createSelectorQuery();
      query.select(`#note-section-${index}`).boundingClientRect();
      query.selectViewport().scrollOffset();
      query.exec(([heading, viewport]) => {
        if (heading && viewport) wx.pageScrollTo({ scrollTop: Math.max(0, heading.top + viewport.scrollTop - 18), duration: 240 });
      });
    },

    onImageTap(e) {
      const { src } = e.currentTarget.dataset;
      if (!src) return;
      wx.previewImage({
        current: src,
        urls: this.data.imageList,
      });
      this.triggerEvent('imageTap', { src });
    },

    updateImageList() {
      const images = [];
      const collectImages = (list) => {
        for (const node of list) {
          if (node.type === 'image' && node.src) {
            images.push(node.src);
          }
          if (node.children) {
            collectImages(node.children);
          }
        }
      };
      collectImages(this.properties.nodes);
      this.setData({ imageList: images });
    },
  },

  observers: {
    'nodes'(nodes) {
      if (nodes && nodes.length > 0) {
        this.updateImageList();
      }
    },
  },
});
