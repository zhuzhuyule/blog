---
title: "把 8 年前的 Android WebView 换成 Chrome 138：一台 MTK 盒子的现代化改造"
date: 2026-05-23
description: "客厅一台 2022 年的 MTK 平板停在 Chrome 61，Vue 3 写的 dashboard 全是白屏。替换过程踩了 Mulch 归档、Bromite EOL、Cromite 不出 ARMv7、APK 签名校验、PackageManager 优化短路等一连串坑，最后用 Magisk 模块 + post-fs-data 强制重扫的方案干净解决，全程可一行命令回退。"
categories: ["折腾"]
tags: ["Android", "WebView", "Magisk", "MediaTek", "Root"]
tldr:
  summary: "用 Magisk 模块与启动早期哨兵脚本，把停在 Chrome 61 的老旧 MTK 安卓 8.1 平板无损升级到 Chrome 138 WebView，全程不动真实系统分区。"
  points:
    - "**三重卡点**：同时受限于 32 位 ARMv7 架构、系统包名白名单与旧应用签名连续性校验，多数开源变体直接落选。"
    - "**破解机制**：用包名直配的 ARMv7 WebView 做 overlay 挂载，在 `post-fs-data.sh` 改写一次性 fingerprint 触发 PackageManager 全量重扫。"
    - "**无损回退**：真 `/system` 分区原封未动，执行一行 `magisk --remove-modules && reboot` 即可还原出厂状态。"
---

![Android 8.1 平板 WebView 升级 Chrome 138 主题主图](cover.webp "借助 Magisk 无损挂载模块，将 8 年前的老旧 Android WebView 升级为 Chrome 138 内核")

