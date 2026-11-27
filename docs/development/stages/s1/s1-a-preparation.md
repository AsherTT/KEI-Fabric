# S1-A 开工稿

从已确认的 8211 正文推页版提取页面和交互。S0 出口正式通过后，用该稿建立 S1-A 的开发项。[定稿记录](../s0/references/portal-paper-turn-approved-20261125.md) · [开发顺序](../s0/references/Portal前后端开发顺序与模块任务-20261125.md)

## 第一批改动

1. 在 `frontend/src/app/App.tsx` 保留 `/`、`/portal` 和 `/portal/overview` 入口。沿用 React Router 和 QueryClient，给 Portal 目录、资产和四个视图建立可刷新、可前进后退的路径。
2. 把定稿首页与 Portal 布局移到现有的 `features/home` 和 `features/portal`。用定稿 `Prototype.tsx` 对照入口和导航，`AssetViews.tsx`、`Quality.tsx` 对照数据视图，`PaperTurn.tsx`、`CoverDeck.tsx` 对照正文推页和封面换层。首页展示固定案例，任务入口在 Portal。
3. 保留 `frontend/src/api/client.ts` 的真实健康检查和失败重试。页面骨架用定稿样例验证。真实项目、Agent 版本和权限由 S1-B 接通。

## 验收

- 从首页进入 Portal，切换用例质量、样本字段、数据血缘和运行历史。四个视图的深链接刷新、前进和后退均回到正确位置。
- 对照 8211 检查桌面与 390px 窄屏。覆盖证据抽屉、空态、重试、键盘和减少动效。
- 以原速验证 470ms 正文推页有明显位移。中间帧文字互不叠印，封面换层无穿模。
- 前端检查、OpenAPI 类型一致与生产构建通过。[人审呈交规则](../s0/reports/candidate-04-human-review.md)
