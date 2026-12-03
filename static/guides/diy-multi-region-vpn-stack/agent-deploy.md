# DIY Multi-Region VPN & Residential Proxy Stack — AI Agent Deployment Spec

> **Audience**: AI Coding / DevOps Agents (Claude Code, Cursor, Codex, Antigravity, OpenCode, etc.)
> **Goal**: Given a user's prepared VPS credentials, domain, and free residential proxy accounts, automatically deploy a low-cost multi-region proxy + residential exit stack with unified Mihomo/Clash subscriptions.
> **Security Rule**: Never commit credentials, private IPs, tokens, or UUIDs to public repositories. Store secrets only in local `0600` files or environment variables.

---

## 0. Required User Inputs (Ask User First If Missing)

Before running any remote command, verify the user has provided the following resources. If any required item is missing, direct them to register first:

| Resource | Required? | Official Link | Notes |
| :--- | :---: | :--- | :--- |
| **Entry VPS (1+)** | Required | Any nearby low-latency VPS (1C1G+, Ubuntu 24.04 or Debian 12) | Main hub (`s-ui` + relay + optional VPNGate) |
| **Far-End / Free VPS (0–2+)** | Optional | [Oracle Cloud Always Free](https://www.oracle.com/cloud/free/) or low-cost regional VPS | Dedicated fixed IP for US/EU or small regions |
| **Domain + Cloudflare DNS** | Required | [Cloudflare Dashboard](https://dash.cloudflare.com/) | Free tier for TLS certs & CDN fallback |
| **URnetwork Residential Pool** | Recommended | [URnetwork Bonus Signup (ur.io)](https://ur.io/c?bonus=0WBK1E) | Free residential SOCKS5 exits across 15+ countries (bonus traffic via invite link) |
| **VPNGate Public Pool** | Optional (Free) | [VPNGate (vpngate.net)](https://www.vpngate.net/) | No registration needed; consumer ISP nodes |
| **GitHub Account** | Recommended | [GitHub Gist](https://gist.github.com/) | Host private `vps.yaml` subscription source |

### Expected Input Payload from User
- `DOMAIN`: Root domain managed on Cloudflare (e.g., `example.com`)
- `CF_API_TOKEN`: Cloudflare API Token with `Zone:DNS:Edit`
- `ENTRY_VPS`: `{ ip, ssh_port, user, auth }`
- `FAR_VPS_LIST`: Optional list of `{ region, ip, ssh_port, user, auth }`
- `URNETWORK_EXITS`: Optional list of `{ country, host, port, user, pass }` (SOCKS5)
- `ENABLE_VPNGATE`: `true | false`

---

## 1. Host Hardening & Network Tuning (Run on Every VPS)

1. **Enable BBR + `fq` qdisc**:
   ```bash
   modprobe tcp_bbr
   echo "tcp_bbr" > /etc/modules-load.d/tcp_bbr.conf
   cat <<'EOF' > /etc/sysctl.d/99-bbr.conf
   net.core.default_qdisc = fq
   net.ipv4.tcp_congestion_control = bbr
   EOF
   sysctl --system
   tc qdisc replace dev $(ip route show default | awk '/default/ {print $5; exit}') root fq
   ```
2. **Firewall (`ufw`)**:
   - Allow SSH, Hysteria2 (`443/udp`), VLESS WS/TLS (`2053/tcp` or `443/tcp`).
   - **Never expose the `s-ui` admin panel port directly to the public internet.** Manage it via SSH local port forwarding (`ssh -L <LOCAL_PORT>:127.0.0.1:<PANEL_PORT> root@<ENTRY_IP>`).
3. **SSH Hardening**: Prefer Ed25519 key authentication and install `fail2ban` for `sshd`.

---

## 2. Core Proxy Layer (`s-ui` + `sing-box`)

- Upstream repository: [alireza0/s-ui](https://github.com/alireza0/s-ui)
- Deploy `s-ui` on the Entry VPS and any self-hosted Far-End VPS.
- **Three-Layer Protocol Standard**:
  1. **Primary — Hysteria2 on `443/udp`**:
     - Locking to `443/udp` avoids residential ISP QoS throttling on high UDP ports.
     - Enable `salamander` obfuscation and valid TLS cert (via `acme.sh` Cloudflare DNS-01).
  2. **Secondary — VLESS Direct (TCP / WS)**:
     - Stable fallback for SSH, AI streaming APIs, and peak-hour UDP throttling.
  3. **Fallback — VLESS + WS + TLS behind Cloudflare CDN (`2053/tcp` or `443/tcp`)**:
     - Orange-cloud DNS record; clients can point `server` to a preferred Cloudflare IP/domain while keeping `Host` and `SNI` set to the real origin domain.

---

## 3. Residential Pools & Cross-Region Relay (`auth_user`)

### A. Mount URnetwork (30 GB/month Free Residential SOCKS5)
In Entry VPS `s-ui`:
1. Add a `socks` outbound for each URnetwork country endpoint (e.g., `ur-jp-out`, `ur-us-out`).
2. Create a dedicated `s-ui` client per exit (e.g., `auth_user: "ur-jp"`, unique UUID/password).
3. Add a route rule in `s-ui`:
   ```json
   { "auth_user": ["ur-jp"], "action": "route", "outbound": "ur-jp-out" }
   ```
- Place APAC exits on an APAC entry VPS and US/EU exits on a US/EU entry VPS to minimize latency.

### B. Mount VPNGate (Optional Unlimited Free Consumer ISP Pool)
1. Install `openvpn` and `iproute2` on the Entry VPS (`apt install -y openvpn iproute2`).
2. Run a local VPNGate fetcher/speedtester that binds loopback SOCKS5 ports per country (e.g., `127.0.0.1:7928`).
3. Verify connectivity with `curl -x socks5h://<user>:<pass>@127.0.0.1:7928 https://ipinfo.io/ip`.
4. Wire loopback SOCKS5 ports into `s-ui` outbounds + `auth_user` rules.

### C. Server-Side VPS Relay
1. On the Entry VPS, add a `vless` outbound pointing to the Far-End VPS.
2. Add a dedicated `s-ui` client (e.g., `far-us`) and route `auth_user: ["far-us"] -> far-us-out`.

---

## 4. Unified Mihomo / Clash Subscription Baseline

- Core engine: [MetaCubeX/mihomo](https://github.com/MetaCubeX/mihomo)

Host the generated `vps.yaml` in a private GitHub Gist (light tier) or self-hosted Cloudflare Workers + D1 aggregator (advanced tier) using these hardened defaults:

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
  proxy-server-nameserver:
    - https://doh.pub/dns-query
    - https://dns.alidns.com/dns-query
  direct-nameserver:
    - https://doh.pub/dns-query
    - https://dns.alidns.com/dns-query
  nameserver:
    - https://dns.google/dns-query
    - https://cloudflare-dns.com/dns-query
```

- Use manual `select` groups for daily browsing, AI APIs, and long-term accounts to avoid IP drift from `url-test`.
- Keep dedicated VPS exits strictly separate from rotating residential pools.
- Optional OpenWrt setup: bind separate 5 GHz SSIDs to dedicated IPv4 `/24` subnets and route via `SRC-IP-CIDR` rules.

---

## 5. Mandatory End-to-End Verification

Before reporting completion, verify and report real evidence for every exit:
1. `systemctl is-active s-ui` on every server.
2. `curl -s --max-time 8 -x <proxy> https://ipinfo.io/json` confirming expected country & exit IP.
3. TLS check (`ssl_verify_result=0`) against `https://www.google.com/generate_204`.
4. Confirm `s-ui` admin ports are unreachable from the public internet (`ufw` active).
