# Docker 和 Kubernetes 交付验收

发布前核对[阶段验收及授权](../collaboration/roles-and-workflow.md#大阶段与交付)与[两套环境的证据](roadmap.md#最终发布的两套证据)。涉及项目切换、迁移降级或恢复演练时，先读[迁移回退核对表](migration-rollback.md)，确认写入方、数据保护条件和恢复路径。

S0 提供打包入口与健康烟测。S5 的正式发布候选还须覆盖届时真实 API、Worker、PostgreSQL、证据服务、业务回归及浏览器流程。最终操作在已选定的隔离 Docker 引擎和测试集群执行。E 盘保存镜像存储与产物，启动前查看 Docker 数据盘和当前 Kubernetes context。推送镜像、集群部署和生产发布分别使用获准的目标。

1. 固定候选代码与锁文件。本地运行开发检查，留存哈希及原始结果。
2. 使用 `docker build --target test -t kei-fabric-test:<候选> .` 在构建容器中执行后端测试。使用 `docker build --target release -t <镜像>:<候选> .` 构建最终镜像；该目标依赖前端构建阶段，内含前端单元测试及生产构建。
3. 设置 `KEI_FABRIC_IMAGE` 为上一步镜像，`docker compose up -d --wait --no-build` 运行该镜像，检查健康响应、首页及 Portal 深链接、浏览器及当期完整回归。用 `docker image save --output <E盘归档> <镜像>:<候选>` 保存实物，并记录归档 SHA-256、镜像 ID、测试日志。
4. 经授权将同一镜像发布到测试集群能访问的镜像仓库或本地测试 registry，读取真实仓库的 `repository@sha256:…`。执行 `./backend/.venv/Scripts/python.exe -B scripts/package_k8s.py --image <仓库镜像@digest> --output <E盘归档.tgz>`。部署包内的 release.yaml 与 image.json 绑定镜像和清单摘要，脚本打印归档摘要。
5. 在确认的隔离 context 和独立 kei-fabric-test 命名空间实际部署 release.yaml。等待 Deployment rollout 及 smoke Job 完成，读取 Job 日志、Pod 实际 imageID、命名空间及 context。相同 Job 再次验收应使用新的测试命名空间或先确认归属再按发布步骤重建测试 Job，避免复用旧完成状态。
6. 独立测试者实际验证使用路径、失败与重启恢复和受影响回归，再执行回滚演练。将 Docker 结果、K8s 结果、镜像与压缩包摘要、已验证版本、截图、原始记录及未覆盖项写入最终报告。两套环境和角色门禁都通过才标记开发、测试与打包完成。

`docker compose config -q` 与 `kubectl kustomize deploy/k8s` 只检查配置。用占位 digest 做离线打包可验证封装工具，无法证明该镜像存在或已在集群运行。
