---
title: "零依赖写一个 Chrome 汇率扩展：FxPeek 工程踩坑与克制设计"
date: 2026-12-02
description: "用纯原生 JS 与 CSS 写一个零依赖 Manifest V3 汇率扩展 FxPeek，记录最小权限取舍、裸 ¥ 消歧、无障碍双轨去重、水合自愈与无抖动拖拽缩放等真实工程细节。"
categories: ["工具"]
tags: ["Chrome 扩展", "Manifest V3", "JavaScript", "开源", "FxPeek"]
tldr:
  summary: "用纯原生 JS 和 CSS 写了 444 KB 零依赖的 Manifest V3 汇率扩展 FxPeek，只拿最小权限，重点记录网页自动识别与弹窗交互的工程踩坑。"
  points:
    - "**克制架构**：零框架、零构建链路，仅申请 `storage` 与 `alarms` 权限，拒绝 `tabs` 和 `cookies` 越权。"
    - "**网页识别**：四层语境消歧裸 ¥、兄弟节点比对去重读屏双轨、盖章自愈对抗框架水合擦除，并用 `screenX` 消除拖拽抖动。"
    - "**离线与边界**：7 种非 ECB 币种走势走本地每日快照实现 0 多余请求，暂不穿透 Canvas 与图片内数字。"
---

![FxPeek 零依赖 Chrome 汇率扩展主题主图](cover.webp "FxPeek：网页价格自动识别、2+1 三连换算、纯 SVG 走势与最小权限设计")

挑海外 VPS、看 Google AI Pro 这类美元订阅，或者算日区和土区会员价时，你总得切出去算汇率。开计算器、搜实时汇率、敲数字，一页十几个套餐来回切几趟，思路早就碎了。

老问题。我顺手翻过几款现成插件——要么塞进一整套前端框架动辄几兆，要么装上就伸手要 `tabs`、`cookies` 和浏览历史权限。一个只干换算的小工具，不该背这么重的壳。

