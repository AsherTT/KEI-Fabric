# S1-A 定稿首页与 Portal 移植

用户已同意在 S0 candidate-05 人审后继续，使用已定稿的 8211 正文推页版。设计归档 SHA-256 为 4f155fe17ca4fa831d2aa724aaa741c2d4d002d68070fb4717c2ca0166d01751。[8211 定稿](../s0/references/portal-paper-turn-approved-20261125.md) · [开工稿](s1-a-preparation.md) · [S0 人审确认](../s0/evidence/candidate-05-s0-close/human-approval.json)

| ID | 验收 |
|---|---|
| web | 使用当前锁文件运行静态检查、示例单测、OpenAPI 类型一致性和生产构建。 |
| routing | 保留 /、/portal、/portal/overview，Portal 入口通向资产目录。用例质量、样本字段、数据血缘和运行历史各有深链接，刷新、前进和后退保留对象与视图。 |
| sample-workflows | 首页为只读固定示例。Portal 复现同分回归筛选、单题对照、来源快照、运行详情和失败重试、草稿状态和无数据资产。真实健康接口支持失败及重试。 |
| browser | 对照 8211 核验桌面和 390px 窄屏的字体、配色、布局、封面与证据抽屉，实测键盘和减少动效。独立验收使用真实 DSH 的 dsh-browser-cdp 并查看截图。 |
| motion | 正文以 470ms 双向推页。原速明显位移，中间帧的裁切边界互补。封面侧转再换层，快速切换结束后顺序正确。 |

本步使用项目已有 React、Vite、Router、QueryClient 和 FastAPI 健康接口。定稿业务数据是固定示例，草稿在同次页面访问内有效。真实项目、Agent、权限与运行提交按 S1-B 单独验收。
