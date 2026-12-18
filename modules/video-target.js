(() => {
  'use strict';

  const NS = globalThis.CineScanFalseColor = globalThis.CineScanFalseColor || {};

  function isVisibleVideo(video, fullscreenElement = document.fullscreenElement) {
    if (!(video instanceof HTMLVideoElement)) return false;
    const rect = video.getBoundingClientRect();
    if (rect.width < 120 || rect.height < 68) return false;
    if (rect.right <= 0 || rect.bottom <= 0 || rect.left >= innerWidth || rect.top >= innerHeight) return false;

    const style = getComputedStyle(video);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
    if (fullscreenElement && fullscreenElement !== video && !fullscreenElement.contains(video)) return false;
    return true;
  }

  function scoreVideo(video) {
    const rect = video.getBoundingClientRect();
    let score = rect.width * rect.height;
    if (!video.paused && !video.ended) score *= 1.25;
    if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) score *= 1.1;
    if (video.muted === false && video.volume > 0) score *= 1.03;
    return score;
  }

  class VideoTarget {
    constructor(activeClass) {
      this.activeClass = activeClass;
      this.current = null;
    }

    candidates() {
      return [...document.querySelectorAll('video')]
        .filter(video => isVisibleVideo(video))
        .sort((a, b) => scoreVideo(b) - scoreVideo(a));
    }

    find() {
      return this.candidates()[0] || null;
    }

    refresh(enabled) {
      const next = this.find();
      for (const video of document.querySelectorAll('video')) {
        video.classList.toggle(this.activeClass, Boolean(enabled && video === next));
      }
      this.current = next;
      return next;
    }

    clear() {
      for (const video of document.querySelectorAll('video')) {
        video.classList.remove(this.activeClass);
      }
      this.current = null;
    }
  }

  NS.VideoTarget = VideoTarget;
  NS.isVisibleVideo = isVisibleVideo;
})();
