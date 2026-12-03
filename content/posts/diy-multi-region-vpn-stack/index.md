---
title: "低成本 DIY 多地区节点与住宅家宽体系：从三层协议栈到全端自动订阅"
date: 2026-12-03
description: "拆解如何用 1 台低价入口 VPS 串联 Oracle 免费机、URnetwork 与 VPNGate 免费住宅家宽池，落地 Hysteria2 443/udp、VLESS 直连与 CF 优选三层协议、双档自动订阅及 OpenWrt 避坑实录。"
categories: ["折腾"]
tags: ["VPS", "s-ui", "Mihomo", "Cloudflare", "自建节点"]
tldr:
  summary: "用 1 台低价近端 VPS 做单入口枢纽，把自有固定节点与免费多国住宅家宽池收口到同一入口，用极低成本兼顾低延迟主力、养号与过风控。"
  points:
    - "**三层协议栈**：主力 Hysteria2 锁死 `443/udp` 避开高位 UDP 限速，VLESS TCP 保长连接，CF 优选 WS TLS 兜底救活受限 IP。"
    - "**双档自动订阅**：轻量档用 GitHub 私有 Gist 全端直拉，极客档用 Cloudflare Workers + D1 自动派生优选节点与热更规则。"
    - "**边界与避坑**：固定独享 IP 与动态家宽严格分池，全端锁纯 IPv4 + `redir-host` + `sniffer`，核心分组禁用自动测速防登录漂移。"
---

![低成本 DIY 多地区节点与住宅家宽体系主题主图](cover.webp "一杯咖啡钱单入口枢纽：三端经闪电、蓝桥与橙云三层协议，分池联通独享堡垒与多国住宅小屋")

想要一套兼顾低延迟日常上网、干净独享 IP 长期用 AI、偶尔还能切十几个国家真实住宅家宽过风控的网络环境，花钱买现成服务往往两边不讨好。

商业机场便宜，但出口 IP 万人骑，写代码调 AI 接口动不动弹人机验证甚至直接封号。商业住宅代理倒是干净，可按流量计费动辄几美元 1 GB，拿来当日常出口纯属烧钱。

老问题。与其在两条路里二选一，不如按场景拆开自己拼——**用 1 台低价近端 VPS 做高速入口枢纽，把自有固定节点和免费多国住宅家宽池全部收口到同一入口**，再用一套统一订阅分发给手机、电脑和路由器：

![低成本 DIY 多地区节点与住宅家宽总拓扑](multi-node-topology.webp "单入口枢纽按 auth_user 串联 5 类出口：固定独享与动态家宽物理隔离")

这篇文章不晒真实服务器 IP、子域名和个人面板地址，只讲经过长期实测沉淀下来的拓扑分工、三层协议取舍、优选与自动导入两档做法，以及客户端和路由器上的真实踩坑记录。文末附了一份彻底脱敏的机器可读部署规范，直接丢给 AI 编程助手就能按你的服务器参数复刻整套环境。

