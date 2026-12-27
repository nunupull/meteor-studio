<div align="center">
  <img src="public/icon.svg" width="72" height="72" alt="">
  <h1>Meteor Studio</h1>
  <p>面向水月雨流星（Moondrop Meteor）与水解贰式：钛（Moonriver 2:TI）的参数均衡器调音、听感盲测与 Equalizer APO 配置桌面工具，基于 Electron 与 Web Audio AudioWorklet 构建。</p>
  <p><a href="./README.en.md">English</a> · <a href="https://nunupull.github.io/meteor-studio/">在线 Web Audio 调音与盲测体验</a> · <a href="https://github.com/nunupull/meteor-studio/releases">GitHub Releases</a> · <a href="./llms.txt">llms.txt</a></p>
</div>

<table>
  <tr>
    <th width="50%">调音台 · 711 实测频响、目标曲线与补偿后频响叠加对照</th>
    <th width="50%">寻音盲测 · 自动对齐响度的分频段 A/B 听感偏好对比</th>
  </tr>
  <tr>
    <td><a href="docs/images/peq-frequency-compare.png"><img src="docs/images/peq-frequency-compare.png" alt="Meteor Studio 调音台界面，叠加展示 711 原始实测频响、AutoEq 目标曲线与多段参量均衡补偿后的预计频响曲线"></a></td>
    <td><a href="docs/images/ab-blind-test.png"><img src="docs/images/ab-blind-test.png" alt="Meteor Studio 寻音盲测界面，开启响度匹配后按频段依次进行 A/B 匿名听感偏好盲测"></a></td>
  </tr>
</table>

上图来自应用实际运行界面。

## 为什么做这个项目

在 Windows 上给高灵敏度多单元入耳式耳机做参数均衡（PEQ）调音时，常见工具链分散在几个彼此割裂的环节里：

1. **系统级均衡器有实时声音，但缺少实测频响参照与盲听校验。** Equalizer APO 配合 Peace 界面是 Windows 上最常用的全局均衡方案，但调参时看不到耳机本身的 711 实测频响曲线和补偿后的真实走向；更常见的问题是「推高了某段增益觉得声音变清晰」，其实只是整体响度变大带来的心理错觉。
2. **在线频响数据库能看曲线算参数，但没法直接盲听和定位个人耳道峰。** 像各类网页端 Squiglink 工具可以对着目标曲线导出十段参数，然而标准人工耳在 6 kHz 以上的耦合谐振峰与每个人自己的耳道位置并不一致，照搬网上的高频参数很容易要么刺耳、要么把原本正常的空气感误切掉；而且每次改完参数都要重新导出 `.txt` 覆盖本地文件，无法在不知情的状态下做公平盲测。
3. **试听软件与全局 APO 同时开启时容易误叠两遍 EQ。** 很多人在播放器或调音工具里试听完，写进 Equalizer APO 后忘了关掉其中一侧，导致实际听到的声音被叠加了双倍滤波并引发削波失真。

Meteor Studio 存在的意义，就是针对 **水月雨流星（1 动圈 + 2 动铁 + 4 微型平板）搭配水解贰式：钛（双 CS43198）** 这套具体器材，把「对照多源实测频响曲线调参」、「自动对齐响度的 A/B 与 ABX 盲测」、「个人耳道高频谐振慢扫定位」和「Equalizer APO 全局写入」合进一个闭环桌面工具里，帮用户用耳朵在公平响度下选出真正耐听的参数，而不是靠看图想象调音。

### 与常见方案的对比

