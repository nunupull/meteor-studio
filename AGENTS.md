# AGENTS.md — Meteor Studio 开发与长期维护规范

本文件供后续接手维护的人类开发者与 AI 编程助手阅读。开始任何修改或跨代升级前，请先阅读全项目统一规范 **[docs/ENGINEERING_CONSTITUTION.md](./docs/ENGINEERING_CONSTITUTION.md)**，再阅读本文件、`docs/decisions/`、`BACKLOG.md` 与 `RELEASE.md`。

## 1. 产品定位与禁止破坏的边界

Meteor Studio 是面向 **水月雨流星（Moondrop Meteor）与水解贰式：钛（Moonriver 2:TI）** 的 Windows 桌面参数均衡调音、A/B 盲测与 Equalizer APO 配置工具。长期维护必须守住以下边界：

1. **试听、曲线、前置增益与导出完全一致。** 内置 64 位 `AudioWorklet` 试听、频响曲线绘制、自动防削波前置增益（Preamp）、响度匹配以及 Equalizer APO / Wavelet / Poweramp 导出必须始终复用 `buildEffectiveBands` 生成的同一套有效滤波段与 RBJ 系数。支持最多 20 段用户自定义 PEQ 频段叠加全局音色与等响度宏控制（共 32 段双精度 DF2T 滤波容量）；超出 20 段自定义 PEQ 时必须在界面添加或文件导入时明确提示调整，禁止静默截断。
2. **全局模式先验证再切换。** 切换到「全系统」（Equalizer APO）模式前，必须依次确认 Equalizer APO 已安装、已在目标音频端点上完成绑定（`hookedOnDevice`）、`config.txt` 已挂载 `Include: meteor-studio.txt`（`included`），且本次 `meteor-studio.txt` 实际写入成功。任一环节未就绪或写入失败时，必须保持「仅内置曲」模式并维持内置 DSP 生效，明确提示具体原因，禁止误显“全系统生效”或提前旁路内置处理链路。
3. **听力与回环安全红线。** 耳道高频谐振扫频信号源必须保留 `−12 dBFS` 硬输出上限，禁止移除或放宽该限制；Windows 系统音频回环捕获（`startLoopback`）仅可连接 `AnalyserNode` 用于实时仪表观察，严禁连接到 `AudioContext.destination`，防止产生全音量正反馈啸叫。
4. **保护用户本地调音资产。** 用户保存的自定义预设、导入的第三方 711 频响曲线、盲测历史记录、合成目标曲线与 Elo 对决积分持久保存在 `%APPDATA%\meteor-studio\state.json`（及浏览器回退 `localStorage`）。版本升级不得清空或破坏 `version: 1` 存档结构；如需新增字段，必须提供向后兼容默认值。
5. **克制专注的工具范围与平实文风。** 不把项目膨胀为通用音乐播放器、联网曲库或云端社区；文档、代码注释与发布说明一律使用自然、平实的人类开发者中文，不使用表情符号，不使用夸张宣传语。

## 2. 核心目录与模块职责

- `src/dsp/biquad.ts`：RBJ 双精度二阶滤波器系数计算、统一有效滤波段展开（`buildEffectiveBands`）、自动防削波前置增益、A 计权感知响度匹配、Worklet 配置载荷生成（`buildWorkletConfigPayload`）、20 段自定义 PEQ 校验及 Equalizer APO / Poweramp / Wavelet 文本格式化与解析。
- `src/dsp/workletSource.js`：运行在独立音频线程的双组交叉淡入淡出 64 位 DF2T 二阶 IIR 处理器（`MAX_STAGES = 32`）、BS2B 交叉馈送、偶次谐波润色、带硬限幅的扫频发生器与电平遥测。
- `src/dsp/audioEngine.ts`：Web Audio 播放链路、无点击 A/B 切换、输出设备路由（`setSinkId`）与只读系统回环频谱分析。
- `src/dsp/routeMode.ts`：Equalizer APO 就绪状态判定、全局模式先写后切状态机（`attemptSwitchRouteMode`）与外部 EQ / 频响文件导入校验（`parseImportedFileText`）。
- `src/components/`：交互式频响与 PEQ 画布（`EqCanvas`）、调音台（`ConsoleView`）、分频段盲测与 Elo 锦标赛（`DiscoveryView`）、预设库（`PresetsView`）、实时电平仪表（`MetersView`）及设备诊断（`HardwareView`）。
- `electron/win-audio.cjs`：纯注册表快速扫描 Moonriver 2:TI 端点位深/采样率、检测 Equalizer APO 绑定与挂载状态、读写 `meteor-studio.txt` 与本地 `state.json`。
- `scripts/check-release.mjs`：发版前自动核对版本号一致性、维护文档完整性、构建产物与敏感路径脱敏。