环境：Ubuntu 24.04 / Debian 12 · BBR + fq · [s-ui](https://github.com/alireza0/s-ui)（sing-box 内核）· [Mihomo](https://github.com/MetaCubeX/mihomo) 客户端 / OpenWrt

## 五类节点来源的真实分工

整套体系能把月成本压到一杯咖啡钱，靠的不是买高价全能机，而是把不同来源的节点按特性分层：

| 来源 | 参考成本 | 核心优势 | 局限与边界 | 推荐用途 |
| :--- | :--- | :--- | :--- | :--- |
| **1. 近端低价入口 VPS** | 约 ¥6–15/月 | IP 独享固定、近端延迟低，1C1G 即可跑通 `s-ui` 转发枢纽 | 单机仅覆盖 1 个地区 | 日常主力出口、全套中转入口 |
| **2. 远端便宜 / Oracle 免费机** | 免费或低价 | 机房骨干网跨洋直连比家宽稳得多，美西/欧陆原生 IP 干净 | 家宽直连远端机晚高峰容易丢包 | 经入口机接力，做 AI 与跨区固定出口 |
| **3. [URnetwork](https://ur.io/c?bonus=0WBK1E) 家宽池** | 免费多国额度（经[邀请链接](https://ur.io/c?bonus=0WBK1E)注册可领额外奖励流量） | 覆盖美/日/台/英/德/土等 15+ 国家真实住宅 SOCKS5 | 免费流量有限，动态 IP 会轮换 | 新号注册、绑卡、过风控验证 |
| **4. [VPNGate](https://www.vpngate.net/) 志愿池** | 免费无限流量 | 自动拉取并测速日/韩/泰/越消费级 ISP 节点，本地暴露 SOCKS5 | 速率约 0.5–2 MB/s，约 20–30 分钟可能轮换 | 日韩泰越轻量解锁、免费多国备用池 |
| **5. [Cloudflare](https://developers.cloudflare.com/) CDN 优选** | 免费 | 走 CDN 边缘端口回源，直连 IP 受限时能直接救活 | 仅支持 TCP/WebSocket，不支持 UDP | 极端封锁或晚高峰被 QoS 时的保底线路 |

这套组合最关键的一条纪律，是把**固定独享出口**和**动态家宽池**严格划清界限。

**固定独享 VPS 管长期登录态**。日常查资料、写代码调用 AI 接口、长期维护重要账号，只走固定独享 IP，风控系统看到的是稳定一致的画像。

**动态家宽池只打短平快攻坚战**。URnetwork 和 VPNGate 里的住宅 IP 随时可能轮换，只拿来做注册、支付校验或临时切地区，绝不拿去下载大文件，也不塞进自动测速组里乱漂。

## 单入口三层协议栈：为什么单协议迟早翻车

很多入门教程只教你在服务器上起一条协议。真放到复杂宽带环境里跑几个月，你会发现没有任何单一协议能在全天候、全运营商下通吃。

![单入口三层协议栈与双档自动订阅分发](protocol-sub-layers.webp "同一入口并行部署 HY2 / VLESS 直连 / CF 优选三层协议，下游按需选择私有 Gist 或 Workers 聚合分发")

在入口机上用 `s-ui` 并行搭起三层协议，各自解决一类现场问题。

### 第 1 层：Hysteria2 锁死 `443/udp` 做日常主力

跨网跨洋链路的头号杀手是丢包。基于 QUIC 的 Hysteria2 在弱网和晚高峰下的吞吐表现远好于传统 TCP，适合当 90% 时间的日常主力。

这里有一个实测踩过的硬坑——**千万别把 Hysteria2 随便挂在 20000、30000 这类高位 UDP 端口**。不少家庭宽带对非 443 的高位 UDP 端口有定向限速甚至直接丢包，同样一台机器把监听端口统一迁到 `443/udp` 并开启混淆后，断流和速度腰斩的问题立刻消失。

### 第 2 层：VLESS 直连（TCP / WS）保长连接退路

UDP 协议再猛，碰上某些公司内网、酒店 Wi-Fi 或极端晚高峰的 UDP 全面限速照样抓瞎。再加上 SSH 终端和 AI 流式 API 对长连接稳定性的要求极高，同一台入口机必须留一条标准 TCP 通道的 VLESS 直连节点。

平时默认走 Hysteria2，遇到 SSH 偶发断连或 UDP 异常抖动，随手切到同节点的 VLESS TCP 就能无缝接管。

### 第 3 层：VLESS + WS + TLS 套 Cloudflare 优选兜底

如果某天入口机直连 IP 临时受限，或者某条运营商线路突发严重丢包，直接换机器重配一套太折腾。提前给域名挂好橙云，在服务端再留一条走 `2053/tcp` 或 `443/tcp` 的 `VLESS + WS + TLS` 入站，平时不占资源，关键时刻能救命。

客户端侧的最小可用优选写法非常干净——只需把 `server` 换成测出来的优质 Cloudflare 优选域名或 IP，**`Host` 和 `SNI` 依然保持你自己的回源域名**：

```yaml
- name: "Entry-CF-Fallback"
  type: vless
  server: cf-preferred.example.com # 替换为优选域名或实测低延迟 CF IP
  port: 2053
  uuid: "<YOUR_UUID>"
  tls: true
  servername: node.example.com     # 保持实际回源域名
  network: ws
  ws-opts:
    path: /ws-entry
    headers:
      Host: node.example.com
```

新手做到这一步已经够用。如果手头有多个回源节点、希望根据实时测速池批量生成多条优选线路，可以放到后面的订阅聚合层按策略追加或替换派生，没必要在手动配置阶段就折腾庞大的优选 IP 库。

### 用 `auth_user` 把五类出口收口到同一入口

节点来源一多，最怕的是在客户端里维护十几台不同服务器的地址和证书。`s-ui` 底层跑的是 sing-box，最顺手的用法是在入口机上给不同出口建对应的 `outbound`（比如远端 VPS 落地、URnetwork 某国家 SOCKS5、本地 VPNGate 端口），再按客户端用户名 `auth_user` 做精准路由：

```json
{
  "auth_user": ["ur-jp"],
  "action": "route",
  "outbound": "ur-jp-socks"
}
```

客户端连的永远是同一台低延迟近端入口机，只需换不同的用户凭据，入口机就会自动把流量经机房 BBR 骨干网送往远端落地机或对应国家家宽池。

还有一个降低延迟的小细节。如果你准备了两个免费的 URnetwork 账号，建议把亚太家宽（日/台/韩/菲）挂在亚太入口机上，把欧美与小众地区（美/英/德/土）挂在欧美落地机或 Oracle 免费机上，绕开无谓的跨洋绕路。

## 自动导入与订阅分发：按需选两档

节点搭好后，最烦人的环节是每台手机、电脑、路由器逐个复制粘贴配置。按折腾成本分成两档，直接对号入座。

### 轻量档：GitHub 私有 Gist（适合 80% 读者）

把所有脱敏节点按标准 Mihomo 格式整理成一份 `vps.yaml`，丢进一个 **GitHub 私有 Gist**（Secret Gist），复制带随机哈希的 Raw URL。

电脑、手机和 OpenWrt 路由器全部填同一条订阅地址，开定时更新。以后在服务端加了新国家出口或微调端口，只改这一份 Gist 文件，所有设备下一次拉取自动同步。零额外服务器，零运维成本。

### 极客档：Cloudflare Workers + D1 自建订阅聚合

当你同时维护多台自建 VPS、几组家宽池，还想定期把 Cloudflare 优选 IP 自动注入到 VLESS WS 节点里，纯手工改 Gist 会开始变得繁琐。

更进一步的演进，是用 Cloudflare Workers + D1 搭一层自己的私有聚合转换层：

- **多源合并与规则热更新**：把自建节点、外部源和个人分流规则统一编排，按策略组正交拆分（固定主力、国家分组、动态家宽隔离），不再手改长篇 YAML。
- **优选 IP 自动派生**：定时把测速达标的优选 IP 写入 D1 并设置库容上限（保留高频复现的稳定 IP），生成订阅时自动为支持 CDN 的节点派生出优选备用线路。
- **全端一键导入**：拼出带签名的订阅链接或客户端协议唤起链接，换新设备扫一下或点一下直接完成配置。

这一层完全按需演进。刚起步时先用私有 Gist 跑顺整套链路，真遇到节点膨胀和维护吃力，再上 Workers 聚合不迟。

## 客户端与路由器避坑实录

服务端全部跑绿之后，真正决定日常顺不顺手的，其实是客户端与旁路由/主路由的几条基础配置。

**锁死纯 IPv4 + `redir-host` + `sniffer`**。很多家庭网络开启了 IPv6，但代理链路或分流规则只覆盖了 IPv4，结果海外域名走了 IPv6 直连或触发证书异常。另外在路由器与本机同时开 Fake-IP（`198.18.0.1/16`）极易引发双层地址冲突。全端统一关闭 IPv6 代理、改用 `redir-host` 并开启 `sniffer` 域名嗅探是最稳的基线：

```yaml
ipv6: false
sniffer:
  enable: true
  override-destination: true
  sniff:
    HTTP: { ports: [80, 8080-8880], override-destination: true }
    TLS:  { ports: [443, 8443] }
    QUIC: { ports: [443, 8443] }
dns:
  enable: true
  ipv6: false
  enhanced-mode: redir-host
  respect-rules: true
```

**登录态与 AI 分组禁用自动测速漂移**。给主力国家组或 AI 专用组挂 `url-test` 看着省心，实测却是 OAuth 掉登录、对话中断和触发风控的头号元凶——它会在后台按延迟悄悄把你从东京切到新加坡。国家分组和 AI 出口一律用 `select` 手动选定，把自动测速只留给纯流媒体或下载类流量。

**OpenWrt 多 Wi-Fi 子网零客户端切国（进阶）**。对于电视盒子、游戏机或测试手机这类不方便装代理软件的设备，可以在跑 Mihomo 的 OpenWrt 路由器上多开几个 5 GHz SSID，每个 SSID 绑一个独立 IPv4 `/24` 子网（如 `192.168.101.0/24` 对应日本、`192.168.102.0/24` 对应美国），在规则头部按 `SRC-IP-CIDR` 直接路由到对应国家分组。设备连哪个 Wi-Fi 就落地哪个国家，不用装任何 App。

## 从零搭建全流程：从空白 VPS 到全端可用

前面拆的是架构取舍，下面按真实上手顺序，把从买好空白机器到全端连上的五步串起来，方便你自己照着做，或者直接交给 AI 代跑。

### 第 1 步：备齐前置资源

开工前先把这四样准备好，缺哪项就先去开哪项：

| 资源 | 用途 | 准备建议 |
| :--- | :--- | :--- |
| **近端入口 VPS（1 台）** | 跑 `s-ui` 枢纽与三层协议入口 | Ubuntu 24.04 / Debian 12，1C1G 起步，优先选离你物理距离近、晚高峰稳的机房 |
| **域名 + Cloudflare 账号** | 申请 TLS 证书与第 3 层橙云回源兜底 | 域名 NS 托管到 Cloudflare 免费版，提前建好一枚仅含 `Zone:DNS:Edit` 权限的 API Token |
| **[URnetwork](https://ur.io/c?bonus=0WBK1E) 账号（1–2 个）** | 免费多国住宅家宽 SOCKS5 出口 | 点击 [URnetwork 邀请入口](https://ur.io/c?bonus=0WBK1E) 注册可获免费住宅流量与邀请奖励，登录后在 `Proxies` 页面按所需国家生成 SOCKS5 节点凭据 |
| **GitHub 账号（可选远端机 / VPNGate）** | 托管私有 Gist 订阅与扩展落地区域 | 轻度使用建私有 Gist 即可，需要欧美固定独享 IP 时可再补一台远端低价 VPS 或 Oracle 免费机 |

### 第 2 步：入口 VPS 加固与网络调优

拿到新机器后，先做三件打底操作，后续所有协议都能吃满带宽且不留隐患：

1. **开启 BBR + `fq` 拥塞控制**：写入 `/etc/sysctl.d/99-bbr.conf`（`net.core.default_qdisc = fq` 与 `net.ipv4.tcp_congestion_control = bbr`），执行 `sysctl --system` 生效。
2. **收紧 SSH 与防火墙**：切到 Ed25519 密钥登录、装上 `fail2ban`，`ufw` 只放行 SSH 端口、`443/udp`（Hysteria2）与 `2053/tcp`（VLESS WS TLS）。
3. **封死管理面板公网访问**：后面装好 `s-ui` 后，面板端口绝不加入 `ufw` 放行列表，只在自己电脑上用 `ssh -L 12095:127.0.0.1:<面板端口> root@<入口IP>` 建隧道打开。

### 第 3 步：部署 `s-ui` 并落齐三层协议

在入口 VPS 上通过 [alireza0/s-ui](https://github.com/alireza0/s-ui) 官方脚本装好面板后，按顺序建好三条入站与证书：

1. **自动续期证书**：用 `acme.sh` 配合 Cloudflare DNS-01 校验给你的入口子域名签发 ECC 证书，避免占用 80 端口，也省去每 90 天手动续期。
2. **第 1 层主力入站**：新建 `Hysteria2`，端口锁死 `443/udp`，绑定刚签好的证书并开启 `salamander` 混淆。
3. **第 2 层长连接入站**：在同一台机器加一条 `VLESS` 直连入站（TCP 或 WS），专治偶发 UDP 限速与 SSH 断连。
4. **第 3 层 CF 优选入站**：在 Cloudflare 为备用子域名打开橙云代理，在 `s-ui` 里对应建一条 `VLESS + WS + TLS` 入站（监听 `2053/tcp` 或 `443/tcp`，自定义路径如 `/ws-entry`）。

### 第 4 步：挂载住宅家宽与远端落地节点

三层入站打通后，把所有下游出口统一挂进入口机的 `s-ui`：

1. **挂 URnetwork 家宽出口**：把从 [URnetwork](https://ur.io/c?bonus=0WBK1E) 拿到的各国家 SOCKS5 地址、端口和账密，分别录入 `s-ui` 的 `Outbounds`（如 `ur-jp-out`、`ur-us-out`）。
2. **挂远端固定 VPS（如有）**：远端机只跑精简版 `s-ui` 提供单条 VLESS 入站，入口机建对应的 `vless` 出站指向远端机。
3. **按 `auth_user` 做一对一路由**：在 `s-ui` 里为每个出口建独立用户（如 `ur-jp`、`ur-us`、`far-us`），补一条 `auth_user -> outbound` 路由规则。自此客户端只需要记住入口机这一个地址，换用户名就能切到任意出口。

### 第 5 步：整理订阅模板并跑通全端核验

把入口机的直连主力、CF 优选兜底、远端固定出口与 URnetwork 家宽账号整理成一份标准 Mihomo YAML（带入上一节的纯 IPv4 + `redir-host` + `sniffer` 基线，把固定独享和动态家宽分入不同策略组，核心组全用 `select` 禁用 `url-test`），上传到 GitHub 私有 Gist。

全部导入客户端后，逐条出口执行 `curl -s --max-time 8 -x <本地代理> https://ipinfo.io/json`，确认返回的国家、ASN 和 IP 类型（机房独享还是住宅家宽）与预期完全吻合，这套体系就算正式验收完工。

## 直接复制给 AI：一键整理与部署提示词

如果你不想自己一行行敲命令，可以直接把下面这段提示词复制发给常用的 AI 编程或运维助手（Claude Code、Cursor、Codex、OpenCode、Antigravity 等）。它会先帮你把现有机器和账号整理成清晰的架构表，再分步完成 VPS 部署、节点配置、订阅生成与端到端核验。

```markdown
请你担任我的私有网络架构与 Linux 运维工程师，帮我按规范从零整理并部署一套「低成本多地区节点与住宅家宽体系」。

### 1. 参考架构与部署规范
- 架构文章：https://blog.ause.cc/posts/diy-multi-region-vpn-stack/
- 机器可读部署规范：https://blog.ause.cc/guides/diy-multi-region-vpn-stack/agent-deploy.md
- 若你无法联网读取，直接按以下硬标准执行：
  1) 单入口枢纽（近端 VPS 跑 s-ui / sing-box）统一承接客户端流量，通过 `auth_user` 路由分发到各下游出口。
  2) 三层协议栈：Hysteria2 锁死 `443/udp` + salamander 混淆做主力、VLESS TCP 做长连接备线、VLESS + WS + TLS（2053/tcp 或 443/tcp，配合 CF 橙云）做优选兜底。
  3) 严格隔离「固定独享 VPS 出口」与「URnetwork / VPNGate 动态住宅家宽池」，核心登录组与 AI 组一律使用 `select` 禁用自动测速漂移。
  4) 客户端订阅（Mihomo / Clash YAML）统一锁死 `ipv6: false`、`dns.enhanced-mode: redir-host` 与 `sniffer: true`。

### 2. 我已准备好的资源（请根据实际情况填写，没准备的先留空）
- 近端入口 VPS（IP / SSH 端口 / 用户名 / 认证方式）：<填写>
- 远端或免费 VPS（可选，地区 / IP / SSH 信息）：<填写或留空>
- Cloudflare 托管域名与仅含 DNS 编辑权限的 API Token：<填写>
- URnetwork 住宅 SOCKS5 节点清单（未注册可先通过 https://ur.io/c?bonus=0WBK1E 领取免费额度并在 Proxies 页生成）：<按 国家 / host / port / user / pass 填写或留空>
- 是否挂载 VPNGate 免费备用池：<是 / 否>
- 订阅分发方式：<GitHub 私有 Gist / 自建 Workers>

### 3. 执行顺序与输出要求（请严格分阶段推进）
1. **先盘点与出方案（勿直接改机）**：检查我上面是否有缺项，若有缺项一次性列出需要我补充的信息。信息齐备后，先整理出一份清晰的「节点分工表 + 端口规划 + auth_user 路由映射表」，等我确认后再动手。
2. **主机加固与三层协议部署**：逐台开启 `BBR + fq`、配置 `ufw` 仅放行必要业务端口（严禁暴露 s-ui 面板到公网）、用 `acme.sh` Cloudflare DNS-01 签发自动续期证书，并在 s-ui 中落齐三层协议入站。
3. **挂载家宽池与远端接力**：将 URnetwork SOCKS5、远端 VPS 与可选 VPNGate 接入 s-ui `Outbounds`，建立独立客户端凭据与 `auth_user` 路由。
4. **整理全端订阅文件**：生成可直接托管到 GitHub 私有 Gist 的标准 `vps.yaml`，区分主力固定组、国家组与住宅家宽组。
5. **端到端实测验收与运维备忘**：逐一跑通 `systemctl is-active s-ui`、`ufw status`（确认面板未暴露公网）以及每条出口的 `ipinfo.io` 实测国别与 IP，最后整理给我一份脱敏架构速查表、SSH 本地隧道管理命令和无损回退步骤。

### 4. 安全红线（必须遵守）
- 所有密码、UUID、API Token 与订阅链接仅保存在本机 `0600` 权限文件或私有配置中，绝不写入任何公开仓库或聊天摘要。
- 不确定或具破坏性的防火墙与网络变更，执行前先给出命令影响并确认不会踢断当前 SSH 连接。
```

整套架构的机器可读配套文件也随本站长期托管，方便支持联网读取的 AI 助手直接拉取：

- AI 一步部署规范文档：[`agent-deploy.md`](/guides/diy-multi-region-vpn-stack/agent-deploy.md)
- AI 索引入口文件：[`llms.txt`](/guides/diy-multi-region-vpn-stack/llms.txt)

最后把安全底线和回退路径交代清楚：

- **管理面板严禁裸奔公网**。`s-ui` 等面板端口一律用 `ufw` 屏蔽公网入站，日常管理通过 `ssh -L <本地端口>:127.0.0.1:<面板端口> root@<服务器IP>` 走 SSH 本地隧道打开。
- **凭据与订阅绝不进公开仓库**。UUID、密码、Cloudflare API Token 和私有 Gist 链接只保存在本机 `0600` 权限文件或私有配置里。
- **无损回退路径**。所有代理配置都封装在 `s-ui` 服务和客户端独立配置文件内，真不想用了只需停掉 `s-ui` 服务、在 Cloudflare 删掉对应 DNS 记录，服务器系统和宿主机网络栈不会留下任何残留。

---

**参考来源：**

- [alireza0/s-ui](https://github.com/alireza0/s-ui) —— 基于 sing-box 内核的多协议与 `auth_user` 路由管理面板
- [MetaCubeX/mihomo](https://github.com/MetaCubeX/mihomo) —— 客户端与路由器核心引擎、`redir-host` 与 `sniffer` 配置文档
- [URnetwork](https://ur.io/c?bonus=0WBK1E) —— 多国住宅 SOCKS5 节点池（含免费体验额度与邀请奖励入口）
- [VPNGate](https://www.vpngate.net/) —— 日本筑波大学开源志愿中继节点列表
- [Cloudflare Workers](https://developers.cloudflare.com/workers/) —— 边缘 CDN 回源与自定义订阅聚合参考文档
