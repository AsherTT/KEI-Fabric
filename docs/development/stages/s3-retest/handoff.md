# S3.3 问题单与修复复测交接

1. 运行 scripts/collaboration.ps1 context 和 check，核对 [Spec](spec.md)、dev、HEAD、候选和 E 盘冻结副本。基线为已验收的 S3.2。
2. 加载 scripts/project-env.ps1，运行 scripts/backend.ps1 check、scripts/frontend.ps1 check 和 scripts/skills.py check。用 E 盘 [隔离回归入口](<E:/Codex存储/KEI-Fabric-audits/s2-b/verify-comparison.py>) 从新目录执行完整回归。
3. 逐项核对原诊断关联、修复构建、两题范围、缺测与暂缓、人工决定、幂等和前置迁移数据。保留实际命令及停机记录。产物写入 s2-b/s3-retest 的新证据目录。
4. 本步新增后端入口。前端按现有 Playwright 矩阵做回归。独立报告以同一原生请求号回传，保留实际模型、会话和执行轮次。

## 固定候选

s3-retest-candidate-01，HEAD e9f9336e28f48e7485baeb99d826cffd80f83c3f，SHA-256 ca4fef42c66fa3138c6682b3e22b9a8fcfefbfa36a7b5304cf4c7a07a15f4f28。 [E 盘冻结副本](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-retest/s3-retest-candidate-01/manifest.json>) · [开发自检](evidence/developer-self-check.md)
