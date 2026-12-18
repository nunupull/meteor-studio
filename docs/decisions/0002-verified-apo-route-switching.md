# 0002. 全局 Equalizer APO 模式采用先校验写入后提交切换

- **日期**：2026-12-19
- **状态**：已采纳

## 背景

在 `v1.0.0` 中，用户点击切换至「全系统」模式或启动自动切入 APO 模式时，前端先将 `routeMode` 置为 `'apo'` 并旁路内置 `AudioWorklet`，随后才检查是否安装或异步触发配置写入。当机器未安装 Equalizer APO、已安装但未在 Device Selector 中绑定目标解码器、未在 `config.txt` 挂载 `meteor-studio.txt`，或因 `Program Files` 权限不足导致写入失败时，界面顶部仍可能显示“全系统生效”，同时内置试听处理已被旁路。

## 决策

1. 将路由模式切换提取为独立的异步状态机 `attemptSwitchRouteMode`（`src/dsp/routeMode.ts`）。
2. 请求切入 `'apo'` 模式时，必须先按顺序通过四项检查：Equalizer APO 已安装（`installed`）、目标设备已绑定（`hookedOnDevice`）、主配置已挂载 `meteor-studio.txt`（`included`），以及本次 `writeApoConfig` 实际落盘成功（`ok === true`）。
3. 任一检查未通过时，状态保持 `'internal'`（「仅内置曲」），不暂停内置播放、不旁路内置 DSP，并按具体失败环节（未安装、待绑定设备、待挂载配置、写入失败原因）向用户发出明确提示；运行期间若后续扫描或写入失败，也自动回退至 `'internal'` 模式。

## 影响

- 界面显示“全系统生效”成为“配置确已写入且挂载在已绑定设备上”的可靠指示，避免了内置试听与系统全局两侧同时无均衡的静默失效状态。
