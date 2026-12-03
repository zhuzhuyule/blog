---
title: "Cloudflare 流量转发与健康检查实战：从官方负载均衡到免费 Workers 容灾"
date: 2026-12-02
description: "厘清 Cloudflare 橙云回源、Standalone Health Checks、Load Balancing Monitor 与免费 Workers 故障转移的真实边界，拆解 /health 探活防假绿、源站放行与零缓存切流等实操细节。"
categories: ["DevOps"]
tags: ["Cloudflare", "Workers", "负载均衡", "健康检查", "高可用"]
tldr:
  summary: "把 Cloudflare 橙云代理背后的「监控告警」和「自动切流」彻底拆清，给出付费负载均衡与 30 行免费 Workers 故障转移两套实战路径。"
  points:
    - "**能力边界**：Standalone Health Checks 仅探活告警不切流，自动容灾需选 Load Balancing（$5/月起）或免费 Workers。"
    - "**安全切流**：Workers 故障转移仅对 GET/HEAD 幂等请求在超时或 5xx 时切备源，避免 POST 重放引发双写。"
    - "**探活避坑**：源站暴露轻量 `/health` 校验返回正文、关闭该路径限流防 429 误杀，并响应 `Cache-Control: no-store`。"
---

![Cloudflare 边缘橙云回源与主备自动故障转移主题主图](cover.webp "Cloudflare 橙云代理、定期健康检查与主备自动切流")

