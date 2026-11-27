# S1-A candidate-01 开发自检

8211 定稿的首页、目录和四个资产视图已在正式工程中运行。冻结对象为 s1-a-candidate-01，dev HEAD 为 7508bae79caf0d2aa9365c60c3cc1a52a6889f0c。清单含 99 项，SHA-256 为 ce35b4faf6f8c0071e917bc61034b495d69066a4876763b4e5890a616016c028。[冻结清单](../evidence/s1-a-candidate-01.json) · [原始证据索引](../evidence/s1-a-candidate-01-developer.json)

- 首页为固定样例，可从键盘打开单题证据后进入目录。用例质量、样本字段、数据血缘、运行历史的路由验证了刷新、前进和后退。
- 样例覆盖同分退化、来源快照、无数据资产、失败运行与草稿重试。真实 API 健康连接、失败与恢复通过。锁文件和 OpenAPI 未变化。
- 前端检查、生产构建、后端检查和 8 项浏览器测试通过。开发侧覆盖移动端证据抽屉、焦点返回及减少动效。图版从原定稿取用，十幅首页图与归档逐字节一致。
- 三次桌面推页及一次 390px 推页均测得 470ms，至少位移 169px，两页之间最大裁切差 0.00010%。封面验证了 12 对切换及 7 次快速切换，换层帧最大投影面积比例为 0.000000。[推页中间帧](<E:/Codex存储/KEI-Fabric-audits/s1-a/dev-check-01/browser-artifacts/paper-turn-mid.png>) · [桌面](<E:/Codex存储/KEI-Fabric-audits/s1-a/dev-check-01/browser-artifacts/portal-1440.png>) · [390px](<E:/Codex存储/KEI-Fabric-audits/s1-a/dev-check-01/browser-artifacts/portal-390.png>)

下一步由 DeepSeek 在真实 DSH 会话按五项 Spec 独立验收。S0 人审通过的快照固定保存；本轮候选用于 S1-A。
