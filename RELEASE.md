# RELEASE.md — Meteor Studio 发版检查与两周迭代流程

## 1. 两周迭代窗口节奏

| 时间 | 工作内容 | 负责人 |
| --- | --- | --- |
| 第 1 天 | 回顾过去两周实际听音记录、GitHub Issues 与测试结果，只选定 1 个最值得解决的问题放入 `BACKLOG.md` 的「进行中」 | 维护者 + AI |
| 第 2～7 天 | 先写能重现不一致或错误的单元测试，再完成最小代码修改并通过本地检查 | AI |
| 第 8～10 天 | 连接 Moonriver 2:TI 与 Meteor 连续日常使用候选版，交叉核对内置试听与外部播放器（APO 全局）切换听感 | 维护者 |
| 第 11～12 天 | 针对实测发现的边界问题补测试与修正，检查 `state.json` 存档兼容性 | AI |
| 第 13 天 | 更新 `CHANGELOG.md` 与 `BACKLOG.md`，核对版本号并执行完整构建与发布门禁检查 | AI |
| 第 14 天 | 人工验收新装与覆盖升级；若改动不值得用户升级或验收未过，直接跳过本次发布窗口 | 维护者 |

## 2. 发版前必须通过的检查清单

在干净工作区（推荐 Node.js 24 LTS）依次执行：

```bash
npm ci
npm run typecheck
npm test
npm run build
npm run verify:release
```

在连接 Moonriver 2:TI 的 Windows 机器上人工核验两项（约 10 分钟）：

1. **内置与全局模式切换核验**：分别在 Equalizer APO 已就绪与临时取消 `Include: meteor-studio.txt` 两种状态下点击切换「全系统」，确认已就绪时外部播放器实时生效且无双重 EQ，未就绪时界面保持「仅内置曲」并说明具体原因。
2. **旧版覆盖升级核验**：保留已有 `%APPDATA%\meteor-studio\state.json`，启动新版 `npm start`，确认原有自定义预设、导入的频响曲线与盲测 Elo 历史记录完整保留。

## 3. 发布说明规范

1. 确认 `package.json`、`package-lock.json` 与 `CHANGELOG.md` 顶部版本号完全一致。
2. **三句话发布说明原则**：每次 GitHub Release 说明简明写清三件事——**谁会受益、怎样升级、还有什么已知限制**（注明 `%APPDATA%\meteor-studio\state.json` 用户数据保留情况，以及回退上一版源码/构建包的方式）。

## 4. 每轮发布结束留存四行记录

- **本轮版本与发布链接**：
- **这次解决了哪一个实际问题**：
- **哪项验证已通过，哪项尚未在真实硬件上验证**：
- **下一轮日常听音使用要观察的一个现象**：