把业务源站藏在 [Cloudflare](https://developers.cloudflare.com/) 橙云后面只是第一步。真正让人睡不安稳的，是半夜主服务器挂了——域名还指着死掉的 IP，访客刷出一屏 522 超时，你得爬起来手动改 DNS 记录。

老问题。顺手翻过不少网上的配置教程，很多把“监控告警”和“自动切流”混为一谈，甚至把不同套餐的功能揉成一团。

这篇文章把 Cloudflare 体系下真正跑得通的流量转发与健康检查拆清楚：哪些免费、哪些收费、探活怎么防“假绿”，以及不想买付费负载均衡时怎么用二十几行 Workers 代码撑起主备自动切换。

环境：Cloudflare Free / Pro / Load Balancing Add-on / Cloudflare Workers（ES Modules）

## 先分清四套能力的真实边界

Cloudflare 控制台里跟“转发”和“健康检查”沾边的功能有四个，名字很像，干的活完全不同：

| 功能模块 | 套餐与费用 | 能自动切备源吗 | 核心定位 |
| :--- | :--- | :---: | :--- |
| **DNS 橙云 + Origin Rules** | 免费可用 | 不能 | 单源站隐藏 IP，可改回源 Host 与端口 |
| **Standalone Health Checks** | Pro 起（Free 额度为 0） | 不能 | 定时探活源站并记录状态，挂了只发告警 |
| **Load Balancing + Monitor** | 付费插件（$5/月起） | 可以 | 多源站池定期探活，故障自动摘除并切流 |
| **Workers 故障转移** | 免费额度 10 万次/天 | 可以 | 边缘脚本按超时或 5xx 实时重试备源站 |

看清这张表，最容易踩的第一个坑就避开了。

**Standalone Health Checks 不会帮你切流量**。它属于 [Cloudflare Health Checks](https://developers.cloudflare.com/health-checks/) 独立监控能力，用来看源站在线率和收邮件/Webhook 告警，适合只有一台源站、想盯宕机的场景。

真正能把死掉的节点自动踢出流量池的，在官方产品里只有 [Cloudflare Load Balancing](https://developers.cloudflare.com/load-balancing/) 配的 **Health Monitor**——或者自己用 [Cloudflare Workers](https://developers.cloudflare.com/workers/) 在边缘层写一层轻量故障转移。

## 为什么把流量放橙云后面，切源快得多

传统改 DNS A 记录做容灾，最头疼的是各级运营商的 DNS 缓存。哪怕你把 TTL 压到 60 秒，依然有部分宽带递归 DNS 硬缓存十几分钟。

流量走 Cloudflare 橙云（Proxied）代理后，结构变了。访客解析到的始终是 Cloudflare 边缘节点 IP，源站地址只保存在边缘配置里。

> 无论背后换的是 Load Balancing 池里的健康节点，还是 Workers 改写的回源地址，访客端完全无感知——**零 DNS 传播延迟，切完立刻生效**。

![Cloudflare 边缘回源与健康检查故障转移架构](cf-health-failover.webp "Cloudflare 边缘回源、定期探活与主备自动切换架构")

## 路线 A：官方 Load Balancing + Monitor 标准配置

如果你的核心站点对稳定性要求高、愿意每月花 $5 省掉维护脚本的精力，官方负载均衡是最稳的选择。

整套配置分三步：先建 **Monitor（探活规则）**，再建 **Pool（主备源站池）**，最后把域名挂到 **Load Balancer** 上。

如果习惯走 IaC 或脚本化管理，用 [Cloudflare API](https://developers.cloudflare.com/api/) 创建 HTTPS 健康探针的核心载荷长这样（敏感凭据均走环境变量）：

```bash
curl -X POST "https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/load_balancers/monitors" \
  -H "Authorization: Bearer ${CF_API_TOKEN}" \
  -H "Content-Type: application/json" \
  --data '{
    "type": "https",
    "description": "Origin HTTPS /health check",
    "method": "GET",
    "path": "/health",
    "expected_codes": "200",
    "expected_body": "ok",
    "interval": 60,
    "timeout": 5,
    "retries": 2,
    "follow_redirects": false,
    "allow_insecure": false
  }'
```

几个关键参数别乱填：

- **`interval` 与 `timeout`**：常规站点设 `60` 秒间隔、`5` 秒超时、`retries: 2` 就够平衡。频率拉得过密反而容易把小机房源站的连接数打满。
- **`expected_body`**：别只校验 HTTP 200。遇到过 Nginx 挂了默认欢迎页或网关返回维护 HTML 同样给 200 的情况，加上短字符串断言（如 `ok`）才靠谱。
- **双池主备（Failover）**：把主源站放 `primary-pool`、备源站放 `backup-pool`，按顺序挂到 Load Balancer 上。平时 100% 走主池，主池所有节点探活失败才自动落到备池。

## 路线 B：不想付费，用 Workers 写 30 行免费主备切流

个人项目或轻量自建服务，给每个域名单独买一套 Load Balancing 并不划算。如果只是“主源超时或抛 5xx 时，边缘自动切到备源”，用 Cloudflare Workers 免费版就能直接顶上。

核心思路很直接：收到请求先带超时控制回源主站，只要网络抛异常、超时或返回 `>= 500` 状态码，立刻改写目标主机把同一请求转发到备源站。

```javascript
// worker.js — 仅针对幂等 GET / HEAD 请求做主备自动故障转移
const PRIMARY_ORIGIN = 'https://origin-a.example.com';
const BACKUP_ORIGIN = 'https://origin-b.example.com';
const TIMEOUT_MS = 4000;

async function fetchWithTimeout(url, request, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      method: request.method,
      headers: request.headers,
      redirect: 'manual',
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export default {
  async fetch(request) {
    const incoming = new URL(request.url);
    const primaryUrl = PRIMARY_ORIGIN + incoming.pathname + incoming.search;
    const isIdempotent = request.method === 'GET' || request.method === 'HEAD';

    try {
      const resp = await fetchWithTimeout(primaryUrl, request, TIMEOUT_MS);
      if (!isIdempotent || resp.status < 500) {
        return resp;
      }
    } catch (_) {
      if (!isIdempotent) {
        return new Response('Primary origin unavailable', { status: 502 });
      }
    }

    const backupUrl = BACKUP_ORIGIN + incoming.pathname + incoming.search;
    return fetchWithTimeout(backupUrl, request, TIMEOUT_MS);
  },
};
```

这里刻意加了一条保护：**只对 `GET` 和 `HEAD` 幂等请求自动切备源重试**。像 `POST` 支付、表单提交这类写操作，主源超时并不代表没执行成功，盲目重放到备源会造成重复扣款或双写脏数据。

部署走官方 [Wrangler CLI](https://developers.cloudflare.com/workers/wrangler/)：

```bash
npx wrangler deploy
```

配好 `routes` 绑定到业务子域名即可接管流量。想补上“主源挂了发通知”，再加一个 `scheduled` Cron Trigger 每 5 分钟 `fetch` 一次主源 `/health`，失败时往企业微信或 Telegram 推一条告警就行。

## 健康检查最容易踩的三个坑

代码和控制台都配完后，上线前还有三处真实踩坑点需要核对。

**只做 TCP 探活会“假绿”**。端口能完成三次握手，只说明内核还在监听，不代表应用进程没死锁、或者上游数据库没断。业务服务一定要暴露一个专用的 `/health` HTTP 端点——只检查进程与最核心的轻量状态，**严禁在 `/health` 里跑慢查询或重计算**，否则探针自己就会把接口拖超时。

**源站限流误杀 Cloudflare 探针**。很多 Nginx / Caddy 反代配了单 IP 频率限制，或者套了 Fail2ban。Cloudflare 边缘探活来自多个 POP 节点，但单节点短时间重试时偶尔会撞上限流规则，返回 `429` 直接把健康源站误判成宕机。在源站配置里给 `/health` 单独关掉限流，并限制只接受 Cloudflare 回源网段或校验自定义请求头。

**把探活结果缓存住了**。如果给全站配了激进的 Cache Everything 规则，顺手把 `/health` 也缓存进边缘节点，那源站真挂了探针照样读到缓存里的 200 OK。源站响应 `/health` 时务必带上 `Cache-Control: no-store`。

## 上线前的验证与一键回退

切流量前先用两条 `curl` 验完源站探活头和边缘转发：

```bash
# 1. 直连源站确认 /health 返回 200 且严禁缓存
curl -i https://origin-a.example.com/health

# 2. 经 Cloudflare 边缘访问，观察返回头与响应耗时
curl -s -o /dev/null -w "http:%{http_code} ttfb:%{time_starttransfer}s\n" https://app.example.com/health
```

如果走的是路线 B（Workers 路由），真遇到线上异常，回退只需要十秒——去 Cloudflare 控制台的 **Workers Routes** 里移除对应子域名的路由绑定，流量立刻回到原有 DNS 橙云回源，原站数据和 DNS 记录从头到尾都没动过。

这套分工跑下来边界很清晰：

- 只有单台机器想盯宕机告警，用 Pro 套餐的 Standalone Health Checks，或者直接上自建轻量探针（如 Uptime Kuma）。
- 核心站点要官方托管的多区域主备切换，上 $5/月起的 Load Balancing + Monitor。
- 个人工具和轻业务想要零月费自动容灾，用上面那段幂等保护的 Workers 故障转移脚本，配合 Cron 告警就足够稳。

---

**参考来源：**

- [Cloudflare Load Balancing](https://developers.cloudflare.com/load-balancing/) —— 负载均衡池、Health Monitor 探活与故障转移官方文档
- [Cloudflare Health Checks](https://developers.cloudflare.com/health-checks/) —— Standalone Health Checks 能力边界与各套餐配额说明
- [Cloudflare Workers](https://developers.cloudflare.com/workers/) —— 边缘路由转发、Cron Triggers 与 Wrangler 部署文档
- [Cloudflare API](https://developers.cloudflare.com/api/) —— Load Balancers Monitor 创建接口规范
