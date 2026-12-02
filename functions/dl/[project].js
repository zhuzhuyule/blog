// GET /dl/:project → 统计博客渠道下载点击（STATS_KV），302 跳转至最新 GitHub Release 安装包
// 通过 github.com/:repo/releases/latest 302 Location 跳转头解析最新 tag 并拼接 zip 直链，避免未认证 GitHub API 限流
// 后续新增开源项目只需在 PROJECTS 白名单中追加一项即可复用

export const PROJECTS = {
  fxpeek: {
    repo: 'zhuzhuyule/FxPeek',
    buildAssetName: (tag) => `FxPeek-${tag}.zip`,
    assetPattern: /^FxPeek-v[\d.]+\.zip$/i,
    fallbackUrl: 'https://github.com/zhuzhuyule/FxPeek/releases/latest',
  },
};

const RELEASE_CACHE_TTL_SEC = 600; // 10 分钟缓存最新 Release 附件地址
const RELEASE_CACHE_PREFIX = 'dl:release:v2:';
const MAX_DAILY_KEYS = 90;
const CRAWLER_RE =
  /googlebot|bingbot|baiduspider|yandexbot|duckduckbot|bytespider|ahrefsbot|semrushbot|facebookexternalhit|twitterbot|slackbot|discordbot|linkedinbot|whatsapp|telegrambot/i;

function getTodayUtc() {
  return new Date().toISOString().slice(0, 10);
}

export function extractTagFromLocation(locationHeader) {
  if (!locationHeader || typeof locationHeader !== 'string') return '';
  const match = locationHeader.match(/\/releases\/tag\/([^/?#]+)/i);
  if (!match || !match[1]) return '';
  try {
    const tag = decodeURIComponent(match[1]).trim();
    if (!tag || tag.includes('/') || tag.includes('..') || /\s/.test(tag)) {
      return '';
    }
    return tag;
  } catch (_) {
    return '';
  }
}

async function fetchLatestTagViaRedirect(repo) {
  const latestUrl = 'https://github.com/' + repo + '/releases/latest';
  const headers = {
    'User-Agent': 'blog-ause-cc-dl/2.0',
    Accept: 'text/html,application/xhtml+xml',
  };

  for (const method of ['HEAD', 'GET']) {
    try {
      const resp = await fetch(latestUrl, {
        method,
        redirect: 'manual',
        headers,
      });
      const location = resp.headers.get('location') || '';
      const tag = extractTagFromLocation(location);
      if (tag) return tag;
    } catch (_) {
      // 网络异常时继续尝试下一种方式或走兜底
    }
  }

  return '';
}

export async function resolveLatestRelease(projectKey, cfg, KV) {
  const cacheKey = RELEASE_CACHE_PREFIX + projectKey;
  if (KV) {
    try {
      const cached = await KV.get(cacheKey, { type: 'json' });
      if (cached && cached.url && cached.tag) {
        return cached;
      }
    } catch (_) {
      // 忽略缓存读取异常，降级直查跳转头
    }
  }

  const tag = await fetchLatestTagViaRedirect(cfg.repo);
  if (tag) {
    const assetName =
      typeof cfg.buildAssetName === 'function'
        ? cfg.buildAssetName(tag)
        : `${projectKey}-${tag}.zip`;
    const downloadUrl =
      'https://github.com/' +
      cfg.repo +
      '/releases/download/' +
      encodeURIComponent(tag) +
      '/' +
      encodeURIComponent(assetName);

    const result = {
      tag,
      assetName,
      url: downloadUrl,
      fetchedAt: new Date().toISOString(),
    };

    if (KV) {
      try {
        await KV.put(cacheKey, JSON.stringify(result), {
          expirationTtl: RELEASE_CACHE_TTL_SEC,
        });
      } catch (_) {
        // 忽略写入失败
      }
    }
    return result;
  }

  return {
    tag: '',
    assetName: '',
    url: cfg.fallbackUrl,
    fetchedAt: new Date().toISOString(),
  };
}

async function recordDownloadClick(projectKey, KV) {
  if (!KV) return;
  const statsKey = 'dl:count:' + projectKey;
  try {
    const existing = (await KV.get(statsKey, { type: 'json' })) || {};
    const total = (Number(existing.total) || 0) + 1;
    const daily =
      existing.daily && typeof existing.daily === 'object'
        ? Object.assign({}, existing.daily)
        : {};
    const day = getTodayUtc();
    daily[day] = (Number(daily[day]) || 0) + 1;

    // 保留最近 90 天按日统计，防止 KV 值无限增长
    const days = Object.keys(daily).sort();
    if (days.length > MAX_DAILY_KEYS) {
      for (let i = 0; i < days.length - MAX_DAILY_KEYS; i++) {
        delete daily[days[i]];
      }
    }

    await KV.put(
      statsKey,
      JSON.stringify({
        total,
        daily,
        lastAt: new Date().toISOString(),
      })
    );
  } catch (_) {
    // 统计写入失败绝不阻断用户下载
  }
}

export async function onRequest(context) {
  const { params, env, request } = context;
  const projectKey = String(params.project || '').toLowerCase();
  const cfg = PROJECTS[projectKey];

  if (!cfg) {
    return new Response('Not Found', {
      status: 404,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  const KV = env.STATS_KV;
  const resolved = await resolveLatestRelease(projectKey, cfg, KV);

  // 仅对非爬虫 GET 请求记一次下载点击，且用 waitUntil 异步落盘不拖慢跳转
  const ua = request.headers.get('user-agent') || '';
  if (request.method === 'GET' && !CRAWLER_RE.test(ua) && KV) {
    context.waitUntil(recordDownloadClick(projectKey, KV));
  }

  return new Response(null, {
    status: 302,
    headers: {
      Location: resolved.url,
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'X-Robots-Tag': 'noindex',
    },
  });
}