家里客厅一台 2022 年的 [MediaTek MT8167](https://www.mediatek.com/) 7 寸平板，rooted 装着 Android 8.1，挂在墙上做信息看板。想往里塞一些现代的 Web 控制台（[Clash zashboard](https://github.com/Zephyruso/zashboard)、Grafana 之类），加载完只剩一片白——`document.title` 能拿到，DOM 树停在 mount 前。

老问题。系统 WebView 还是 2017 年 9 月的 Chrome 61，Vue 3、ES2020+、容器查询全跑不动。这块白牌板子没有 GMS、没有 Play 商店，那个 `com.android.webview` 永远停在出厂版本。

这篇文章是把它换成 Chrome 138 的完整过程。本来想象 30 分钟搞定，结果踩了一连串坑，加起来一晚上。把这些坑记录下来——下一次（或者别的同型号机器）就不用再趟一遍。

## 三个叠加的限制

Android 替换 WebView 比表面上看起来复杂。三层限制叠加。

**包名白名单**。Framework 在 `framework-res.apk` 里硬编码了 WebView 提供者允许的包名：

```bash
$ unzip -p /system/framework/framework-res.apk res/xml/config_webview_packages.xml \
  | aapt dump xmltree -
E: webviewproviders
  E: webviewprovider
    A: packageName="com.android.webview"
  E: webviewprovider
    A: packageName="com.mediatek.webview"
```

这台机器只接受 `com.android.webview` 和 `com.mediatek.webview` 两个包名。

> APKMirror 那个 "Google Android System WebView" 实际包名是 `com.google.android.webview`，装上去系统不认它为提供者，相当于没装。Google 系机器 framework 里有这个白名单条目，白牌板子没有。

**签名连续性**。要替换系统应用 `com.android.webview`，PackageManager 默认要求新 APK 的签名跟原 APK 一致。原 APK 是刷机时 LineageOS 签的，密钥在厂里。

**ABI**。32-bit ARMv7（MediaTek 8167）。2025 年的 WebView 项目基本只出 arm64 了，ARMv7 build 越来越难找。

三层一起卡，找到一个匹配的 APK 比想象难一个量级。

## 候选项一个个枪毙

四个备选，三个失败。

### Mulch（DivestOS 维护的 WebView fork）

[Mulch](https://gitlab.com/divested-mobile/mulch) 本来是这类替换的经典答案。包名就是 `com.android.webview`，专为非 GMS 设备包装，还提供 Magisk 模块直装。

打开仓库的第一眼：**项目 2024-12 已归档**，GitHub 和 GitLab 两个镜像都 read-only。构建产物从 LFS 里清掉了，[DivestOS 官网](https://divestos.org/) HTTPS 证书还有问题。Mulch 实质上不再发行独立的 Magisk 模块，更新都进了 DivestOS ROM 内部。

### Cromite（Bromite 的活跃维护 fork）

[Cromite](https://github.com/uazo/cromite/releases) 是 Bromite 停更后社区接手的项目。最新 v148 发于 2026-05，看起来最现代。但拉一下 release 资源：

```
arm_ChromePublic.apk        ← Chrome 浏览器 APK
arm_ChromePublic_debug.7z
arm64_SystemWebView.apk     ← SystemWebView 只为 arm64 构建
```

ARMv7 只出独立浏览器，**没有 SystemWebView build**。往回翻 30 个 release 都一样。

### Bromite（EOL 但有完整 ARMv7 SystemWebView）

[Bromite](https://github.com/bromite/bromite/releases) 项目 2022-12 停更，但最后一版 v108.0.5359.156 同时提供 `arm_SystemWebView.apk` 51 MB。下下来一看：

```bash
$ aapt dump badging arm_SystemWebView.apk | head -1
package: name='org.bromite.webview' versionCode='1671415610'
```

包名是 `org.bromite.webview`，**不在白名单里**。要用必须 apktool 解开重打包改成 `com.android.webview`、自签 keystore、再过 PM 的签名校验。能做，流程长。

### APKMirror（最后救场的）

[APKMirror](https://www.apkmirror.com/apk/google-inc/android-system-webview/) 挂的主要是 Google 版 `com.google.android.webview`，跟白名单不匹配。但 APKMirror 也时不时挂出第三方提取、包名为 `com.android.webview` 的变体——这是我一开始忽略的，最后救场的也是它。

筛 ARMv7 + min API 26，拿到一个 138.0.7204.63：

```bash
$ aapt dump badging com.android.webview_138.0.7204.63*.apk
package: name='com.android.webview' versionCode='720406300' versionName='138.0.7204.63'
sdkVersion:'26'
targetSdkVersion:'35'

$ unzip -l ...apk | grep lib/armeabi
  77084324  lib/armeabi-v7a/libwebviewchromium.so
```

包名直接对、ARMv7 native lib 完备、minSdk 26 兼容 Android 8.0+。**白名单匹配，无需重打包**。这才是真正的目标。

## 动手前的体检

替换系统应用前先确认设备具备什么、不具备什么。这一步省了我后面一晚上猜测。

```bash
# Root 类型与版本
adb shell "su -c 'magisk -V'"
# → 25200  25.2:MAGISK:R

# /system 挂载状态
adb shell "mount | grep ' /system '"
# → /sbin/.magisk/block/system 已 overlay 到 /sbin/.magisk/mirror/system

# 现有 WebView 文件 + 各分区空间
adb shell "su -c 'df /system; ls -la /system/app/webview/'"
# → /system 1.4G 用 64% (剩 548 MB)，webview.apk = 53 MB

# Framework 允许的 WebView 包名
adb shell "su -c 'cp /system/framework/framework-res.apk /sdcard/'"
# 拉回 Mac 用 aapt dump xmltree 看 res/xml/config_webview_packages.xml
```

汇总：

| 检查项 | 结果 | 含义 |
| --- | --- | --- |
| Magisk 版本 | 25.2 | 现代版本，支持模块化 overlay |
| `/data/adb/modules/` | 空白 | 不跟其他模块冲突 |
| `/system` overlay | Magisk 已挂载 | 不需要动真分区 |
| `/system` 剩余空间 | 548 MB | 装 91 MB 新 APK 完全够 |
| WebView 白名单 | `com.android.webview`、`com.mediatek.webview` | 包名必须匹配 |
| 当前 WebView | Chrome 61.0.3163.98 | 升级目标 Chrome 138 |

体检通过。

## 双层备份

任何改 `/system` 的操作前，先把要替换的文件备份两份：设备本地一份 + Mac 本地一份。

```bash
adb shell "su -c 'cp /system/app/webview/webview.apk /sdcard/webview-original-chrome61.apk'"
adb shell "su -c 'md5sum /sdcard/webview-original-chrome61.apk'"
# → 6fa3d9a48f06e3bdac340a4bddd03fb4
```

把它拉回 Mac 时遇到第一个坑。**这块板子的 ADB daemon 禁用了 `pull`**：

```
$ adb pull /sdcard/webview-original-chrome61.apk /tmp/
adb: error: failed to copy ... remote pull not support
```

用 `exec-out cat` 走文本流的话，ADB 的 CRLF 翻译会破坏二进制（MD5 对不上、文件大 350 KB）。正确做法是 base64 包装：

```bash
adb exec-out "base64 /sdcard/webview-original-chrome61.apk" | base64 -d > /tmp/webview-original-chrome61.apk
md5 /tmp/webview-original-chrome61.apk
# → 6fa3d9a48f06e3bdac340a4bddd03fb4  ✓ 跟设备端一致
```

## Magisk 模块最小结构

Magisk 模块本质是一个 zip，解压后是 system overlay：

```
webview-138-module/
├── module.prop            ← 必需，描述模块
├── post-fs-data.sh        ← 早期启动脚本（PM 启动前）
└── system/
    └── app/
        └── webview/
            └── webview.apk    ← overlay 到 /system/app/webview/webview.apk
```

`module.prop` 长这样：

```ini
id=webview_138_replace
name=Android System WebView 138 (ARMv7)
version=v138.0.7204.63
versionCode=720406300
author=zac/dashboard
description=Replaces stock Chrome 61 system WebView with Chrome 138.0.7204.63.
```

打包 + 安装：

```bash
cd webview-138-module && zip -r ../webview-138-module.zip .
adb push webview-138-module.zip /sdcard/
adb shell "su -c 'magisk --install-module /sdcard/webview-138-module.zip'"
# - Extracting module files
# - Done
```

`magisk --install-module` 不会立刻生效，重启后 `/system/app/webview/webview.apk` 才被 overlay 成新 APK。**但这只是文件系统层面的替换**——`dumpsys webviewupdate` 此时还是会报旧版本。中间还有几道坎。

## 坎 1：签名校验

重启后 logcat：

```
I pm_critical_info: System package com.android.webview signature changed; retaining data.
I am_proc_start: [0,680,1037,WebViewLoader-armeabi-v7a,,]
I am_proc_died: [0,680,WebViewLoader-armeabi-v7a,-700,0]
```

PM 注意到签名变了——原 APK 由 LineageOS 签，新 APK 由 APKMirror 来源签。**签名校验直接拒绝升级**，"retaining data" 只是保留旧版的元数据。`WebViewLoader` 进程在 113 ms 内死掉。

`pm dump com.android.webview` 看到的代码路径已经是新文件，但版本号、组件名都还是 Chrome 61 那一版的——PM 在内存里持有旧版的所有引用，根本没采纳新文件。

## 坎 2：PM 优化短路

继续挖。`/data/system/packages.xml` 头部有这么一行：

```xml
<version sdkVersion="27" databaseVersion="3"
         fingerprint="alps/full_aiv8167sm3_bsp/aiv8167sm3_bsp:8.1.0/O11019/...:test-keys" />
```

PackageManager 用这个 `fingerprint` 跟当前设备的 `Build.FINGERPRINT` 比对。**只要相等，PM 就跳过整个 `/system/app/*` 的扫描**——这是一个性能优化。但对我们而言它是直接的拦路虎：

> 即使 `/system/app/webview/webview.apk` 的内容已经被 Magisk 换成新的 91 MB 文件，PM 也根本不去重新读它，只用内存里那份从 packages.xml 加载的旧元数据。

破解：让 fingerprint 看起来变了。把它改成 `alps/full_aiv8167sm3_bsp-force-rescan-webview-138`，PM 启动时一比对——"系统更新了"——就老老实实重扫整个 `/system/app/`，找到 webview.apk，发现是新 APK + packages.xml 里旧条目已被我们顺手删掉，按"新系统应用首次安装"的逻辑处理——没有签名连续性要求——直接接受新 APK 的签名。

## 坎 3：shutdown writeback

但有一个时序问题。如果在跑着的系统里 `sed -i` 改 packages.xml，几秒钟后 system_server 关闭时会把内存里的旧状态写回磁盘，覆盖我的修改。

> system_server 的 PackageManagerService 在 shutdown 路径里调 `writeLPr()`，把内存里的 `mPackages` 序列化回 packages.xml。任何运行中对 packages.xml 的直接编辑都是临时的。

需要的执行点是：**PM 启动之前、shutdown 之后**。这正是 Magisk 模块的 `post-fs-data.sh`——`/data` 已挂载、zygote 还没起来、system_server 还没读 packages.xml。

最终的 `post-fs-data.sh`：

```sh
#!/system/bin/sh
# 在 PM 启动前修改 packages.xml，强制其重新扫描 /system/app

PACKAGES_XML=/data/system/packages.xml
PACKAGE_CACHE=/data/system/package_cache
MARK=" force-rescan-webview-138 "

if [ -f "$PACKAGES_XML" ] && ! grep -q "$MARK" "$PACKAGES_XML"; then
  # 给 fingerprint 加无害后缀，骗 PM 触发重扫
  sed -i "s|fingerprint=\"alps/full_aiv8167sm3_bsp[^\"]*\"|fingerprint=\"alps/full_aiv8167sm3_bsp-$MARK\"|" "$PACKAGES_XML"
  # 同时清掉 PM 的二进制 package_cache，避免 cache 里残留旧条目
  rm -rf "$PACKAGE_CACHE"
fi

# 顺手清掉旧 WebView 的 OAT，让 dex2oat 用新 APK 重新编译
rm -rf /data/dalvik-cache/arm/system@app@webview@webview.apk@*
rm -rf /data/dalvik-cache/profiles/com.android.webview
```

`$MARK` 这个 sentinel 保证脚本只生效一次。PM 重扫之后会把当前的 `Build.FINGERPRINT` 写回 packages.xml，正好覆盖我的标记字符串——下次启动 grep 就匹配不到了，脚本变成 no-op。

## 验证

重新打包模块、重装、reboot：

```
$ adb shell dumpsys webviewupdate
Current WebView package (name, version): (com.android.webview, 138.0.7204.63)
Minimum WebView version code: 720406300
Multiprocess enabled: false
Valid package com.android.webview (versionName: 138.0.7204.63,
  versionCode: 720406300, targetSdkVersion: 35) is installed/enabled
```

Chrome 61 → Chrome 138，跨 47 个 Chrome 版本、5 年的 Web 标准更新。`Multiprocess enabled: false` 是好事——单进程 WebView 在 1 GB RAM 板子上更友好。

![盒子访问 whatismybrowser 显示 "Android WebView 138 on Android (Oreo)"](whatismybrowser-verify.webp "盒子升级后被各检测站正确识别为 Android WebView 138")

打开 zashboard 的 URL，整个 Vue 3 应用完整渲染：代理组卡片、节点选择、延迟健康指示点、实时流量。之前在 Chrome 61 上是一片空白，现在跑得完整流畅。这就是替换的全部目的。

![同样的 zashboard URL，在 Chrome 138 下完整渲染](zashboard-verify.webp "Vue 3 应用全部正常：代理组、节点、延迟、流量统计")

## 回退

整个改动都是 Magisk overlay，回退一行命令：

```bash
adb shell "su -c 'magisk --remove-modules'"
adb shell "su -c reboot"
```

模块在 `/data/adb/modules/webview_138_replace`，移除后 Magisk 下次启动不再 overlay 这个文件，`/system/app/webview/webview.apk` 自动回到真分区上的 53 MB 原版 Chrome 61。**真分区从头到尾没被动过**。

如果连 Magisk 都救不了（极少见），还有 `/sdcard/webview-original-chrome61.apk` 这份手动备份，进 TWRP recovery 后直接 `cp` 回去也能恢复。

## 复用清单

下次再做这件事的步骤压缩：

1. 先做体检：root 类型、Magisk 版本、`/system` overlay 状态、可用空间、framework WebView 白名单。在动手前知道你具备什么。
2. 先做备份：要替换的文件双重备份（设备本地 + Mac 本地，MD5 验证）。用 base64 绕开禁用 `adb pull` 的环境。
3. 选包名匹配的 APK。APKMirror 上 `com.android.webview` 包名的 ARMv7 build 是最干净的路径，无需重打包或重签名。
4. 用 Magisk overlay 而不是直接改 `/system`——reversible、可灰度、隔离风险。
5. 理解 PM 的优化短路。packages.xml 的 `<version fingerprint>` 是关键，没改 fingerprint 会导致整个替换看似生效实则被 PM 跳过。
6. 在 `post-fs-data.sh` 里做需要在 PM 启动前完成的修改——而不是运行时 `sed -i`，否则会被 shutdown writeback 覆盖。
7. 清 OAT/dalvik-cache。旧版的预编译 OAT 会被 fingerprint 强制 invalidate，但显式清一下更稳。
8. 回退路径要在动手前就准备好。

整套方案在 MediaTek 8167 ARMv7 Android 8.1 板子上 30 分钟实测通过。对同 ABI 的其他 root 设备应该都能复用——不同 SoC 厂商的 framework WebView 白名单可能不同，体检阶段要单独确认。

---

**参考资源：**

- [APKMirror Android System WebView (ARMv7, minAPI 26)](https://www.apkmirror.com/apk/google-inc/android-system-webview/) — 包名为 `com.android.webview` 的 ARMv7 SystemWebView APK 来源
- [Magisk Module Template](https://topjohnwu.github.io/Magisk/guides.html) — 模块结构与 `post-fs-data.sh` 时序参考
- [AOSP WebViewUpdateService source](https://cs.android.com/android/platform/superproject/+/master:frameworks/base/services/core/java/com/android/server/webkit/) — 想理解 PM 怎么挑 WebView 提供者，看这里
- [DivestOS Mulch (archived)](https://gitlab.com/divested-mobile/mulch) — 历史上做这件事的"标准答案"，参考意义大于实用
