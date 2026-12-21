# CHANGELOG.md

本项目遵循语义化版本规范：兼容问题修复递增修订号（如 `1.0.1`），向后兼容的调音与交互增强递增次版本号（如 `1.1.0`），涉及存档结构不兼容变更时递增主版本号（如 `2.0.0`）。

## [1.0.1] - 2026-12-19

### 修复
- **内置试听与 Equalizer APO 导出滤波段一致性**：将 `AudioWorklet` 双精度二阶滤波处理器的最大级联段数由 20 提升至 32，并移除 `audioEngine.ts` 中对有效滤波段的 `.slice(0, 20)` 静默截断，同时保留 APO 导出脚本中双小数位宏增益精度。启用最多 20 段自定义 PEQ 叠加次低频、频谱倾斜与 ISO-226 等响度补偿时，内置试听、频响曲线、自动前置衰减与 Equalizer APO 导出执行的滤波段数量和系数完全一致。
- **自定义 PEQ 超限显式校验**：调音台手动添加频点、耳道共振扫频添加陷波以及导入外部 `ParametricEQ.txt` / JSON 方案时，统一执行 20 段自定义 PEQ 上限检查；超出上限时明确提示当前段数与精简要求，不再静默丢弃频段。
- **Equalizer APO 全局模式先验门禁**：抽出 `attemptSwitchRouteMode` 状态切换流程，切换至「全系统」模式前依次核验 APO 安装状态、目标设备绑定（`hookedOnDevice`）、`config.txt` 挂载（`included`）以及 `meteor-studio.txt` 实际写入结果；未就绪或写入失败时保持「仅内置曲」模式并维持内置 DSP 生效，如实提示失败原因。

### 工程与维护
- **自动化测试、界面兜底与发版校验**：新增 `npm test` 单元测试（覆盖 21 段 / 25 段全链路系数一致性、超限导入拦截及 APO 未安装/未绑定/未挂载/写入失败四类回退场景）、前端 React `ErrorBoundary` 兜底、`npm run verify:release` 发版一致性校验脚本及原生 GitHub Actions 持续集成工作流（`.github/workflows/ci.yml`）。
- **数据兼容性**：从 `1.0.0` 覆盖升级后，保存在 `%APPDATA%\meteor-studio\state.json` 与 `localStorage` 中的自定义预设、导入的实测频响曲线、盲测记录及 Elo 评分均原样保留。

## [1.0.0] - 2026-12-18

### 初始公开版本
- 内置 Moondrop Meteor 多源 711 实测频响与 AutoEq / Harman 目标曲线叠加调音台，提供 64 位 `AudioWorklet` 双精度 DF2T 参量均衡、自动防削波前置衰减、BS2B 交叉馈送、偶次谐波润色与 ISO-226 小音量等响度补偿。
- 提供自动对齐 A 计权感知响度的五维偏好 A/B 盲测、多预设匿名 Elo 锦标赛、ABX 盲辨测试及带 `−12 dBFS` 硬上限保护的 4k–11.5kHz 耳道共振扫频定位器。
- 支持读写 Equalizer APO 配置并自动防双重叠加，支持导入导出 AutoEq `ParametricEQ.txt`、Poweramp JSON、Wavelet 127 段 GraphicEQ 与 Squiglink 频响文本，内置双声道 VU、96 段 RTA、相位向量图及 Moonriver 2:TI 音频链路诊断。