## 3. 长期迭代原则（防过度修改）

1. **允许巡检后得出“本周不需要修改任何代码”的结论，禁止为发版堆砌功能。** 作为面向固定器材组合的垂直工具，稳定性与计算准确性优先于新增界面元素。
2. **一轮只聚焦一件事。** 优先处理影响声学计算一致性、系统 APO 状态准确性与听音安全的问题。
3. **先写失败测试，再做最小修改。** 修改 DSP 计算、导入导出或模式切换逻辑前，先在 `tests/` 中补充能复现问题的单元测试。
4. **每次提交与发版必跑命令**（推荐环境 Node.js 24 LTS）：
   ```bash
   npm ci
   npm run typecheck
   npm test
   npm run build
   npm run verify:release
   ```

## 4. 可直接复用的每周维护提示词

- **每周巡检指令**：
  > 读取当前仓库的 `AGENTS.md`、`BACKLOG.md`、上次发布后的提交、能访问到的用户反馈及测试结果。区分真实反馈、已复现问题和推测。按用户影响推荐本周最值得解决的一件事，并写出验收标准。若资料不足，列出最小验证方法，允许得出“本周没有开发任务”的结论。不要编造需求或为了发版而添加功能。

- **单任务开发指令**：
  > 本轮只处理我选定的这一项。先复现问题并补回归测试，再完成最小修改，运行 `npm run typecheck`、`npm test`、`npm run build` 与 `npm run verify:release`，核对版本与 `state.json` 升级兼容性。最后给出实际验证结果、未验证风险、候选发布说明和回退办法。保留现有用户数据和无关修改。

## 5. 面向新一代大模型的全面升级着手点

当未来由能力更强的新一代模型接手深化本工具时，请遵循 `docs/ENGINEERING_CONSTITUTION.md` 第五节的接手协议，在严守「试听与导出 1:1 参数一致、先验 APO 再切模式、扫频 `−12 dBFS` 硬限幅与回环禁连输出」四条红线的前提下，优先从以下三个方向切入：

1. **高精度声学拟合与个人耳道补偿辅助（`src/dsp/biquad.ts`、`src/components/DiscoveryView.tsx`）**：
   - 着手点：基于用户在 4 kHz–11.5 kHz 慢扫定位出的个人耳道驻波峰位与分频段盲测偏好结果，用约束最小二乘优化生成更平滑、相位畸变更低且不触发剧烈前置衰减的窄 Q 补偿参数建议，并用离线频响曲线夹具做数值误差校验。
2. **听感盲测统计严谨性与会话复盘（`src/components/DiscoveryView.tsx`）**：
   - 着手点：在保持 A 计权实时响度对齐的基础上，补充 ABX 二项分布统计置信度（p-value）提示与多预设 Elo 偏好收敛稳定度指标，帮助用户区分真实可听差异与随机猜测，同时保持 `state.json` 向后兼容。
3. **Windows 桌面一键便携分发与多采样率校验（`electron/`、`scripts/`）**：
   - 着手点：补齐 44.1 / 48 / 96 / 192 kHz 不同系统共享采样率下高频双二阶滤波器频率预畸变（Pre-warping）的一致性对比测试，并完善免安装 Windows 便携包自动化构建与校验流程。
