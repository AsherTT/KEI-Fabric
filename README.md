# KEI Fabric

面向 AI 工程的运行、评测与诊断中台。首页展示用途和固定示例，用户进入 Portal 后选择项目和 Agent 并提交任务。

日常开发在 `dev` 进行。`main` 保存通过最终验收并获准发布的版本。

- [产品与架构](./AI工程中台-整合实施方案.md) · [开发路线](docs/development/roadmap.md) · [Docker 与 Kubernetes 打包验收](docs/development/release.md)
- [跨 Agent 接手](AGENTS.md) · [实际阶段与候选](docs/collaboration/current-state.md) · [角色与门禁](docs/collaboration/roles-and-workflow.md) · [本地技能](docs/collaboration/skills.md)

## 本机启动

在 E 盘项目根目录运行，使用 PowerShell 7、Node 24、Python 3.12 与 uv。首次准备环境：

```powershell
./scripts/backend.ps1 sync
./scripts/frontend.ps1 sync
./scripts/frontend.ps1 build
./scripts/backend.ps1 api
```

打开 [首页](http://127.0.0.1:8187/) 或 [Portal](http://127.0.0.1:8187/portal)。FastAPI 同源提供网页与 `GET /api/v1/health`。前端开发可在另一个终端运行 `./scripts/frontend.ps1 dev`。S0.1 只包含展示、Portal 原型和健康接口；真实项目、Worker 任务和评测在后续阶段接入。

## 自检与交接

```powershell
./scripts/backend.ps1 check
./scripts/frontend.ps1 check
./scripts/frontend.ps1 browser
python -B scripts/skills.py check
./scripts/collaboration.ps1 check
./scripts/collaboration.ps1 context
docker compose config -q
kubectl kustomize deploy/k8s
```

浏览器自检用已安装的 Edge，启动单独的测试 API 并在 `.tmp/browser-results/` 留证。技能按项目安装，新的工作副本可按技能清单恢复。最终 Docker 与 Kubernetes 实跑单列为发布门禁。
