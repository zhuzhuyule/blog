// GET /api/dl-stats               → 汇总所有已登记项目的博客点击量 + GitHub Release 总下载量
// GET /api/dl-stats?project=fxpeek → 查询单个项目明细

import { PROJECTS, resolveLatestRelease } from '../dl/[project].js';

const GH_STATS_CACHE_TTL_SEC = 300; // 5 分钟缓存 GitHub Release 总下载数

async function fetchGithubDownloadStats(projectKey, cfg, KV) {
  const cacheKey = 'dl:ghstats:' + projectKey;
  if (KV) {
    try {
      const cached = await KV.get(cacheKey, { type: 'json' });
      if (cached && typeof cached.total === 'number') {
        return cached;
      }
    } catch (_) {
      // 忽略读取异常
    }
  }

  try {
    const resp = await fetch(
      'https://api.github.com/repos/' + cfg.repo + '/releases?per_page=20',
      {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'blog-ause-cc-dl/1.0',
        },
      }
    );
    if (resp.ok) {
      const releases = await resp.json();
      let total = 0;
      const byTag = {};
      if (Array.isArray(releases)) {
        for (const rel of releases) {
          const assets = Array.isArray(rel.assets) ? rel.assets : [];
          let tagSum = 0;
          for (const a of assets) {
            tagSum += Number(a.download_count) || 0;
          }
          total += tagSum;
          if (rel.tag_name) byTag[rel.tag_name] = tagSum;
        }
      }
      const result = { total, byTag, fetchedAt: new Date().toISOString() };
      if (KV) {
        try {
          await KV.put(cacheKey, JSON.stringify(result), {
            expirationTtl: GH_STATS_CACHE_TTL_SEC,
          });
        } catch (_) {
          // 忽略缓存写入异常
        }
      }
      return result;
    }
  } catch (_) {
    // 忽略上游拉取失败
  }

  return { total: null, byTag: {}, fetchedAt: null };
}

async function buildProjectSummary(projectKey, cfg, KV) {
  const [blogRaw, ghStats, latest] = await Promise.all([
    KV ? KV.get('dl:count:' + projectKey, { type: 'json' }).catch(() => null) : null,
    fetchGithubDownloadStats(projectKey, cfg, KV),
    resolveLatestRelease(projectKey, cfg, KV),
  ]);

  return {
    project: projectKey,
    repo: cfg.repo,
    downloadPath: '/dl/' + projectKey,
    latestTag: latest.tag || null,
    latestAsset: latest.assetName || null,
    latestUrl: latest.url,
    blogClicks: {
      total: Number(blogRaw?.total) || 0,
      daily: blogRaw?.daily || {},
      lastAt: blogRaw?.lastAt || null,
    },
    githubReleases: {
      totalDownloads: ghStats.total,
      byTag: ghStats.byTag,
      fetchedAt: ghStats.fetchedAt,
    },
  };
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const projectParam = (url.searchParams.get('project') || '').toLowerCase();
  const KV = env.STATS_KV;

  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'public, max-age=60',
    'Access-Control-Allow-Origin': '*',
  };

  if (projectParam) {
    const cfg = PROJECTS[projectParam];
    if (!cfg) {
      return new Response(JSON.stringify({ error: 'Unknown project' }), {
        status: 404,
        headers,
      });
    }
    const summary = await buildProjectSummary(projectParam, cfg, KV);
    return new Response(JSON.stringify(summary, null, 2), { headers });
  }

  const keys = Object.keys(PROJECTS);
  const list = await Promise.all(
    keys.map((k) => buildProjectSummary(k, PROJECTS[k], KV))
  );
  return new Response(JSON.stringify({ projects: list }, null, 2), { headers });
}
