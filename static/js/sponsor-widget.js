/**
 * Ause.cc Shared Sponsor Dialog Component (Zero-Dependency, Shadow DOM Isolated)
 * Reusable across blog.ause.cc, fxpeek.ause.cc, peek.ause.cc, display.ause.cc.
 * Synced with fxpeek latest polish (a17e00a + e05dfdb): 256x288 QR card, refined labels, animated thank-you check card.
 */
(function (global) {
  'use strict';

  if (global.AuseSponsor && global.AuseSponsor.__initialized) return;

  const SVG_NS = 'http://www.w3.org/2000/svg';

  const STYLES = `
    :host {
      all: initial;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, sans-serif;
      color: #0F172A;
    }
    * { box-sizing: border-box; }
    dialog {
      padding: 0;
      border: 1px solid #E2E8F0;
      border-radius: 12px;
      background: #FFFFFF;
      color: #0F172A;
      width: min(440px, calc(100vw - 28px));
      max-height: calc(100vh - 32px);
      overflow-y: auto;
      box-shadow: 0 24px 60px -16px rgba(15, 23, 42, 0.22), 0 4px 14px rgba(15, 23, 42, 0.06);
      margin: auto;
    }
    dialog::backdrop {
      background: rgba(15, 23, 42, 0.42);
      backdrop-filter: blur(4px);
      -webkit-backdrop-filter: blur(4px);
    }
    .head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      padding: 18px 20px 14px;
      border-bottom: 1px solid #EAECEF;
    }
    .title {
      margin: 0;
      font-size: 16px;
      font-weight: 600;
      color: #0F172A;
      line-height: 1.35;
    }
    .sub {
      margin: 4px 0 0;
      font-size: 12.5px;
      color: #64748B;
      line-height: 1.5;
    }
    .close-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 30px;
      height: 30px;
      border: 1px solid transparent;
      border-radius: 7px;
      background: transparent;
      color: #64748B;
      cursor: pointer;
      flex-shrink: 0;
      transition: background-color 0.15s ease, color 0.15s ease;
    }
    .close-btn:hover {
      background: #F1F5F9;
      color: #0F172A;
    }
    .body {
      padding: 16px 20px 20px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .tabs {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 4px;
      padding: 3px;
      border-radius: 8px;
      background: #F1F5F9;
      border: 1px solid #E2E8F0;
    }
    .tab {
      border: 0;
      border-radius: 6px;
      padding: 7px 10px;
      font-size: 13px;
      font-weight: 500;
      color: #475569;
      background: transparent;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .tab[aria-selected="true"] {
      background: #FFFFFF;
      color: #0F766E;
      font-weight: 600;
      box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);
    }
    .qr-stage {
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 304px;
      padding: 14px;
      border: 1px solid #E2E8F0;
      border-radius: 10px;
      background: #FAFBFC;
    }
    .qr-img {
      display: block;
      width: 256px;
      height: 288px;
      max-width: 100%;
      object-fit: contain;
      border-radius: 8px;
      border: 1px solid rgba(15, 23, 42, 0.07);
      background: #FFFFFF;
      box-shadow: 0 6px 18px -6px rgba(15, 23, 42, 0.1);
    }
    .qr-fallback {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      gap: 8px;
      padding: 16px;
      color: #64748B;
      font-size: 12.5px;
    }
    .divider {
      height: 1px;
      background: #EAECEF;
    }
    .form {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .form-intro {
      margin: 0;
      font-size: 12.5px;
      color: #475569;
      line-height: 1.55;
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .label {
      font-size: 12px;
      font-weight: 500;
      color: #334155;
    }
    .input {
      width: 100%;
      padding: 8px 10px;
      border: 1px solid #CBD5E1;
      border-radius: 6px;
      font-size: 13px;
      color: #0F172A;
      background: #FFFFFF;
      outline: none;
      transition: border-color 0.15s ease, box-shadow 0.15s ease;
    }
    .input:focus {
      border-color: #0F766E;
      box-shadow: 0 0 0 3px rgba(15, 118, 110, 0.12);
    }
    .hp {
      position: absolute;
      left: -9999px;
      width: 1px;
      height: 1px;
      overflow: hidden;
    }
    .submit-btn {
      width: 100%;
      padding: 9px 14px;
      border: 1px solid #0F766E;
      border-radius: 7px;
      background: #0F766E;
      color: #FFFFFF;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      transition: background-color 0.15s ease, opacity 0.15s ease;
    }
    .submit-btn:hover { background: #115E59; border-color: #115E59; }
    .submit-btn:disabled { opacity: 0.65; cursor: not-allowed; }
    .submit-btn.is-confirmed { background: #0F766E; border-color: #0F766E; opacity: 1; }
    .status {
      margin: 0;
      font-size: 12.5px;
      line-height: 1.5;
      color: #475569;
    }
    .status.is-err { color: #BE123C; }

    @keyframes thankyouReveal {
      0% { opacity: 0; transform: translateY(6px) scale(0.985); }
      100% { opacity: 1; transform: translateY(0) scale(1); }
    }
    @keyframes thankyouCheckDraw {
      0% { stroke-dashoffset: 24; }
      100% { stroke-dashoffset: 0; }
    }
    .submit-thankyou {
      display: flex;
      align-items: flex-start;
      gap: 11px;
      padding: 12px 14px;
      border-radius: 8px;
      border: 1px solid #99F6E4;
      background: #F0FDFA;
      margin-bottom: 2px;
    }
    .submit-thankyou.is-animated {
      animation: thankyouReveal 320ms cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    .thankyou-badge {
      width: 28px;
      height: 28px;
      border-radius: 999px;
      background: #FFFFFF;
      border: 1px solid #99F6E4;
      color: #0F766E;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      margin-top: 1px;
    }
    .thankyou-check {
      stroke-dasharray: 24;
      stroke-dashoffset: 0;
    }
    .submit-thankyou.is-animated .thankyou-check {
      animation: thankyouCheckDraw 380ms cubic-bezier(0.22, 1, 0.36, 1) 110ms both;
    }
    .thankyou-copy {
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .thankyou-title {
      margin: 0;
      font-size: 13.5px;
      font-weight: 620;
      line-height: 1.35;
      color: #115E59;
    }
    .thankyou-desc {
      margin: 0;
      font-size: 12.25px;
      line-height: 1.48;
      color: #334155;
    }
    @media (prefers-reduced-motion: reduce) {
      .submit-thankyou.is-animated,
      .submit-thankyou.is-animated .thankyou-check {
        animation: none;
      }
    }

    .ext-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-top: 2px;
      font-size: 12px;
      color: #64748B;
    }
    .ext-link {
      color: #0F766E;
      text-decoration: none;
      font-weight: 500;
    }
    .ext-link:hover { text-decoration: underline; }
    .is-hidden { display: none !important; }
  `;

  function el(tag, attrs, text) {
    const node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (attrs[k] !== undefined && attrs[k] !== null) {
          node.setAttribute(k, String(attrs[k]));
        }
      });
    }
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function svgClose() {
    const s = document.createElementNS(SVG_NS, 'svg');
    s.setAttribute('width', '16');
    s.setAttribute('height', '16');
    s.setAttribute('viewBox', '0 0 20 20');
    s.setAttribute('fill', 'none');
    s.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', 'M5.5 5.5L14.5 14.5M14.5 5.5L5.5 14.5');
    p.setAttribute('stroke', 'currentColor');
    p.setAttribute('stroke-width', '1.6');
    p.setAttribute('stroke-linecap', 'round');
    s.appendChild(p);
    return s;
  }

  function svgCheckBadge() {
    const s = document.createElementNS(SVG_NS, 'svg');
    s.setAttribute('width', '18');
    s.setAttribute('height', '18');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('fill', 'none');
    const c = document.createElementNS(SVG_NS, 'circle');
    c.setAttribute('cx', '12');
    c.setAttribute('cy', '12');
    c.setAttribute('r', '9.5');
    c.setAttribute('stroke', 'currentColor');
    c.setAttribute('stroke-width', '1.6');
    c.setAttribute('stroke-opacity', '0.28');
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('class', 'thankyou-check');
    p.setAttribute('d', 'M7.5 12.4L10.6 15.5L16.7 9.1');
    p.setAttribute('stroke', 'currentColor');
    p.setAttribute('stroke-width', '2.1');
    p.setAttribute('stroke-linecap', 'round');
    p.setAttribute('stroke-linejoin', 'round');
    s.appendChild(c);
    s.appendChild(p);
    return s;
  }

  function createInstance() {
    const host = document.createElement('div');
    host.id = 'ause-sponsor-host';
    const shadow = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = STYLES;
    shadow.appendChild(style);

    const dialog = el('dialog', { 'aria-labelledby': 'ause-sp-title' });

    const head = el('div', { class: 'head' });
    const headCopy = el('div');
    const titleEl = el('h3', { id: 'ause-sp-title', class: 'title' }, '微信 / 支付宝赞赏');
    const subEl = el('p', { class: 'sub' }, '完全自愿，感谢支持独立开源工具持续维护');
    headCopy.appendChild(titleEl);
    headCopy.appendChild(subEl);

    const closeBtn = el('button', { type: 'button', class: 'close-btn', 'aria-label': '关闭弹窗' });
    closeBtn.appendChild(svgClose());
    head.appendChild(headCopy);
    head.appendChild(closeBtn);

    const body = el('div', { class: 'body' });

    const tabs = el('div', { class: 'tabs', role: 'tablist', 'aria-label': '赞赏方式' });
    const tabWechat = el('button', { type: 'button', role: 'tab', class: 'tab', 'aria-selected': 'true', 'data-ch': 'wechat' }, '微信赞赏');
    const tabAlipay = el('button', { type: 'button', role: 'tab', class: 'tab', 'aria-selected': 'false', 'data-ch': 'alipay' }, '支付宝赞赏');
    tabs.appendChild(tabWechat);
    tabs.appendChild(tabAlipay);

    const qrStage = el('div', { class: 'qr-stage' });
    const qrImg = el('img', { class: 'qr-img is-hidden', alt: '赞赏收款码', width: '256', height: '288', decoding: 'async' });
    const qrFallback = el('div', { class: 'qr-fallback' }, '正在加载赞赏码...');
    qrStage.appendChild(qrImg);
    qrStage.appendChild(qrFallback);

    const divider = el('div', { class: 'divider', 'aria-hidden': 'true' });

    const form = el('form', { class: 'form', novalidate: '' });
    const intro = el('p', { class: 'form-intro' }, '留下邮箱 —— 未来新产品上线优先邀测，并赠送专属兑换码。');

    const emailField = el('div', { class: 'field' });
    emailField.appendChild(el('label', { class: 'label', for: 'ause-sp-email' }, '邮箱地址（可选）'));
    const emailInput = el('input', { id: 'ause-sp-email', name: 'email', type: 'email', class: 'input', autocomplete: 'email', placeholder: 'you@example.com' });
    emailField.appendChild(emailInput);

    const noteField = el('div', { class: 'field' });
    noteField.appendChild(el('label', { class: 'label', for: 'ause-sp-note' }, '备注（可选）'));
    const noteInput = el('input', { id: 'ause-sp-note', name: 'note', type: 'text', class: 'input', maxlength: '200', autocomplete: 'off', placeholder: '例如：赞赏金额、付款昵称 / 尾号或留言' });
    noteField.appendChild(noteInput);

    const hpWrap = el('div', { class: 'hp', 'aria-hidden': 'true' });
    const hpInput = el('input', { name: 'website', type: 'text', tabindex: '-1', autocomplete: 'off' });
    hpWrap.appendChild(hpInput);

    const thankyouEl = el('div', { class: 'submit-thankyou is-hidden', role: 'status', 'aria-live': 'polite' });
    const badgeWrap = el('span', { class: 'thankyou-badge', 'aria-hidden': 'true' });
    badgeWrap.appendChild(svgCheckBadge());
    const tyCopy = el('div', { class: 'thankyou-copy' });
    tyCopy.appendChild(el('p', { class: 'thankyou-title' }, '感谢支持，已收到你的登记'));
    tyCopy.appendChild(el('p', { class: 'thankyou-desc' }, '未来新产品上线或发放专属兑换码时，我们会第一时间通过邮件通知你。'));
    thankyouEl.appendChild(badgeWrap);
    thankyouEl.appendChild(tyCopy);

    const statusEl = el('p', { class: 'status is-hidden', role: 'status', 'aria-live': 'polite' });
    const submitBtn = el('button', { type: 'submit', class: 'submit-btn' }, '提交登记');

    form.appendChild(intro);
    form.appendChild(emailField);
    form.appendChild(noteField);
    form.appendChild(hpWrap);
    form.appendChild(thankyouEl);
    form.appendChild(statusEl);
    form.appendChild(submitBtn);

    const extRow = el('div', { class: 'ext-row' });
    extRow.appendChild(el('span', null, '也支持国际卡 / 账单透明赞助'));
    const ghLink = el('a', { class: 'ext-link', href: 'https://github.com/sponsors/zhuzhuyule', target: '_blank', rel: 'noopener noreferrer' }, 'GitHub Sponsors →');
    extRow.appendChild(ghLink);

    body.appendChild(tabs);
    body.appendChild(qrStage);
    body.appendChild(divider);
    body.appendChild(form);
    body.appendChild(extRow);

    dialog.appendChild(head);
    dialog.appendChild(body);
    shadow.appendChild(dialog);
    document.body.appendChild(host);

    let confirmTimer = null;
    let state = {
      product: 'blog',
      channel: 'wechat',
      apiBase: 'https://support.ause.cc',
      fallbackQr: { wechat: '', alipay: '' },
      githubSponsorsUrl: 'https://github.com/sponsors/zhuzhuyule',
    };

    function hideThankyou() {
      thankyouEl.classList.add('is-hidden');
      thankyouEl.classList.remove('is-animated');
    }

    function showThankyou() {
      thankyouEl.classList.remove('is-hidden', 'is-animated');
      void thankyouEl.offsetWidth;
      thankyouEl.classList.add('is-animated');
    }

    function resetSubmitButton() {
      clearTimeout(confirmTimer);
      submitBtn.disabled = false;
      submitBtn.classList.remove('is-confirmed');
      submitBtn.textContent = '提交登记';
    }

    function setStatus(msg, kind) {
      statusEl.textContent = msg || '';
      statusEl.className = 'status' + (msg ? (kind === 'err' ? ' is-err' : '') : ' is-hidden');
    }

    function loadQr(channel) {
      state.channel = channel;
      tabWechat.setAttribute('aria-selected', channel === 'wechat' ? 'true' : 'false');
      tabAlipay.setAttribute('aria-selected', channel === 'alipay' ? 'true' : 'false');

      const remoteUrl = state.apiBase ? (state.apiBase.replace(/\/+$/, '') + '/assets/qr/' + channel) : '';
      const fallbackUrl = (state.fallbackQr && state.fallbackQr[channel]) || '';
      const primary = remoteUrl || fallbackUrl;

      qrImg.classList.add('is-hidden');
      qrFallback.classList.remove('is-hidden');
      qrFallback.textContent = '正在加载赞赏码...';

      if (!primary) {
        qrFallback.textContent = '收款码暂未配置';
        return;
      }

      let triedFallback = false;
      qrImg.onload = function () {
        qrImg.classList.remove('is-hidden');
        qrFallback.classList.add('is-hidden');
      };
      qrImg.onerror = function () {
        if (!triedFallback && fallbackUrl && primary !== fallbackUrl) {
          triedFallback = true;
          qrImg.src = fallbackUrl;
          return;
        }
        qrImg.classList.add('is-hidden');
        qrFallback.classList.remove('is-hidden');
        qrFallback.textContent = '暂无法加载收款码，请稍后重试或使用 GitHub Sponsors。';
      };
      qrImg.src = primary;
    }

    [emailInput, noteInput].forEach(function (inp) {
      inp.addEventListener('input', function () {
        if (!thankyouEl.classList.contains('is-hidden')) {
          hideThankyou();
          resetSubmitButton();
        }
      });
    });

    tabWechat.addEventListener('click', function () { loadQr('wechat'); });
    tabAlipay.addEventListener('click', function () { loadQr('alipay'); });
    closeBtn.addEventListener('click', function () { dialog.close(); });
    dialog.addEventListener('click', function (ev) {
      if (ev.target === dialog) dialog.close();
    });

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      const email = (emailInput.value || '').trim();
      const note = (noteInput.value || '').trim();
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        hideThankyou();
        setStatus('请输入有效的邮箱地址。', 'err');
        emailInput.focus();
        return;
      }
      if (!state.apiBase) {
        hideThankyou();
        setStatus('当前为纯静态预览模式，欢迎通过邮件或 GitHub 联系登记。', 'err');
        return;
      }

      clearTimeout(confirmTimer);
      hideThankyou();
      submitBtn.classList.remove('is-confirmed');
      submitBtn.disabled = true;
      submitBtn.textContent = '正在提交...';
      setStatus('', '');

      fetch(state.apiBase.replace(/\/+$/, '') + '/api/supporters/note', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          product: state.product,
          channel: state.channel,
          email: email,
          note: note,
          website: hpInput.value || '',
          locale: 'zh',
        }),
      })
        .then(function (res) {
          return res.json().catch(function () { return {}; }).then(function (data) {
            return { ok: res.ok, status: res.status, data: data };
          });
        })
        .then(function (r) {
          if (r.ok) {
            setStatus('', '');
            showThankyou();
            submitBtn.disabled = false;
            submitBtn.classList.add('is-confirmed');
            submitBtn.textContent = '已收到，感谢支持';
            emailInput.value = '';
            noteInput.value = '';
            confirmTimer = setTimeout(resetSubmitButton, 4200);
            return;
          }
          if (r.status === 429) {
            setStatus('提交过于频繁，请稍后再试。', 'err');
          } else {
            setStatus((r.data && r.data.error) || '当前无法连接登记服务，请稍后重试。', 'err');
          }
          resetSubmitButton();
        })
        .catch(function () {
          setStatus('登记服务暂未连通（扫码赞赏不受影响，可直接发邮件告知）。', 'err');
          resetSubmitButton();
        });
    });

    return {
      open: function (opts) {
        opts = opts || {};
        state.product = opts.product || state.product || 'blog';
        if (opts.apiBase !== undefined) state.apiBase = opts.apiBase;
        if (opts.fallbackQr) state.fallbackQr = opts.fallbackQr;
        if (opts.githubSponsorsUrl) {
          state.githubSponsorsUrl = opts.githubSponsorsUrl;
          ghLink.href = state.githubSponsorsUrl;
        }
        hideThankyou();
        resetSubmitButton();
        setStatus('', '');
        loadQr(opts.channel || 'wechat');
        if (typeof dialog.showModal === 'function') {
          if (!dialog.open) dialog.showModal();
        } else {
          dialog.setAttribute('open', '');
        }
      },
      close: function () {
        if (dialog.open) dialog.close();
      },
    };
  }

  let singleton = null;

  global.AuseSponsor = {
    __initialized: true,
    open: function (opts) {
      if (!singleton) singleton = createInstance();
      singleton.open(opts);
    },
    close: function () {
      if (singleton) singleton.close();
    },
  };
})(window);
