/* 文章双层交互波形语音播读播放器：优先播放上传的预生成音频资源，缺失或加载失败时自动回退浏览器内置 speechSynthesis TTS */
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
  var isPrebuilt = !!prebuiltSrc;
  var speechSupported = typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';

  /* 若文章无预生成音频且当前浏览器不支持内置语音合成，则隐藏卡片避免出现无效按钮 */
  if (!isPrebuilt && !speechSupported) {
    cards.forEach(function (card) { card.style.display = 'none'; });
    return;
  }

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
    mode: isPrebuilt ? 'prebuilt' : 'speech',
    duration: 0,
    currentTime: 0,
    segments: [],
    segIndex: -1,
    speechSession: 0,
    selectedVoice: null,
    activePara: null
  };

  /* 智能挑选最佳中文内置声线（优先 Edge 云端自然声线 Online (Natural)，次选 macOS/Google 高质量中文声线） */
  function pickBestZhVoice() {
    if (!speechSupported) return null;
    var voices = window.speechSynthesis.getVoices() || [];
    if (!voices.length) return null;

    var zhVoices = voices.filter(function (v) {
      return /^zh([_-]|$)/i.test(v.lang || '') || /chinese|mandarin|普通话|中文|晓晓|云希|云健|婷婷/i.test(v.name || '');
    });
    if (!zhVoices.length) return null;

    var best = null;
    var bestScore = -1;
    for (var i = 0; i < zhVoices.length; i++) {
      var v = zhVoices[i];
      var name = v.name || '';
      var lang = (v.lang || '').toLowerCase();
      var score = 0;

      if (lang === 'zh-cn' || lang === 'zh_cn') score += 40;
      else if (lang.indexOf('zh') === 0) score += 20;

      if (/natural|online/i.test(name)) score += 100;
      if (/xiaoxiao|yunxi|yunjian|xiaoyi|yunyang|晓晓|云希|云健/i.test(name)) score += 35;
      if (/enhanced|premium|siri/i.test(name)) score += 45;
      if (/ting-?ting|婷婷|meijia|美嘉|sinji|善怡|google\s*普通话/i.test(name)) score += 35;
      if (/microsoft/i.test(name)) score += 15;
      if (/eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley/i.test(name)) score -= 20;
      if (v.default) score += 5;

      if (score > bestScore) {
        bestScore = score;
        best = v;
      }
    }
    return best;
  }

  function formatSpeechBadge(voice) {
    if (!voice) return '浏览器朗读';
    var name = voice.name || '';
    if (/online|natural/i.test(name)) {
      if (/xiaoxiao/i.test(name)) return '自然 · 晓晓';
      if (/yunxi/i.test(name)) return '自然 · 云希';
      if (/yunjian/i.test(name)) return '自然 · 云健';
      if (/xiaoyi/i.test(name)) return '自然 · 晓伊';
      if (/yunyang/i.test(name)) return '自然 · 云扬';
      return '自然语音';
    }
    return '浏览器朗读';
  }

  function refreshSpeechVoice() {
    if (!speechSupported) return;
    state.selectedVoice = pickBestZhVoice();
    if (state.mode === 'speech') {
      var label = formatSpeechBadge(state.selectedVoice);
      var isNatural = state.selectedVoice && /online|natural/i.test(state.selectedVoice.name || '');
      cards.forEach(function (card) {
        var b = card.querySelector('[data-audio-badge]');
        var bt = card.querySelector('[data-audio-badge-text]');
        if (b) b.classList.toggle('is-ai', !!isNatural);
        if (bt) bt.textContent = label;
      });
    }
  }

  if (speechSupported) {
    refreshSpeechVoice();
    if (typeof window.speechSynthesis.addEventListener === 'function') {
      window.speechSynthesis.addEventListener('voiceschanged', refreshSpeechVoice);
    } else {
      window.speechSynthesis.onvoiceschanged = refreshSpeechVoice;
    }
  }

  /* 按文章标题生成自然起伏的语音包络波形柱高度（20% ~ 96%） */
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
        totalText = '按段朗读';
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

      if (raw.length <= 220) {
        list.push({ text: raw, el: node });
      } else {
        var parts = raw.split(/(?<=[。！？!?])/);
        var buf = '';
        for (var j = 0; j < parts.length; j++) {
          if ((buf + parts[j]).length > 220 && buf) {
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

  function stopSpeech(keepIndex) {
    state.speechSession += 1;
    if (speechSupported) {
      try { window.speechSynthesis.cancel(); } catch (_) {}
    }
    state.playing = false;
    state.loading = false;
    if (!keepIndex) {
      state.segIndex = -1;
      clearParaHighlight();
    }
  }

  function speakSegment(idx, session) {
    if (!speechSupported) {
      syncUI('当前浏览器不支持语音朗读');
      return;
    }
    if (session !== state.speechSession) return;
    if (idx < 0 || idx >= state.segments.length) {
      state.playing = false;
      state.loading = false;
      state.segIndex = -1;
      clearParaHighlight();
      syncUI('全文朗读完成');
      return;
    }

    if (!state.selectedVoice) refreshSpeechVoice();

    state.segIndex = idx;
    state.playing = true;
    state.loading = false;
    var seg = state.segments[idx];
    highlightPara(seg.el);
    syncUI('');

    if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
      try { window.speechSynthesis.cancel(); } catch (_) {}
    }

    var utter = new SpeechSynthesisUtterance(seg.text);
    utter.lang = (state.selectedVoice && state.selectedVoice.lang) || 'zh-CN';
    if (state.selectedVoice) utter.voice = state.selectedVoice;
    utter.rate = RATES[rateIndex];
    utter.volume = state.muted ? 0 : state.volume;

    utter.onend = function () {
      if (session !== state.speechSession) return;
      speakSegment(idx + 1, session);
    };

    utter.onerror = function (ev) {
      if (session !== state.speechSession) return;
      if (ev && (ev.error === 'canceled' || ev.error === 'interrupted')) return;
      state.playing = false;
      state.loading = false;
      clearParaHighlight();
      if (ev && ev.error === 'not-allowed') {
        syncUI('请点击播放按钮启动朗读');
      } else {
        syncUI('浏览器语音播读中断，请重试');
      }
    };

    try {
      window.speechSynthesis.speak(utter);
    } catch (_) {
      state.playing = false;
      clearParaHighlight();
      syncUI('浏览器语音启动失败');
    }
  }

  function switchToSpeechFallback(statusMsg) {
    if (!speechSupported) {
      syncUI('音频加载失败，且浏览器不支持语音朗读');
      return;
    }
    state.mode = 'speech';
    refreshSpeechVoice();
    syncUI(statusMsg || '预生成音频不可用，已切换浏览器朗读');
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
        audio.volume = state.volume;
        audio.play().then(function () {
          state.loading = false;
          state.playing = true;
          syncUI('');
        }).catch(function () {
          state.loading = false;
          state.playing = false;
          switchToSpeechFallback('音频无法播放，已切至浏览器朗读');
        });
      }
      return;
    }

    if (state.playing) {
      stopSpeech(true);
      syncUI('已暂停');
      return;
    }

    if (!state.segments.length) state.segments = collectReadableSegments();
    if (!state.segments.length) {
      syncUI('未提取到可朗读段落');
      return;
    }
    state.speechSession += 1;
    var startIdx = state.segIndex >= 0 && state.segIndex < state.segments.length ? state.segIndex : 0;
    speakSegment(startIdx, state.speechSession);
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
    state.speechSession += 1;
    speakSegment(targetIdx, state.speechSession);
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
    state.speechSession += 1;
    speakSegment(next, state.speechSession);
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
    if (state.mode === 'prebuilt' && state.playing) {
      state.loading = true;
      syncUI('缓冲中…');
    }
  });
  audio.addEventListener('playing', function () {
    if (state.mode === 'prebuilt') {
      state.loading = false;
      state.playing = true;
      syncUI('');
    }
  });
  audio.addEventListener('ended', function () {
    if (state.mode === 'prebuilt') {
      state.playing = false;
      state.currentTime = state.duration;
      syncUI('播读完成');
    }
  });
  audio.addEventListener('error', function () {
    state.loading = false;
    state.playing = false;
    if (state.mode === 'prebuilt') {
      switchToSpeechFallback('预生成音频不可用，已切至浏览器朗读');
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
        if (state.mode === 'prebuilt') {
          audio.playbackRate = RATES[rateIndex];
          syncUI();
        } else if (state.playing && state.segIndex >= 0) {
          state.speechSession += 1;
          speakSegment(state.segIndex, state.speechSession);
        } else {
          syncUI();
        }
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
        if (state.mode === 'speech' && state.playing && state.segIndex >= 0) {
          state.speechSession += 1;
          speakSegment(state.segIndex, state.speechSession);
        } else {
          syncUI();
        }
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

    function setVolumeValue(v, applyLiveSpeech) {
      v = Math.min(1, Math.max(0, v));
      state.volume = v;
      state.muted = v === 0;
      if (v > 0) state.lastNonZeroVol = v;
      audio.volume = v;
      audio.muted = state.muted;
      try { localStorage.setItem('blog-audio-vol', String(v)); } catch (_) {}
      if (applyLiveSpeech && state.mode === 'speech' && state.playing && state.segIndex >= 0) {
        state.speechSession += 1;
        speakSegment(state.segIndex, state.speechSession);
      } else {
        syncUI();
      }
    }

    var volTrack = card.querySelector('[data-audio-vol]');
    if (volTrack) {
      var draggingVol = false;
      function applyVolFromY(clientY, liveSpeech) {
        var rect = volTrack.getBoundingClientRect();
        if (!rect.height) return;
        var ratio = (rect.bottom - clientY) / rect.height;
        setVolumeValue(Math.round(Math.min(1, Math.max(0, ratio)) * 100) / 100, liveSpeech);
      }
      volTrack.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        draggingVol = true;
        if (volTrack.setPointerCapture) volTrack.setPointerCapture(e.pointerId);
        applyVolFromY(e.clientY, false);
      });
      volTrack.addEventListener('pointermove', function (e) {
        if (!draggingVol) return;
        applyVolFromY(e.clientY, false);
      });
      function endVolDrag(e) {
        if (!draggingVol) return;
        draggingVol = false;
        if (volTrack.releasePointerCapture) {
          try { volTrack.releasePointerCapture(e.pointerId); } catch (_) {}
        }
        if (state.mode === 'speech' && state.playing && state.segIndex >= 0) {
          state.speechSession += 1;
          speakSegment(state.segIndex, state.speechSession);
        }
      }
      volTrack.addEventListener('pointerup', endVolDrag);
      volTrack.addEventListener('pointercancel', endVolDrag);
      volTrack.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
          e.preventDefault();
          setVolumeValue((state.muted ? 0 : state.volume) + 0.05, true);
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
          e.preventDefault();
          setVolumeValue((state.muted ? 0 : state.volume) - 0.05, true);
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
    stopSpeech(false);
  });

  syncUI();
})();
