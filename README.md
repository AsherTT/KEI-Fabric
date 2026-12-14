# KEI Fabric

用一套业务题检查智能体改版的效果。首页展示固定示例，工作台让用户从一题开始，核对原文、比较版本并复测问题。见[首次使用与产品边界](PRODUCT.md)和[当前开发顺序](docs/development/roadmap.md#当前开发顺序)。

当前开发工作区为 `dev-new`，接手时按[协作入口](AGENTS.md)核对实际分支与候选。`main` 保存通过最终验收并获准发布的版本。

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

打开 [首页](http://127.0.0.1:8187/) 或 [Portal](http://127.0.0.1:8187/portal)。FastAPI 同源提供网页与 `GET /api/v1/health`。前端开发可在另一个终端运行 `./scripts/frontend.ps1 dev`。可用接口以该分支实际加载的 OpenAPI 和验收记录为准。静态原型不代表已接入业务服务。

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
