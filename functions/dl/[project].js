// GET /dl/:project → 统计博客渠道下载点击（STATS_KV），302 跳转至最新 GitHub Release 安装包
// 后续新增开源项目只需在 PROJECTS 白名单中追加一项即可复用

export const PROJECTS = {
  fxpeek: {
    repo: 'zhuzhuyule/FxPeek',
    assetPattern: /^FxPeek-v[\d.]+\.zip$/i,
    fallbackUrl: 'https://github.com/zhuzhuyule/FxPeek/releases/latest',
  },
};

const RELEASE_CACHE_TTL_SEC = 600; // 10 分钟缓存最新 Release 附件地址，避免触发 GitHub API 限流
const MAX_DAILY_KEYS = 90;
const CRAWLER_RE =
  /googlebot|bingbot|baiduspider|yandexbot|duckduckbot|bytespider|ahrefsbot|semrushbot|facebookexternalhit|twitterbot|slackbot|discordbot|linkedinbot|whatsapp|telegrambot/i;

function getTodayUtc() {
  return new Date().toISOString().slice(0, 10);
}

export async function resolveLatestRelease(projectKey, cfg, KV) {
  const cacheKey = 'dl:release:' + projectKey;
  if (KV) {
    try {
      const cached = await KV.get(cacheKey, { type: 'json' });
      if (cached && cached.url) {
        return cached;
      }
    } catch (_) {
      // 忽略缓存读取异常，降级直查 GitHub
    }
  }

  try {
    const resp = await fetch(
      'https://api.github.com/repos/' + cfg.repo + '/releases/latest',
      {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'blog-ause-cc-dl/1.0',
        },
      }
    );
    if (resp.ok) {
      const data = await resp.json();
      const assets = Array.isArray(data.assets) ? data.assets : [];
      const matched =
        assets.find((a) => cfg.assetPattern.test(a.name || '')) ||
        assets.find((a) => /\.zip$/i.test(a.name || '')) ||
        assets[0];
      if (matched && matched.browser_download_url) {
        const result = {
          tag: data.tag_name || '',
          assetName: matched.name || '',
          url: matched.browser_download_url,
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
    }
  } catch (_) {
    // GitHub API 不可达时走兜底 Releases 页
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
