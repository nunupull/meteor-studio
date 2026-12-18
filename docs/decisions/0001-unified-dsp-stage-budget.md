# 0001. 统一内置试听与 Equalizer APO 导出的滤波段预算

- **日期**：2026-12-19
- **状态**：已采纳

## 背景

在 `v1.0.0` 中，`buildEffectiveBands` 会将用户启用的参量均衡频段（PEQ）与最多 5 段全局宏控制滤波（次低频低架、频谱倾斜高低架、ISO-226 等响度低频与 9.5 kHz 极高频补偿）合并为有效滤波列表。频响曲线绘制、自动防削波前置增益（Preamp）和 Equalizer APO 导出均完整使用该列表，但 `audioEngine.ts` 发送给 `AudioWorklet` 时执行了 `.slice(0, 20)`，同时 `workletSource.js` 的 `MAX_STAGES` 固定为 `20`。

当用户启用 16 段非零 PEQ 并同时打开次低频、倾斜和等响度时，有效滤波共 21 段，内置试听会静默丢弃末尾的 9.5 kHz 等响度高频补偿，导致试听结果与展示曲线及导出的 APO 配置不一致；此外外部导入超过 20 段 PEQ 时也缺乏明确的超限校验。

## 决策

1. 将用户自定义 PEQ 上限明确设定为 `MAX_USER_PEQ_BANDS = 20`，将底层 `AudioWorklet`（`workletSource.js`）与有效滤波链容量提升至 `MAX_WORKLET_STAGES = 32`，足够完整容纳 20 段自定义 PEQ 加上全部宏控制与盲测临时频段。
2. 移除 `audioEngine.ts` 中的 `.slice(0, 20)`，统一由 `buildWorkletConfigPayload` 基于 `buildEffectiveBands` 生成处理器载荷；Equalizer APO 导出对双小数位宏增益保留精确数值表示，确保四条路径（频响曲线、前置增益、内置试听、APO 导出）的段数与二阶滤波器系数逐段一致。
3. 在调音台添加频点、耳道扫频添加陷波以及文件导入（`ParametricEQ.txt` / JSON）入口统一执行 20 段自定义 PEQ 校验，超限时给出明确警告并拒绝静默截断。

## 影响

- 内置盲测/试听听到的高频延伸与写入 Equalizer APO 后的全系统声音保持一致。
- 32 段双精度 DF2T 在 96 kHz 双声道下每采样点仅增加约十余次乘加运算，音频线程 CPU 开销变化可忽略不计。