| 对比维度 | Equalizer APO + Peace 传统面板 | 在线频响曲线网站（Squiglink 等） | 通用播放器自带均衡器 | Meteor Studio |
| --- | --- | --- | --- | --- |
| 实测频响与目标曲线叠加 | 无内置耳机频响曲线参照 | 支持查看公开频响并导出参数 | 无频响参照，多为固定频段滑块 | 内置多套 Meteor 711 实测数据、三分频单元频段参考与 Harman / AutoEq 目标曲线实时叠加 |
| 排除响度干扰的听感盲测 | 手动开关易受音量大小与心理暗示影响 | 网页端通常无法接管本机高解析试听或盲测 | 无响度自动补偿与盲测机制 | 内置自动对齐响度的分频段 A/B 偏好盲测、多预设匿名对决（Elo 计分）与 ABX 盲辨测试 |
| 个人耳道高频谐振定位 | 需另找外部信号发生器软件手动配合 | 人工耳高频峰位不代表真实人耳耳道位置 | 不支持 | 内置带 −12 dBFS 硬限幅保护的 4k–11.5kHz 扫频信号源，听出驻波峰位后直接添加对应窄 Q 陷波 |
| 全局生效与防双重叠加 | 直接作用于系统全局音频 | 每次修改需手动下载并替换本地 `.txt` 文件 | 仅限该播放器内部生效 | 一键读写 Equalizer APO 配置，且在「内部试听」与「APO 全局」间切换时自动旁路另一侧 |
| 电平监控与外部播放器观察 | 无实时声场与响度仪表 | 无本地音频仪表 | 仅部分专业宿主支持 | 提供 VU 表、96 段 RTA、相位向量图、LUFS 响度与 Windows 系统回环音频实时观察 |

## 可以做什么

- **参数均衡器与实测频响对照。** 内置 Super Review（标准耳塞套、宽口径耳塞套）与 Jaytiss 的 IEC 60318-4 (711) 实测频响数据，可叠加 AutoEq In-Ear、Harman IE 2019 与平直目标曲线对照查看。内置 AudioWorklet 处理链路支持最多 20 段自定义 PEQ 频段叠加全局音色与等响度补偿（共 32 段双精度二阶 IIR / DF2T 滤波容量），与频响曲线、自动防削波前置衰减（Preamp）及 Equalizer APO 导出共用同一套有效滤波段，并支持输出峰值裕量保护（−1.5 dB）、BS2B 声场交叉馈送、偶次谐波附加与 ISO-226 小音量等响度补偿，可在频响画布上直接拖拽频点调整频率、增益与 Q 值。
- **A/B 与 ABX 听感盲测。** 包含分频段的听感偏好 A/B 盲测（依次比较次低频量感、中低频厚度、人声频段、高频延伸与交叉馈送声场），切换时自动压低较响一侧以对齐响度，测试完成后根据选择结果生成均衡器参数；同时支持多套预设匿名两两对比（Elo 计分）与 ABX 盲辨测试。
- **耳道谐振频率扫频。** 提供带 −12 dBFS 输出上限保护的正弦纯音、1/3 倍频程窄带噪声与粉红噪声信号源，支持在 4 kHz 至 11.5 kHz 区间手动调节或自动慢速扫频，用于定位个人耳道谐振峰并添加对应的窄 Q 陷波滤波。
- **预设导入导出与 Equalizer APO 联动。** 内置原厂平直参考、3 套 AutoEq 10 段实测校准，以及低频下潜增强、人声频段突出、中低频增厚、声场交叉馈送、小音量等响度等预设方案。支持导入导出 Equalizer APO（`.txt`）、Poweramp EQ（`.json`）、Wavelet 127 段 GraphicEQ 与 Squiglink 频响文件（`.txt`）。在内部试听与 Equalizer APO 全局模式之间切换时会自动旁路另一侧，避免双重叠加均衡。
- **实时电平与频谱仪表。** 提供双声道 VU 电平表（0 VU = −14 dBFS）、96 段峰值保持实时频谱（RTA）、M/S 李萨如相位向量图、实时响度（LUFS）、波峰因数与估算声压级显示；支持在 Windows 下捕获系统回环音频（仅作仪表分析，不二次回放），用于观察外部播放器的输出信号。
- **音频设备与 Equalizer APO 状态检查。** 读取 Windows 音频端点的共享模式位深与采样率、USB 音频驱动状态及 Equalizer APO 配置文件挂载情况，提供基于耳机灵敏度与解码器输出电压的声压估算计算器，以及 CS43198 五种硬件数字滤波器特性参考。

## 本地运行与构建

