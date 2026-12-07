---
title: "用 Splash 1.7.7 + DFlash2 跑满 Qwen4-35B：从 45 到 107 tok/s 的翻倍实战与常驻方案"
date: 2026-12-07
description: "记录同一份 34GB Qwen4-35B 6-bit 混合精度权重在 M3 Max 64GB 上从 45 tok/s 翻倍至 107 tok/s 的调优过程，拆解 PLE 固态分层、6-bit 反超 4-bit 机制、80K Agent 滚动缓存与常驻内存配比。"
categories: ["折腾"]
tags: ["Qwen4", "Splash", "DFlash2", "Coding Agent", "Apple Silicon"]
tldr:
  summary: "借助 Splash 1.7.7 的 PLE 固态分层与 RadixArk DFlash2 块扩散草稿，把原本准备删盘的 34GB Qwen4-35B 6-bit 权重推上 107 tok/s，并跑通 80K 滚动长会话。"
  points:
    - "**三级跳翻盘**：同款 6-bit 权重挂上 DFlash2 与 `--ple-memory 2G` 后，代码飙至 96.4 tok/s，多轮对话提速 120% 至 83.3 tok/s。"
    - "**内存分层抗压**：18.6 GB 路由专家驻留内存，近 11 GB PLE 大表留驻 SSD 按需直读，整机仅占约 23 GB 内存，百万字 19.8 分钟夺冠。"
    - "**Agent 常驻边界**：交互窗口锁在 128K–256K（80.1K 会话历史近 100% 命中，解码达 198.9 tok/s），需读图时切 `nace` 4-bit 即可 1.08 秒直出。"
---

![千问 4 从 45 tok/s 提速至 107 tok/s 对比主题主图](cover.webp "千问 4（Qwen4）在 M3 Max 64G 上经 Splash 与 DFlash2 加速：从初始 45 tok/s 跃升至 107 tok/s")

