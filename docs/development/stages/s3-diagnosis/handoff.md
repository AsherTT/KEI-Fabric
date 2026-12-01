# S3.2 错题诊断交接

1. 运行 scripts/collaboration.ps1 context 和 check，核对 [Spec](spec.md)、当前阶段、候选与 E 盘冻结副本。以已验收的 S3.1 为基线。
2. 加载 scripts/project-env.ps1，运行 scripts/backend.ps1 check、scripts/frontend.ps1 check、scripts/skills.py check。使用 E 盘 [隔离回归入口](<E:/Codex存储/KEI-Fabric-audits/s2-b/verify-comparison.py>)，将证据保存在 s2-b/s3-diagnosis 的新目录。
3. 对 [Spec](spec.md) 的四项矩阵分别给出实测状态和证据。核对诊断输出属于原尝试，验证原判、引用、证据降级、零和一次复验、权限、重复提交及 Worker。迁移检查须包含 0005 中已保存的证据。记录进程和隔离数据清理。
4. 本步新增 API 和 Worker 诊断。现有 Portal 回归沿用隔离 Playwright。若以原生 DSH 浏览器核对既有页面，在报告中记录实际模型、会话、工具、截图和网络结果。原始报告用同一请求号回传。

## 固定候选

s3-diagnosis-candidate-01，SHA-256 c744f80a592f92f92b1f15e119e6a789ad64422308b9f2a918a10158a7d4f1cc，HEAD e9f9336e28f48e7485baeb99d826cffd80f83c3f。核对 E 盘 [冻结清单](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/s3-diagnosis-candidate-01/manifest.json>) 和 [实际变化](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/s3-diagnosis-review-scope.json>)。独立证据另写新目录，原报告放本阶段 reports，沿原请求回传。 [开发自检](evidence/developer-self-check.md)