环境要求：Windows 10 / 11，Node.js 18 及以上版本。如需将均衡参数应用到系统全局音频，需另行安装 [Equalizer APO](https://sourceforge.net/projects/equalizerapo/)。

克隆仓库、安装依赖并构建前端静态文件：

```powershell
git clone https://github.com/nunupull/meteor-studio.git
cd meteor-studio
npm install
npm run build
```

启动桌面应用：

```powershell
npm start
```

完成 `npm install` 与 `npm run build` 后，在 Windows 上也可以直接双击项目根目录下的 `启动 METEOR Studio.vbs` 启动程序（不弹出命令行窗口），或运行 `启动 METEOR Studio.bat` 在缺少构建产物时自动执行构建并启动。

类型检查与本地开发命令：

```powershell
npm run typecheck   # 运行 TypeScript 类型检查
npm test            # 运行 DSP 滤波一致性与 APO 模式切换单元测试
npm run dev:vite    # 启动前端开发服务器（127.0.0.1:5179）
npm run dev:bridge  # 启动本地设备与 APO 调试接口（127.0.0.1:5180）
```

## 目录结构

```text
meteor-studio/
├── electron/        # Electron 主进程、预加载脚本、Windows 音频端点扫描、Equalizer APO 配置读写与 SMTC 媒体控制
├── src/
│   ├── bridge/      # 前端与 Electron IPC / 本地调试接口的调用封装
│   ├── components/  # 参数均衡画布、盲测界面、预设管理、实时仪表与设备状态检查组件
│   ├── data/        # 整理后的频响曲线、内置预设与试听曲目元数据
│   ├── dsp/         # 双二阶滤波器系数计算、Web Audio 引擎与 AudioWorklet 处理器
│   ├── styles/      # 界面样式表
│   └── types/       # TypeScript 类型定义
├── data/raw/        # AutoEq 原始 IEC 60318-4 频响测量 CSV 与参量均衡参考文本
└── public/tracks/   # 离线内置的 5 首开源/公有领域参考试听音频
```

## 数据与试听曲目来源

- **实测频响与目标曲线数据**：整理自开源项目 [jaakkopasanen/AutoEq](https://github.com/jaakkopasanen/AutoEq)，包含 Super Review 与 Jaytiss 测量的 Moondrop Meteor IEC 60318-4 (711) 频响数据（遵循上游项目与测量者各自的原始授权协议）。
- **内置参考试听曲目**（位于 `public/tracks/`，均来自 Wikimedia Commons 并遵循各自的知识共享或公有领域协议）：
  - *Soft Drink* — Nctrnm（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）
  - *Like Music (Renaissance)* — Snowflake / ccMixter（[CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)）
  - *Standard Jazz Bars* — Jason Shaw / Audionautix（[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)）
  - *Nocturne in E-flat major, Op. 9 No. 2* (Frédéric Chopin) — Musopen（[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)）
  - *The Four Seasons: Spring, Mvt. 1 Allegro* (Antonio Vivaldi) — John Harrison with Wichita State University Chamber Players（[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)）

## 作者的其他本地优先开源工具

完整作品集总索引见 [nunupull.github.io](https://nunupull.github.io/)：

- [ContextFlow](https://github.com/nunupull/contextflow)：结合全文语境的双语网页翻译与本地生词本扩展
- [SubFlow](https://github.com/nunupull/subflow)：无字幕视频实时转写、语义重断句与双语字幕扩展
- [Foreign Press PDF](https://github.com/nunupull/foreign-press-pdf)：将英文外刊网页排成带当页对齐词汇栏的双语 LaTeX 精读讲义
- [OrthoScan](https://github.com/nunupull/ortho-scan)：零依赖物理光学三维透视寻边、曲面展平、泊松消影与光谱分墨离线文档扫描工具
- [Cure](https://github.com/nunupull/cure)：本地优先的二维白板与连续长文双向同步写作应用

## 许可证

项目源码采用 [MIT 许可证](LICENSE)。内置频响数据与参考试听音频遵循各自原有的开源或知识共享协议。