硬盘缓存里躺着一份 34 GB 的 [`orcarouter/Qwen4-35B-A3B-abliterated-MLX`](https://huggingface.co/orcarouter/Qwen4-35B-A3B-abliterated-MLX) 混合精度权重。前两天测它时差点把它直接删掉。

一开始本机所有现成框架都加载不了它，全卡在 `hyper_connection_mixer` 等 2,188 个新参数上。

单独拉 [`mlx-lm`](https://github.com/ml-explore/mlx-lm) PR #2140 补齐映射后总算跑通，可无草稿纯解码只有 **`34–45 tok/s`**——比 4-bit 慢一截，还白占 34 GB 空间。

反转发生在换上 [Splash](https://github.com/incoai/splash) 1.7.7 并挂载 754 MB 的 [`RadixArk/Qwen4-35B-A3B-Dflash2`](https://huggingface.co/RadixArk/Qwen4-35B-A3B-Dflash2) 之后。

同一台电脑、同一份权重，短答直接冲上 **`107.4 tok/s`**，Python 代码飙到 **`96.4 tok/s`**，74.2 万词元长文只花 **`19.8 分钟`** 吞完。一份濒临清理的权重，当场翻身成了全机头号主力。

**当前测试与运行环境**

- **硬件平台**：`Apple M3 Max 64G`（统一内存带宽 `~400 GB/s`）
- **操作系统**：`macOS`
- **推理引擎**：`Splash 1.7.7`（纯 C++/Metal）
- **主力权重**：`orcarouter/Qwen4-35B-A3B-abliterated-MLX`（6-bit 混合精度，`34 GB`）
- **投机草稿**：`RadixArk/Qwen4-35B-A3B-Dflash2`（块扩散草稿，`754 MB`）

![M3 Max 64G 跑满千问 4：优化前 45 tok/s 与优化后 107 tok/s 性能翻倍概览图](speed-overview-card.webp "M3 Max 64G 运行 Splash + DFlash2 前后速率对比与核心结论总览")

## 内存分层与块扩散：它到底做对了什么

把 34 GB 模型塞进 64 GB 机器还能留出大半内存给 IDE 和浏览器，核心秘密全写在 `Splash` 启动前 5 秒的规划日志里：

```text
Weights loaded in 5.70 s.
Table model.layers.1.ple.ple_embedding.ngram_embedding.0 streams from its file:
  10986 MiB stay on the SSD; row cache of 2097152 rows in 198 MiB; 32 readers.
Routed experts load with their layers: memory holds their 18561 MiB.
Runtime precision: weights original, KV cache int8, cached states int8, activations bf16.
```

它没有像传统加载器那样把 34 GB 文件一股脑锁进统一内存，而是按访问冷热拆成了三层：

![Splash 1.7.7 统一内存分层与 DFlash2 块扩散架构图](splash-memory-dflash2-arch.webp "18.6GB 路由专家常驻内存，11GB PLE 大表留驻 NVMe SSD 按需拉取，DFlash2 并行猜词实现单轮多词输出")

**冷大表留驻固态硬盘**。Qwen4-35B 背着一张约 20B 参数的逐层 n-gram 嵌入表（PLE），光这一张表就占了 `10,986 MiB`（10.7 GiB），且只查表不参与矩阵乘。

`Splash` 直接把它留在本地 NVMe SSD 原文件里，开 32 个并发读取器按需拉取，内存里只留热词行缓存。

**热专家全量锁死内存**。真正决定每一步计算吞吐的路由专家共 `18,561 MiB`（18.1 GiB），完整常驻统一内存，零磁盘抖动。

**状态压缩与分页溢出**。KV 缓存与循环层状态默认压成 `int8`，超长上下文按 `352 KiB` 页异步交换到临时 SSD 池，彻底避开了 macOS 内存吃紧时的系统级换页雪崩。

我们做同场对比时正好撞见这个差异：后台还挂着另一个占 13.5 GB 内存的服务未关，旧版 `kapitsa 0.2.43` 加载 4-bit 权重当场触发换页，代码速度暴跌到 **`17.2 tok/s`**。

同一现场换 `Splash 1.7.7` 跑更重的 6-bit 权重，照样稳稳输出 **`93.5 tok/s`**。

## 反直觉实测：为什么 6-bit 反而跑赢了 4-bit

按常理推断，既然 6-bit 都能跑 90+ tok/s，那把本机另一份 4-bit 权重（`nace-ai/Qwen4-35B-A3B-MLX-4bit`）喂给 `Splash 1.7.7 + DFlash2`，带宽负担更轻，速度应该再上一个台阶。

结果刚好相反。把两套权重在同一端口、同一脚本下同台跑完 S1–S7，6-bit 在绝大多数纯文本与代码场景反超了 4-bit：

| 测试场景 | `orcarouter 6-bit`（Splash 默认） | `orcarouter 6-bit`（`--ple-memory 2G`） | `nace 4-bit`（Splash 同配置） | 胜出原因与差异 |
| :--- | :--- | :--- | :--- | :--- |
| **S1 短答**（开思考） | 107.19 tok/s | **107.37 tok/s** | 98.59 tok/s | 6-bit 草稿接受率更高 |
| **S2 散文**（开思考） | **83.81 tok/s** | 83.02 tok/s | 54.21 tok/s | 长文自由生成差距拉大至 +55% |
| **S3 预填充**（7.9k 含生成） | **946.93 tok/s** | 890.45 tok/s | 584.13 tok/s | `orcarouter` 剥离了视觉塔包袱 |
| **S4 代码**（开思考） | 93.53 tok/s | **96.37 tok/s** | 69.10 tok/s | 代码强结构下块扩散连中（+39%） |
| **S5 工具调用** | 0.685 s | **0.610 s** | 0.862 s | 精准输出 `get_weather` 参数 |
| **S6 短答**（关思考） | 63.37 tok/s | **72.35 tok/s** | 37.50 tok/s | `enable_thinking: false` 完整生效 |
| **S7 多轮追问**（关思考） | 62.63 tok/s | **83.27 tok/s** | 68.18 tok/s | 2 GB 行缓存消除多轮 SSD 随机读 |

继续挖。翻对比两份启动日志，反常背后的两笔物理账非常清楚。

**常驻带宽只差 7%**。所谓“6-bit 权重”并非全模型一刀切 6-bit——`orcarouter` 的路由专家 `gate/up` 仍是 4-bit、`down` 为 5-bit，只把敏感注意力与共享专家抬到了 8-bit。

它常驻内存的专家体积是 `18,561 MiB`，而 `nace 4-bit` 是 `17,281 MiB`，每步多搬运的字节微乎其微。

**高精度换来了草稿接受率红利**。`RadixArk DFlash2` 草稿模型是对齐原版分布训练的。

4-bit 对注意力和路由层的量化误差更大，主模型与草稿的概率分布更容易分叉，候选词被批量打回重算——实测预热单道延迟为 **`16.6 ms`**，明显快于 `nace` 4-bit 的 **`19.4 ms`**。

再加上 `orcarouter` 裁掉了视觉塔（`language_model_only: true`），在纯代码与文本任务上自然更轻快。

## 参数调优与 80K Agent 滚动长会话压测

摸透内存分层机制后，顺手做了一项低成本调优：把 `--ple-memory` 从默认的 `auto`（198 MiB，缓存约 209 万行）手动提到 **`2G`**（2,047 MiB，缓存 **2,218 万行**）。

![orcarouter 35B 6-bit 三级跳提速与 80.1K Agent 长会话实测曲线](agent-80k-cache-curve.webp "左：从无草稿到 --ple-memory 2G 的三级跳 · 右：连续 12 轮追加代码至 80.1K 时的缓存命中与解码曲线")

在 64 GB 机器上多拿 1.8 GB 内存喂给词表行缓存，收益立竿见影：

- 多轮对话（S7）从 `62.63` 跳到 **`83.27 tok/s`**（提速 **`+33%`**）
- 关思考短答（S6）拉升至 **`72.35 tok/s`**（提速 **`+14%`**）
- 工具调用（S5）耗时压进 **`0.61 秒`**（提速 **`+12%`**）

### 为什么别给实时 Agent 硬开 1M 上下文

虽然 Qwen4 原生支持 1M 窗口，`Splash` 也能靠 SSD 交换池跑通百万词元，但**千万别在交互式编程代理里真把历史堆到 1M**。

卡脖子的是首字等待墙。代理每调一次工具塞进几万词元新结果，都要现算 Prefill。

哪怕按千字每秒的顶级速率算，无缓存硬吞 `50 万词元` 也要干等七八分钟，况且超过 `3 万词元` 长块后注意力开销会明显稀释投机解码收益。

本地交互代理的黄金窗口是 **128K–256K**，剩下的全交给前缀缓存（Prefix Cache）与代理侧的上下文折叠。

为了验证真实体感，我们写脚本模拟 Coding Agent 连续干活 12 轮：每轮往对话里追加约 6,700 tokens 的全新随机模块代码与日志，一路从 6.6K 滚到 **80.1K tokens**：

| 轮次 | 总输入 (tokens) | 命中缓存 (cached) | 首字等待 TTFT | 流式解码速率 | 现场表现 |
| :--- | ---: | ---: | ---: | ---: | :--- |
| 第 1 轮 | 6,640 | 0 | 4.55 s | 90.4 tok/s | 冷起首轮全量计算 |
| 第 2 轮 | 13,284 | 6,656 | 4.82 s | 149.9 tok/s | 历史前缀完整命中 |
| 第 6 轮 | 39,891 | 33,280 | 7.18 s | 149.7 tok/s | 延迟未随历史膨胀 |
| 第 9 轮 | 59,844 | 53,216 | 7.60 s | 192.8 tok/s | 代码上下文激发高接受率 |
| 第 12 轮 | **80,108** | **73,376** | **6.93 s** | **198.9 tok/s** | 历史近 100% 命中，总结零差错 |

滚到 `8 万词元` 时，之前 11 轮的 `7.3 万` 历史词元几乎 100% 命中缓存，引擎只需增量算本轮新进来的 `6.7K` 代码。

最终首字等待稳定在 **`6.93 秒`**，流式吐字更冲到了 **`198.9 tok/s`**，拿来挂日常开发代理完全跟手。

### 顺带排一个社区 1.3MB 破甲补丁的坑

测试期间还顺手核验了社区热门的 [`Anionex/qwen4-hybrid-mlx`](https://github.com/Anionex/qwen4-hybrid-mlx) 方案——下载 1.3 MB 的 `edit.safetensors` 拒答子空间补丁，利用 macOS APFS 写时复制在本地对已有权重做“精确手术”生成去审查副本。

思路很巧妙，但**注意别直接往盘里的 `nace 4-bit` 上硬套**。

我们实测干跑了 `edit_openuncensored.py`，当场抛出 `KeyError`（缺失 `linear_attn.out_proj` 逐层键）。该脚本强依赖 `Hybrid-Q4-MLX` 专属的 78 项配置字典，普通 4-bit 权重必须搭配原仓库权重才能执行。

## 一键落地：64GB 机器常驻配比与启动命令

测试收官后，这台 64 GB M3 Max 的常驻策略收敛为**“1 主 + 1 备 + 1 轻”**，严禁同时把两个 20 GB 以上的大模型挂在内存里抢带宽。

### 1. 安装引擎与拉取草稿模型

```bash
# 安装 Splash 1.7.7（纯 C++/Metal 原生推理器）
brew install incoai/tap/splash

# 拉取 754MB 的 RadixArk DFlash2 块扩散草稿模型
hf download RadixArk/Qwen4-35B-A3B-Dflash2 \
  --local-dir ~/.cache/huggingface/RadixArk--Qwen4-35B-A3B-Dflash2
```

### 2. 日常纯文本与代码代理主力（常驻约 23 GB 内存）

保留约 40 GB 空间给 macOS、IDE 和浏览器，日常写代码、跑批处理直接起这一条：

```bash
splash serve \
  --model "orcarouter/Qwen4-35B-A3B-abliterated-MLX" \
  --model-dir "$HOME/.cache/huggingface/orcarouter-35b-abliterated/Qwen4-35B-A3B-abliterated-MLX-34GB" \
  --draft-model "$HOME/.cache/huggingface/RadixArk--Qwen4-35B-A3B-Dflash2" \
  --language-only \
  --max-context 256K \
  --ple-memory 2G \
  --port 8000 \
  --no-webui
```

服务就绪后，另开终端一行命令即可把本地代理挂上去：

```bash
splash claude    # 接入 Claude Code
splash opencode  # 接入 OpenCode
splash pi        # 接入 Pi Agent
```

### 3. 需要看图识物时切视觉权重（常驻约 22 GB 内存）

`orcarouter` 裁掉了视觉塔。碰到需要读 UI 截图或图表提取的任务，停掉上条进程，切到保留视觉编码器的 `nace 4-bit` 即可。

两者共用同一个 DFlash2 草稿目录，不加 `--language-only`，实测读图仅需 **`1.08 秒`**：

```bash
splash serve \
  --model "nace-ai/Qwen4-35B-A3B-MLX-4bit" \
  --model-dir "$HOME/.cache/kapitsa/models/nace-ai--Qwen4-35B-A3B-MLX-4bit" \
  --draft-model "$HOME/.cache/huggingface/RadixArk--Qwen4-35B-A3B-Dflash2" \
  --max-context 128K \
  --ple-memory 2G \
  --port 8000
```

整套环境全部基于独立本地目录与 Homebrew 公式运行，不改任何系统底层配置。若后续上游合入更快的算子，直接 `Ctrl+C` 停服或 `brew uninstall splash` 即可无损回退。

至于 M1/M2 低带宽机型或带硬件 NAX 矩阵加速的 M5 系列，`--ple-memory` 与并发槽位比例建议按各自统一内存余量重新预热校准。

---

**参考来源：**

- [incoai/splash](https://github.com/incoai/splash)：Splash 1.7.7 本地推理服务、内存分层与 Agent 启动器文档
- [RadixArk/Qwen4-35B-A3B-Dflash2](https://huggingface.co/RadixArk/Qwen4-35B-A3B-Dflash2)：Qwen4-35B-A3B 专用块扩散投机解码草稿权重
- [orcarouter/Qwen4-35B-A3B-abliterated-MLX](https://huggingface.co/orcarouter/Qwen4-35B-A3B-abliterated-MLX)：Qwen4-35B-A3B 混合精度去审查 MLX 权重说明
- [Anionex/qwen4-hybrid-mlx](https://github.com/Anionex/qwen4-hybrid-mlx)：Qwen4 Mac 混合精度配方与 OpenUncensored 1.3MB 局部权重编辑脚本