于是用纯原生 JS 和 CSS 写了 [FxPeek](https://github.com/zhuzhuyule/FxPeek)，基于 [Manifest V3](https://developer.chrome.com/docs/extensions/develop/migrate/what-is-mv3)，按 [MIT License](https://opensource.org/license/mit) 开源。比如下面这种 Google One 方案页，`$19.99/mo` 旁会自动挂出目标币种微标，点一下即可展开折算浮卡并同步到扩展弹窗：

![FxPeek 在 Google One 定价页自动折算 Google AI 方案价格](google-ai-pro-demo.webp "Google One 实景：$4.99 / $19.99 / $99.99 自动挂出人民币微标，点击微标即可展开即时折算浮卡")

这篇文章不念说明书，只拆从 v1.3.0 磨到 v1.6.1 的真实取舍和踩坑记录。

环境：Chrome Manifest V3 / 原生 JS + CSS / FxPeek v1.6.1 / 444 KB 全量运行时（0 第三方依赖、0 构建链路）

## 最小权限与零依赖的取舍

动笔前先划死红线：零打包、零外部 CDN、零 `innerHTML` 与 `eval`。整套扩展拆成 9 个原生文件，解压出来一共 444 KB。

几个关键模块的选型如下：

| 模块 | 选型 | 取舍原因 |
| :--- | :--- | :--- |
| 权限声明 | `storage` + `alarms` | 放弃 `tabs` 和 `cookies`，收窄边界 |
| 汇率数据源 | [ExchangeRate-API](https://www.exchangerate-api.com/docs/free) + [Frankfurter API](https://frankfurter.dev/) | 35 币种全覆盖 + 备源容错 |
| 走势图表 | 原生 [SVG](https://developer.mozilla.org/en-US/docs/Web/SVG) 手绘 | 省掉图表库，直连 CSS 变量 |
| 独立小窗 | [BroadcastChannel](https://developer.mozilla.org/en-US/docs/Web/API/BroadcastChannel) + `chrome.windows.create` | 零新增权限实现单例唤醒 |

### 把 `content_scripts` 的底牌摊开说

先看 `manifest.json` 里的权限声明：

```json
{
  "manifest_version": 3,
  "permissions": ["storage", "alarms"],
  "host_permissions": [
    "https://open.er-api.com/*",
    "https://api.frankfurter.dev/*"
  ],
  "content_scripts": [
    {
      "matches": ["<all_urls>"],
      "js": ["shared/currencies.js", "shared/storage.js", "shared/parser.js", "content.js"],
      "css": ["content.css"],
      "run_at": "document_idle"
    }
  ]
}
```

这里不藏着掖着。哪怕 `permissions` 只有 `storage` 和 `alarms`，只要 [Content Scripts](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts) 写了 `<all_urls>`，Chrome 加载时照样会提示你“读取和更改您在访问的网站上的所有数据”。

全部解析都在你本地 DOM 里跑完，不向任何私人服务器发网页正文。如果你只想用弹窗手算，点一下顶栏的“自动”开关，页面扫描和 DOM 监听就会立刻全停。

### 双源自然日缓存与 7 种非 ECB 币种零外网请求

主源走 `open.er-api.com`，单次 GET 覆盖全部 35 种币种，超时 8000 ms。主源挂了就切到 `api.frankfurter.dev`，并用 `mergeRatesWithFallback` 保留旧缓存里的非 ECB 币种，同时标出 `staleCodes`。

双源同时失联时，直接兜底复用本地旧缓存，绝不把数据清空。

后台 Service Worker 每 60 分钟由 `chrome.alarms` 巡检一次，真正放行请求靠 `isCacheValidForToday` 按本地自然日判重。外加 `inFlightPromise` 单飞防并发——同一天你开几十次弹窗，网络请求都是 0。

还有一个容易踩坑的边界。Frankfurter 来自欧洲央行，不含 `TWD`、`VND`、`EGP`、`CLP`、`RUB`、`AED`、`SAR` 这 7 种币种。

查历史走势时，`background.js` 先过 `FRANKFURTER_UNSUPPORTED` 拦截——命中后直读本地快照 `fx-pin-snapshots`，严格 0 次外网请求。

## 网页价格识别的四块硬骨头

弹窗换算不难。真正耗掉大把时间折腾的，是网页上的自动识别。

整条识别与自愈链路压成一张流程图：

![FxPeek 网页价格识别与水合自愈链路](price-pipeline.webp "FxPeek 网页价格识别、配额节流与水合擦除自愈全链路")

整条链路里，真正咬过人的有四个现场问题。

### 坎 1：一个 ¥ 符号，怎么分清日元还是人民币

只给你一个裸 ¥，连人都得扫一眼上下文才分得清日元还是人民币。线上有两种典型误判现场。

一种是英文界面的日本区定价页（比如英文版日区 Google One），页面声明英文、通篇零假名，标价却写着 ¥725 和 ¥1300。另一种是国内没写语言标签的老站，商品标价 ¥1999——粗暴按“大整数猜日元”直接翻车。

我把消歧拆成四层递进，从局部到整页逐级兜底：

| 优先级 | 判定依据 | 解决的误判场景 |
| :---: | :--- | :--- |
| 1 | **节点强信号**：出现 JP¥、円、税込、発売元 判日元，出现 CN¥、包邮、券后 判人民币 | 避免「発売元」「販売元」被单字「元」误认成人民币 |
| 2 | **元数据与域名**：依次读取货币元标签、JSON-LD、日系/中文域名与假名数量（≥ 6 个判日元） | 覆盖规范电商与常规日文页面 |
| 3 | **中文页红线护盾**：抽样命中汉字与中文电商信号词，直接锁定人民币 | 死守国内老站 ¥1999 不误判成日元 |
| 4 | **非中文页整数分布**：确认非中文页后，整页出现 ≥ 1000 的整数裸 ¥ 且无小数，推断日元 | 兜底英文界面的日区定价页 |

四层自上而下短路命中，先认局部强信号，再拿整页画像托底，绝大多数误判到这就停住了。

### 坎 2：屏幕看着一个价，页面里藏着两个

现代网站为了照顾屏幕阅读器，常把同一个价格拆成双轨节点——一份藏在视觉外念给读屏软件，一份画在屏幕上：

```html
<span>
  <span class="sr-text">Instead of ¥725</span>
  <span aria-hidden="true">¥725</span>
</span>
```

你在屏幕上只看到一个 ¥725，DOM 里却躺着两个。直接扫会并排挂出两枚重复微标。

第一步先拦掉常见视觉隐藏写法（比如 1×1 裁剪或移出屏幕外）。但不少大站用混淆类名隐藏，单靠 CSS 规则抓不干净。

继续挖。既然读屏节点和展示节点往往是同父级兄弟，干脆直接比对相邻元素——只要隔壁躺着视觉可见且带 `aria-hidden="true"` 的兄弟节点，且两边数值一致（或属于 per month 对 /mo 这类单位展开），直接判定为读屏专轨并跳过。

### 坎 3：微标刚挂出来，半秒后凭空消失

在 React、Vue 或 Google 系动态页面上，你会遇到一种怪现象：折算微标刚挂出来，半秒后凭空消失。

根因在框架水合与重渲染。宿主比对虚拟树和真实 DOM 时，发现多出一个陌生子节点，顺手就给擦掉了。

> 这里有个两难陷阱。如果 [MutationObserver](https://developer.mozilla.org/en-US/docs/Web/API/MutationObserver) 吞掉所有扩展节点变动，外部擦除就完全看不见。反过来，被删一次就无脑重挂，遇到高频重绘页面会把浏览器拖进死循环。

破解靠一枚“盖章”分清是谁删的：

```javascript
function removeExtensionNode(el) {
  if (!el) return;
  if (el.nodeType === 1 && el.dataset) {
    el.dataset.fxSelfRemoved = '1';
  }
  el.remove();
}
```

扩展自己清理微标前先盖章，监听器抓到带章的删除直接放行。只有抓到没盖章的微标被删，才判定是宿主擦除，立刻触发防抖重挂——同时用 `WeakMap` 给每个容器限流，4000 ms 内最多自愈 4 次，超限直接收手。

### 坎 4：样式被原价带偏，点击还会误跳链接

微标直接插进宿主容器后，视觉和交互会同时暴露问题：

| 维度 | 线上翻车现场 | 隔离解法 |
| :--- | :--- | :--- |
| **样式污染** | 原价是 48 px 粗体大标题或带删除线的划掉价，微标跟着撑大一倍、被拦腰划杠 | 在样式表里用 `clamp(11px, 0.78em, 13.5px)` 锁死字号，强制清除删除线，并跟随系统深浅色切换 |
| **事件穿透** | 微标嵌在商品链接或按钮里，点微标看汇率却触发跳转，或被划词监听误杀闪退 | 在按下到抬起的整条指针链路上阻断冒泡，并将微标浮卡与划词浮卡拆成独立状态 |

这两层隔离补齐后，无论原价排版多花哨，微标尺寸始终稳住，点开浮卡也不会再误触页面跳转。

## 交互打磨里的克制设计

网页端稳住后，回头打磨弹窗。原则只有一条——高频信息一眼扫完，绝不靠堆满屏开关伺候用户。

![FxPeek 快捷换算主界面：2+1 三连参照、接缝互换与 Pin 涨跌监控](popup-main.webp "快捷换算：2+1 三连智能避重、常用价折叠微条与 Pin 涨跌监控")

### 2+1 三连参照与智能避重

看日区或土区标价时，你常想同时看“合多少人民币”和“合多少美元”。主结果卡下方因此联了一行第三参考币种，默认 `USD`。

碰上碰撞怎么办？当你把源或目标切到 `USD` 时，并排显示两个 `USD` 纯属浪费空间。

```javascript
function resolveEffectiveThirdCurrency(source, target, preferred) {
  const pref = resolveThirdRefCurrency(preferred);
  if (pref !== source && pref !== target) {
    return { effective: pref, preferred: pref, isFallback: false };
  }
  for (let i = 0; i < THIRD_FALLBACK_ORDER.length; i++) {
    const code = THIRD_FALLBACK_ORDER[i];
    if (code !== source && code !== target) {
      return { effective: code, preferred: pref, isFallback: true };
    }
  }
  return { effective: 'GBP', preferred: pref, isFallback: true };
}
```

按 `USD → EUR → CNY → GBP` 队列临时派生一个不冲突的展示币，并标出“自动避重”。**绝不改写你存在本地的偏好**——等你切回 `JPY → CNY`，第三栏自动还原成 `USD`。

纵向空间也抠了一遍。常用金额默认折成一行微胶囊，省出 42 px 给最近转化列表，源/目标接缝居中悬了一枚原生 SVG 互换按钮。

v1.6.1 顺手收紧了顶栏，把 `FxPeek v1.6.1` 与 `快捷换算` / `汇率一览` 靠左编组，388 px 窄宽和宽屏下都不挤。

### 480×596 拖拽缩放：为什么用 `screenX` 而不是 `clientX`

加拖拽缩放听着像十分钟的活，第一版写完直接翻车——往左拉边缘时，整个弹窗剧烈抖动。

问题出在坐标系。Chrome Popup 锚定在浏览器右上角图标下方。你拽左边缘（`w` / `sw`）拉宽时，弹窗向左扩张，**视口原点 `clientX = 0` 也在同步左移**。每帧算出的 `clientX` 差值都在和窗口位移打架，直接震荡。

切到 [Pointer Events](https://developer.mozilla.org/en-US/docs/Web/API/Pointer_events)（`setPointerCapture`）配合屏幕物理坐标 `e.screenX` / `e.screenY`，抖动瞬间消失：

```javascript
const dx = e.screenX - resizeState.startScreenX;
const dy = e.screenY - resizeState.startScreenY;
const next = computeNextPopupSize(resizeState.dir, resizeState.startW, resizeState.startH, dx, dy);
const clean = applyPopupSize(next.width, next.height);
```

尺寸钳位在 `[388, 760] × [440, 596]` 并落盘持久化，双击左下或右下角握柄直接复位默认 `480 × 596`。

### `BroadcastChannel` 零权限独立小窗单例唤醒

Chrome 对扩展 Popup 设了约 600 px 的高度硬上限。比价十几个方案时，你总想把窗口拖到屏幕角落常驻。

用 `chrome.windows.create` 打开 `popup.html?mode=window` 能直接破掉高度限制，还**不需要 `tabs` 权限**。但没有 `tabs` 权限枚举窗口，怎么防重复弹出？

答案是同源 `BroadcastChannel`。弹出前先发一帧 80 ms 探测：

```javascript
const wokenExisting = await pingExistingPopoutWindow(80);
if (wokenExisting) {
  window.close();
  return;
}
await createChromePopoutWindow(targetUrl);
```

已开的独立小窗收到 `FX_PING_WINDOW`，立刻调 `chrome.windows.update` 把自己提到前台，并回一帧 `FX_PONG_WINDOW`。

80 ms 内没回音，才新建 `520 × 760` 窗口。零权限，严单例。

### `6 Pin + 6 LRU` 与零图表库的纯 SVG 走势

![FxPeek 35 币种汇率一览与目标基准切换](popup-rates.webp "汇率一览：35 币种 6 列对齐对照与实时目标基准切换")

算完一个海外订阅价，你常想盯几天汇率变化。如果历史记录只是一条普通队列，临时查几次价格就把关键条目挤没了。

在 `shared/storage.js` 里，最近转化拆成两份独立配额：`MAX_PINNED = 6` 条固定监控 + `MAX_UNPINNED = 6` 条普通 LRU。临时记录随便滚，永远挤不掉你 Pin 住的条目。

写满存储时的降级顺序也提前写死。`safeStorageSetWithQuotaGuard` 按三级回收：清 `fx-history-cache` → 裁无活跃 Pin 的旧快照 → 裁未固定 LRU。已 Pin 条目和 `fx-cache` 绝不动。

鼠标悬停在已 Pin 条目上，会弹出一张原生纯 SVG 折线图。整张图分 6 层绘制：渐变 defs → Pin 基准虚线 → 柔光面积 → 走势主折线 → 固定日空心圆 → 实时点双层光晕。

时间窗口不用你手动切：`sliceAndAlignHistoryPoints` 按固定天数自动选档——未满 14 天看“近 14 天”，14 到 30 天看“自固定日”，超过 30 天切“近 30 天”并用虚线保留固定基准价。零图表库，点开即出。

## 获取方式与已知边界

源码和安装包均已公开，Chrome、Edge 和 Brave 通用，30 秒完成加载：

| 入口 | 地址 | 用途 |
| :--- | :--- | :--- |
| **一键下载最新压缩包** | [下载 FxPeek 最新版 (.zip)](/dl/fxpeek) | 自动跳转最新 Release 安装包，点击即下 |
| **GitHub 开源仓库** | [zhuzhuyule/FxPeek](https://github.com/zhuzhuyule/FxPeek) | 查看全部源码、提 Issue 或参与改进 |
| **Releases 版本页** | [GitHub Releases](https://github.com/zhuzhuyule/FxPeek/releases/latest) | 查看更新日志与历史版本 |

**压缩包加载（推荐）**。点上方直链下载压缩包并解压，打开 `chrome://extensions/`，开启右上角“开发者模式”，点“加载已解压的扩展程序”选中解压目录即可。

**Git 源码加载**。方便后续拉新版本：

```bash
git clone https://github.com/zhuzhuyule/FxPeek.git
```

同样在扩展管理页加载克隆目录，后续更新只需 `git pull` 再点重新加载。

把当前状态和已知边界交代清楚：

- 暂未上架 Chrome Web Store，目前先通过 GitHub Releases 迭代，后续视需求决定是否上架。
- 网页识别只扫标准 DOM 文本，不穿透 Canvas、图片里的价格数字以及封闭式 Shadow DOM。
- 7 种非 ECB 币种（`TWD`、`VND`、`EGP`、`CLP`、`RUB`、`AED`、`SAR`）的历史走势全靠本地每日快照，刚 Pin 当天只有单点基准，跨日累计 ≥ 2 个点才会画折线。
- 独立小窗单例唤醒依赖同源 `BroadcastChannel`，无痕模式下若未勾选“在无痕模式下启用”，不会和普通窗口互通。

---

**参考来源：**

- [Chrome Extensions Manifest V3](https://developer.chrome.com/docs/extensions/develop/migrate/what-is-mv3) —— 权限声明、`content_scripts`、`chrome.alarms` 与 `chrome.windows` 规范
- [ExchangeRate-API Open Access](https://www.exchangerate-api.com/docs/free) —— 主汇率数据源开放接口说明
- [Frankfurter API](https://frankfurter.dev/) —— 备用汇率源与欧洲央行（ECB）历史区间接口
- [MDN Web Docs](https://developer.mozilla.org/en-US/docs/Web/API) —— `MutationObserver`、`IntersectionObserver`、Pointer Events、`BroadcastChannel` 与 SVG 接口参考
- [FxPeek 开源仓库](https://github.com/zhuzhuyule/FxPeek) —— 本文全部源码细节与实测版本基线（v1.6.1）
