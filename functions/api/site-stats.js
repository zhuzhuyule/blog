var CACHE_TTL = 300; // 5 分钟缓存

function today() {
  return new Date().toISOString().slice(0, 10);
}

function daysAgo(n) {
  var d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
}

async function cfQuery(env, query) {
  var resp = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers: {
      'X-Auth-Email': env.CF_API_EMAIL,
      'X-Auth-Key': env.CF_API_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query }),
  });
  return resp.json();
}

function buildSiteQuery(env, dateGe, dateLe) {
  var filters = [
    '{ siteTag: "' + env.CF_SITE_TAG + '" }',
    '{ date_geq: "' + dateGe + '" }',
  ];
  if (dateLe) filters.push('{ date_leq: "' + dateLe + '" }');

  return 'query { viewer { accounts(filter: { accountTag: "' + env.CF_ACCOUNT_ID + '" }) { data: rumPageloadEventsAdaptiveGroups(filter: { AND: [' + filters.join(',') + '] }, limit: 1) { count } } } }';
}

function extractCount(data) {
  return data?.data?.viewer?.accounts?.[0]?.data?.[0]?.count || 0;
}

export async function onRequestGet(context) {
  var { env } = context;

  if (!env.CF_API_KEY || !env.CF_ACCOUNT_ID || !env.CF_SITE_TAG) {
    return Response.json({ error: 'Missing config' }, { status: 500 });
  }

  var KV = env.STATS_KV;
  var kvKey = 'pv:__site__';
  var cacheKey = 'cache:__site__';
  var now = Date.now();

  var headers = {
    'Cache-Control': 'public, max-age=300',
    'Access-Control-Allow-Origin': '*',
  };

  try {
    // 先查缓存
    if (KV) {
      var cached = await KV.get(cacheKey);
      if (cached) {
        var c = JSON.parse(cached);
        if (now - c.ts < CACHE_TTL * 1000) {
          return Response.json({ total_pageviews: c.pv }, { headers: headers });
        }
      }
    }

    var cutoff = daysAgo(30);

    var stored = null;
    if (KV) {
      var raw = await KV.get(kvKey);
      if (raw) stored = JSON.parse(raw);
    }
    if (!stored) stored = { total: 0, cutoffDate: cutoff };

    // 累加历史数据
    if (stored.cutoffDate < cutoff && KV) {
      var query = buildSiteQuery(env, stored.cutoffDate, daysAgo(31));
      var data = await cfQuery(env, query);
      stored.total += extractCount(data);
      stored.cutoffDate = cutoff;
      await KV.put(kvKey, JSON.stringify(stored));
    }

    // 最近 30 天实时
    var recentQuery = buildSiteQuery(env, cutoff, null);
    var recentData = await cfQuery(env, recentQuery);
    var recentCount = extractCount(recentData);

    var total = stored.total + recentCount;

    // 写入缓存
    if (KV) {
      await KV.put(cacheKey, JSON.stringify({ ts: now, pv: total }));
    }

    return Response.json({ total_pageviews: total }, { headers: headers });
  } catch (err) {
    return Response.json({ error: err.message }, { status: 500 });
  }
}
