/* 文章双层交互波形语音播读播放器：优先 AI 预生成音频，无预生成时走 /api/tts 神经语音按段流式合成（严禁回退机械浏览器语音） */
(function () {
  'use strict';

  var cards = Array.prototype.slice.call(document.querySelectorAll('[data-article-audio]'));
  if (!cards.length) return;

  var RATES = [1.0, 1.25, 1.5, 0.85];
  var BAR_COUNT = 34;
  var rateIndex = 0;

  var primaryCard = cards[0];
  var prebuiltSrc = (primaryCard.getAttribute('data-audio-src') || '').trim();
  var articleTitle = (primaryCard.getAttribute('data-audio-title') || document.title || '').trim();
  var voiceName = (primaryCard.getAttribute('data-audio-voice') || '云希').trim();
  var isPrebuilt = !!prebuiltSrc;

  var savedVol = 1;
  try {
    var rawVol = parseFloat(localStorage.getItem('blog-audio-vol'));
    if (isFinite(rawVol) && rawVol >= 0 && rawVol <= 1) savedVol = rawVol;
  } catch (_) {}

  var audio = new Audio();
  audio.preload = isPrebuilt ? 'metadata' : 'none';
  audio.volume = savedVol;
  if (isPrebuilt) {
    audio.src = prebuiltSrc;
  }

  var state = {
    playing: false,
    loading: false,
    muted: savedVol === 0,
    volume: savedVol,
    lastNonZeroVol: savedVol > 0 ? savedVol : 0.8,
    mode: isPrebuilt ? 'prebuilt' : 'tts',
    duration: 0,
    currentTime: 0,
    segments: [],
    segIndex: -1,
    ttsCache: Object.create(null),
    ttsSession: 0,
    activePara: null
  };

  /* 按文章标题生成自然起伏的语音包络波形柱高度（22% ~ 96%） */
  function buildWaveHeights(seedText, count) {
    var h = 2166136261;
    for (var i = 0; i < seedText.length; i++) {
      h ^= seedText.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    var out = [];
    for (var idx = 0; idx < count; idx++) {
      h ^= h << 13;
      h ^= h >>> 17;
      h ^= h << 5;
      var rand = ((h >>> 0) % 1000) / 1000;
      var env = Math.sin((idx / (count - 1)) * Math.PI);
      var phrase = 0.55 + 0.45 * Math.abs(Math.sin(idx * 0.62 + rand * 1.4));
      var pct = Math.round(22 + (0.28 + 0.72 * env) * phrase * (44 + rand * 36));
      out.push(Math.min(96, Math.max(20, pct)));
    }
    return out;
  }

  var waveHeights = buildWaveHeights(articleTitle || 'blog', BAR_COUNT);
  cards.forEach(function (card) {
    var track = card.querySelector('[data-audio-wave]');
    if (!track) return;
    var tip = track.querySelector('[data-audio-tip]');
    waveHeights.forEach(function (pct, idx) {
      var bar = document.createElement('span');
      bar.className = 'audio-wave-bar';
      bar.style.setProperty('--bar-h', pct + '%');
      bar.style.setProperty('--bar-delay', ((idx % 7) * 0.11).toFixed(2) + 's');
      track.insertBefore(bar, tip);
    });
  });

  function formatTime(sec) {
    if (!isFinite(sec) || sec < 0) return '00:00';
    var total = Math.floor(sec);
    var m = Math.floor(total / 60);
    var s = total % 60;
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }

  function syncUI(statusText) {
    var rateVal = RATES[rateIndex];
    var rateLabel = (rateVal === 1 || rateVal === 1.5 ? rateVal.toFixed(1) : rateVal.toFixed(2)) + 'x';
    var ratio = 0;
    var curText = '00:00';
    var totalText = '--:--';

    if (state.mode === 'prebuilt') {
      ratio = state.duration > 0 ? Math.min(1, Math.max(0, state.currentTime / state.duration)) : 0;
      curText = formatTime(state.currentTime);
      totalText = state.duration > 0 ? formatTime(state.duration) : '--:--';
    } else {
      var totalSeg = state.segments.length;
      if (totalSeg > 0 && state.segIndex >= 0) {
        ratio = Math.min(1, Math.max(0, (state.segIndex + (state.playing ? 0.5 : 0)) / totalSeg));
        curText = '第 ' + (state.segIndex + 1) + ' 段';
        totalText = '共 ' + totalSeg + ' 段';
      } else {
        ratio = 0;
        curText = '就绪';
        totalText = '按段合成';
      }
    }

    var activeBars = Math.round(ratio * BAR_COUNT);
    var headIdx = Math.min(BAR_COUNT - 1, Math.max(0, activeBars - 1));

    cards.forEach(function (card) {
      card.classList.toggle('is-playing', state.playing && !state.loading);
      card.classList.toggle('is-loading', state.loading);

      var btn = card.querySelector('[data-audio-toggle]');
      if (btn) {
        var playIcon = btn.querySelector('.audio-icon-play');
        var pauseIcon = btn.querySelector('.audio-icon-pause');
        var spinIcon = btn.querySelector('.audio-icon-spin');
        if (playIcon) playIcon.classList.toggle('hidden', state.playing || state.loading);
        if (pauseIcon) pauseIcon.classList.toggle('hidden', !state.playing || state.loading);
        if (spinIcon) spinIcon.classList.toggle('hidden', !state.loading);
        btn.setAttribute('aria-label', state.playing ? '暂停播读' : '播放文章音频');
      }

      var curEl = card.querySelector('[data-audio-cur]');
      if (curEl) curEl.textContent = curText;
      var totalEl = card.querySelector('[data-audio-total]');
      if (totalEl) totalEl.textContent = totalText;

      var track = card.querySelector('[data-audio-wave]');
      if (track) {
        track.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
        var bars = track.querySelectorAll('.audio-wave-bar');
        for (var i = 0; i < bars.length; i++) {
          bars[i].classList.toggle('is-played', i < activeBars);
          bars[i].classList.toggle('is-head', state.playing && !state.loading && i === headIdx);
        }
      }

      var rateEl = card.querySelector('[data-audio-rate]');
      if (rateEl) rateEl.textContent = rateLabel;

      var muteBtn = card.querySelector('[data-audio-mute]');
      if (muteBtn) {
        var volIcon = muteBtn.querySelector('.audio-icon-vol');
        var mutedIcon = muteBtn.querySelector('.audio-icon-muted');
        var isSilent = state.muted || state.volume === 0;
        if (volIcon) volIcon.classList.toggle('hidden', isSilent);
        if (mutedIcon) mutedIcon.classList.toggle('hidden', !isSilent);
        muteBtn.classList.toggle('is-muted', isSilent);
      }

      var volPct = Math.round((state.muted ? 0 : state.volume) * 100);
      var volTrack = card.querySelector('[data-audio-vol]');
      if (volTrack) {
        volTrack.setAttribute('aria-valuenow', String(volPct));
      }
      var volFill = card.querySelector('[data-audio-vol-fill]');
      if (volFill) volFill.style.height = volPct + '%';
      var volThumb = card.querySelector('[data-audio-vol-thumb]');
      if (volThumb) volThumb.style.bottom = volPct + '%';
      var volPctEl = card.querySelector('[data-audio-vol-pct]');
      if (volPctEl) volPctEl.textContent = String(volPct);

      if (typeof statusText === 'string') {
        var stEl = card.querySelector('[data-audio-status]');
        if (stEl) {
          stEl.textContent = statusText;
          stEl.classList.toggle('hidden', !statusText);
        }
      }
    });
  }

  function clearParaHighlight() {
    if (state.activePara) {
      state.activePara.classList.remove('is-speaking-para');
      state.activePara = null;
    }
  }

  function highlightPara(el) {
    clearParaHighlight();
    if (!el) return;
    state.activePara = el;
    el.classList.add('is-speaking-para');
  }

  function collectReadableSegments() {
    var prose = document.querySelector('.article-prose');
    if (!prose) return [];

    var list = [];
    if (articleTitle) {
      list.push({ text: articleTitle, el: document.querySelector('.title-large') });
    }

    var nodes = prose.querySelectorAll('h2, h3, p, li, blockquote');
    var seen = new Set();
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      if (node.closest('pre, code, table, figure, .code-block, .post-copyright')) continue;
      if (node.tagName === 'P' && node.closest('blockquote, li')) continue;
      if (seen.has(node)) continue;
      seen.add(node);

      var clone = node.cloneNode(true);
      clone.querySelectorAll('a.heading-anchor, code, pre, script, style, svg').forEach(function (bad) {
        if (bad.tagName === 'CODE' && bad.textContent.length <= 24) return;
        bad.remove();
      });
      var raw = (clone.textContent || '')
        .replace(/https?:\/\/\S+/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (raw.length < 4) continue;
      if (/^参考来源[：:]?$/.test(raw)) break;

      if (raw.length <= 260) {
        list.push({ text: raw, el: node });
      } else {
        var parts = raw.split(/(?<=[。！？!?])/);
        var buf = '';
        for (var j = 0; j < parts.length; j++) {
          if ((buf + parts[j]).length > 260 && buf) {
            list.push({ text: buf.trim(), el: node });
            buf = parts[j];
          } else {
            buf += parts[j];
          }
        }
        if (buf.trim()) list.push({ text: buf.trim(), el: node });
      }
    }
    return list;
  }

  function fetchTtsBlobUrl(text) {
    if (state.ttsCache[text]) return Promise.resolve(state.ttsCache[text]);
    return fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: text })
    }).then(function (resp) {
      if (!resp.ok) {
        return resp.json().catch(function () { return {}; }).then(function (errData) {
          var msg = (errData && errData.message) || ('TTS 接口不可用（HTTP ' + resp.status + '）');
          throw new Error(msg);
        });
      }
      return resp.blob();
    }).then(function (blob) {
      var url = URL.createObjectURL(blob);
      state.ttsCache[text] = url;
      return url;
    });
  }

  function playTtsSegment(idx, session) {
    if (session !== state.ttsSession) return;
    if (idx < 0 || idx >= state.segments.length) {
      state.playing = false;
      state.loading = false;
      state.segIndex = -1;
      clearParaHighlight();
      syncUI('全文播读完成');
      return;
    }

    state.segIndex = idx;
    state.loading = true;
    var seg = state.segments[idx];
    highlightPara(seg.el);
    syncUI('神经 TTS 合成第 ' + (idx + 1) + ' / ' + state.segments.length + ' 段…');

    fetchTtsBlobUrl(seg.text).then(function (blobUrl) {
      if (session !== state.ttsSession) return;
      state.loading = false;
      state.playing = true;
      audio.src = blobUrl;
      audio.playbackRate = RATES[rateIndex];
      audio.muted = state.muted;
      var p = audio.play();
      syncUI('');
      if (p && typeof p.catch === 'function') {
        p.catch(function () {
          state.playing = false;
          syncUI('请再次点击播放');
        });
      }
      if (idx + 1 < state.segments.length) {
        fetchTtsBlobUrl(state.segments[idx + 1].text).catch(function () {});
      }
    }).catch(function (err) {
      if (session !== state.ttsSession) return;
      state.loading = false;
      state.playing = false;
      clearParaHighlight();
      var msg = (err && err.message) ? err.message : '在线神经 TTS 暂不可用';
      if (msg.indexOf('404') !== -1) {
        msg = '在线语音服务暂未启用';
      }
      syncUI(msg);
    });
  }

  function togglePlay() {
    if (state.mode === 'prebuilt') {
      if (state.playing) {
        audio.pause();
        state.playing = false;
        syncUI('');
      } else {
        state.loading = audio.readyState < 2;
        syncUI(state.loading ? '正在缓冲音频…' : '');
        audio.playbackRate = RATES[rateIndex];
        audio.muted = state.muted;
        audio.play().then(function () {
          state.loading = false;
          state.playing = true;
          syncUI('');
        }).catch(function () {
          state.loading = false;
          state.playing = false;
          syncUI('音频加载失败，请检查音频地址');
        });
      }
      return;
    }

    if (state.loading) return;
    if (state.playing) {
      audio.pause();
      state.playing = false;
      syncUI('');
      return;
    }

    if (state.segIndex >= 0 && audio.src && audio.currentTime > 0 && !audio.ended) {
      audio.playbackRate = RATES[rateIndex];
      audio.play().then(function () {
        state.playing = true;
        syncUI('');
      }).catch(function () {});
      return;
    }

    if (!state.segments.length) state.segments = collectReadableSegments();
    if (!state.segments.length) {
      syncUI('未提取到可播读段落');
      return;
    }
    state.ttsSession += 1;
    playTtsSegment(state.segIndex >= 0 ? state.segIndex : 0, state.ttsSession);
  }

  function seekToRatio(ratio) {
    ratio = Math.min(1, Math.max(0, ratio));
    if (state.mode === 'prebuilt') {
      if (state.duration > 0) {
        audio.currentTime = ratio * state.duration;
        state.currentTime = audio.currentTime;
        syncUI();
      }
      return;
    }
    if (!state.segments.length) state.segments = collectReadableSegments();
    if (!state.segments.length) return;
    var targetIdx = Math.min(state.segments.length - 1, Math.floor(ratio * state.segments.length));
    state.ttsSession += 1;
    playTtsSegment(targetIdx, state.ttsSession);
  }

  function stepBy(deltaSec) {
    if (state.mode === 'prebuilt') {
      if (state.duration > 0) {
        audio.currentTime = Math.min(state.duration, Math.max(0, (audio.currentTime || 0) + deltaSec));
        state.currentTime = audio.currentTime;
        syncUI();
      }
      return;
    }
    if (!state.segments.length) state.segments = collectReadableSegments();
    if (!state.segments.length) return;
    var next = (state.segIndex < 0 ? 0 : state.segIndex) + (deltaSec > 0 ? 1 : -1);
    next = Math.min(state.segments.length - 1, Math.max(0, next));
    state.ttsSession += 1;
    playTtsSegment(next, state.ttsSession);
  }

  audio.addEventListener('loadedmetadata', function () {
    if (state.mode === 'prebuilt') {
      state.duration = audio.duration || 0;
      syncUI('');
    }
  });
  audio.addEventListener('timeupdate', function () {
    if (state.mode === 'prebuilt') {
      state.currentTime = audio.currentTime || 0;
      state.duration = audio.duration || state.duration;
      syncUI();
    }
  });
  audio.addEventListener('waiting', function () {
    if (state.playing) {
      state.loading = true;
      syncUI('缓冲中…');
    }
  });
  audio.addEventListener('playing', function () {
    state.loading = false;
    state.playing = true;
    syncUI('');
  });
  audio.addEventListener('ended', function () {
    if (state.mode === 'prebuilt') {
      state.playing = false;
      state.currentTime = state.duration;
      syncUI('播读完成');
    } else {
      playTtsSegment(state.segIndex + 1, state.ttsSession);
    }
  });
  audio.addEventListener('error', function () {
    state.loading = false;
    state.playing = false;
    if (state.mode === 'prebuilt') {
      state.mode = 'tts';
      cards.forEach(function (card) {
        var b = card.querySelector('[data-audio-badge]');
        var bt = card.querySelector('[data-audio-badge-text]');
        if (b) b.classList.remove('is-ai');
        if (bt) bt.textContent = 'TTS · ' + voiceName;
      });
      syncUI('音频加载失败，已切至在线神经 TTS');
    }
  });

  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.metadata = new MediaMetadata({ title: articleTitle, artist: 'Zac Blog' });
      navigator.mediaSession.setActionHandler('play', function () { if (!state.playing) togglePlay(); });
      navigator.mediaSession.setActionHandler('pause', function () { if (state.playing) togglePlay(); });
    } catch (_) {}
  }

  cards.forEach(function (card) {
    var toggleBtn = card.querySelector('[data-audio-toggle]');
    if (toggleBtn) toggleBtn.addEventListener('click', togglePlay);

    var backBtn = card.querySelector('[data-audio-back]');
    if (backBtn) backBtn.addEventListener('click', function () { stepBy(-15); });

    var fwdBtn = card.querySelector('[data-audio-fwd]');
    if (fwdBtn) fwdBtn.addEventListener('click', function () { stepBy(15); });

    var rateBtn = card.querySelector('[data-audio-rate]');
    if (rateBtn) {
      rateBtn.addEventListener('click', function () {
        rateIndex = (rateIndex + 1) % RATES.length;
        audio.playbackRate = RATES[rateIndex];
        syncUI();
      });
    }

    var muteBtn = card.querySelector('[data-audio-mute]');
    if (muteBtn) {
      muteBtn.addEventListener('click', function () {
        if (state.muted || state.volume === 0) {
          state.muted = false;
          state.volume = state.lastNonZeroVol > 0 ? state.lastNonZeroVol : 0.8;
        } else {
          state.lastNonZeroVol = state.volume;
          state.muted = true;
        }
        audio.muted = state.muted;
        audio.volume = state.volume;
        try { localStorage.setItem('blog-audio-vol', String(state.muted ? 0 : state.volume)); } catch (_) {}
        syncUI();
      });
    }

    /* 克制 3D 透视微倾（±3.5° + 投影随倾角联动，操作音量条时暂停倾斜防误触，空闲零开销） */
    if (
      window.matchMedia &&
      window.matchMedia('(hover: hover)').matches &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      var tiltRaf = 0;
      var targetRx = 0;
      var targetRy = 0;

      function applyTilt() {
        tiltRaf = 0;
        card.style.setProperty('--rx', targetRx.toFixed(2) + 'deg');
        card.style.setProperty('--ry', targetRy.toFixed(2) + 'deg');
        card.style.setProperty('--sx', (-targetRy * 2.2).toFixed(1) + 'px');
        card.style.setProperty('--sy', (12 + targetRx * 1.8).toFixed(1) + 'px');
      }

      card.addEventListener('pointermove', function (e) {
        if (e.target && e.target.closest && e.target.closest('[data-audio-vol-wrap]')) {
          targetRx = 0;
          targetRy = 0;
        } else {
          var r = card.getBoundingClientRect();
          if (!r.width || !r.height) return;
          var nx = ((e.clientX - r.left) / r.width) * 2 - 1;
          var ny = ((e.clientY - r.top) / r.height) * 2 - 1;
          targetRx = -ny * 3.4;
          targetRy = nx * 3.8;
        }
        card.classList.add('is-tilting');
        if (!tiltRaf) tiltRaf = requestAnimationFrame(applyTilt);
      }, { passive: true });

      card.addEventListener('pointerleave', function () {
        if (tiltRaf) { cancelAnimationFrame(tiltRaf); tiltRaf = 0; }
        card.classList.remove('is-tilting');
        card.style.setProperty('--rx', '0deg');
        card.style.setProperty('--ry', '0deg');
        card.style.setProperty('--sx', '0px');
        card.style.setProperty('--sy', '12px');
      });
    }

    function setVolumeValue(v) {
      v = Math.min(1, Math.max(0, v));
      state.volume = v;
      state.muted = v === 0;
      if (v > 0) state.lastNonZeroVol = v;
      audio.volume = v;
      audio.muted = state.muted;
      try { localStorage.setItem('blog-audio-vol', String(v)); } catch (_) {}
      syncUI();
    }

    var volTrack = card.querySelector('[data-audio-vol]');
    if (volTrack) {
      var draggingVol = false;
      function applyVolFromY(clientY) {
        var rect = volTrack.getBoundingClientRect();
        if (!rect.height) return;
        var ratio = (rect.bottom - clientY) / rect.height;
        setVolumeValue(Math.round(Math.min(1, Math.max(0, ratio)) * 100) / 100);
      }
      volTrack.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        draggingVol = true;
        if (volTrack.setPointerCapture) volTrack.setPointerCapture(e.pointerId);
        applyVolFromY(e.clientY);
      });
      volTrack.addEventListener('pointermove', function (e) {
        if (!draggingVol) return;
        applyVolFromY(e.clientY);
      });
      function endVolDrag(e) {
        if (!draggingVol) return;
        draggingVol = false;
        if (volTrack.releasePointerCapture) {
          try { volTrack.releasePointerCapture(e.pointerId); } catch (_) {}
        }
      }
      volTrack.addEventListener('pointerup', endVolDrag);
      volTrack.addEventListener('pointercancel', endVolDrag);
      volTrack.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
          e.preventDefault();
          setVolumeValue((state.muted ? 0 : state.volume) + 0.05);
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
          e.preventDefault();
          setVolumeValue((state.muted ? 0 : state.volume) - 0.05);
        }
      });
    }

    var wave = card.querySelector('[data-audio-wave]');
    if (wave) {
      var tip = wave.querySelector('[data-audio-tip]');
      var bars = wave.querySelectorAll('.audio-wave-bar');

      function updateHover(clientX) {
        var rect = wave.getBoundingClientRect();
        if (!rect.width) return;
        var r = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
        var hoverCount = Math.round(r * BAR_COUNT);
        for (var i = 0; i < bars.length; i++) {
          bars[i].classList.toggle('is-hover', i < hoverCount);
        }
        if (tip) {
          tip.style.left = Math.min(92, Math.max(8, r * 100)).toFixed(1) + '%';
          if (state.mode === 'prebuilt' && state.duration > 0) {
            tip.textContent = formatTime(r * state.duration);
          } else if (state.segments.length) {
            tip.textContent = '第 ' + Math.min(state.segments.length, Math.max(1, Math.ceil(r * state.segments.length))) + ' 段';
          } else {
            tip.textContent = Math.round(r * 100) + '%';
          }
        }
      }

      wave.addEventListener('mousemove', function (e) { updateHover(e.clientX); });
      wave.addEventListener('mouseleave', function () {
        for (var i = 0; i < bars.length; i++) bars[i].classList.remove('is-hover');
      });
      wave.addEventListener('click', function (e) {
        var rect = wave.getBoundingClientRect();
        if (!rect.width) return;
        seekToRatio((e.clientX - rect.left) / rect.width);
      });
      wave.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowRight') { e.preventDefault(); stepBy(15); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); stepBy(-15); }
      });
    }
  });

  window.addEventListener('pagehide', function () {
    audio.pause();
    Object.keys(state.ttsCache).forEach(function (k) {
      try { URL.revokeObjectURL(state.ttsCache[k]); } catch (_) {}
    });
  });

  syncUI();
})();
