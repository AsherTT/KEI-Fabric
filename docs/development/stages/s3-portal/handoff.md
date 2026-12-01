# S3.4 原型交接

1. 运行 `scripts/collaboration.ps1 context`、`check`，核对 [Spec](spec.md)、dev、HEAD、候选清单及 E 盘冻结副本。基线为已验收的 S3.3。
2. 直接打开 `frontend/prototypes/s3-retest.html`。DSH 浏览器使用项目内唯一临时回环入口，可用 `python -u -m http.server --bind 127.0.0.1 --directory frontend/prototypes 0`，从终端输出取实际端口，核对仅该原型目录可读，结束后停止进程并核对端口。
3. 在指定 DSH 原生会话中使用 `dsh-browser-cdp` 独立实测四项。分别验证正常、空态、登记失败与恢复、缺测和对照失败。桌面和 390×844 窄屏实测键盘与布局，记录网络、控制台并查看截图。核对候选前后摘要，保留真实模型、会话、轮次、命令、截图和停机证据。
4. 将独立报告沿同一原生请求回传 Codex。原型交用户确认，确认后接业务 API。按[阶段续做规范](../coordination-continuation-20261129.md)处理回传及后续工作。

## 固定候选

s3-portal-prototype-candidate-01，HEAD e9f9336e28f48e7485baeb99d826cffd80f83c3f，清单 SHA-256 678e76372ba764e290342b5a917ae8daa48099801125d99c9a136579e8c54b22。 [E 盘冻结副本](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal/s3-portal-prototype-candidate-01/manifest.json>) · [开发自检](evidence/developer-self-check.md)
独立浏览器结果和回传证据保存在 E 盘 s2-b/s3-portal 下的新目录。旧版页面和正式接口沿用 S3.3。原型的演示场景可通过页面内选择器或 scene 查询参数切换。
