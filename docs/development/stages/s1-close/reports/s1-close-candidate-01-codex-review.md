# S1 技术复核

整号 S1 独立全量测试和 Standards、Spec 审查均已完成，技术复核通过。待用户提交前人工审查。工作区为 dev，HEAD `7508bae79caf0d2aa9365c60c3cc1a52a6889f0c`。候选 `s1-close-candidate-01` 的 125 个成员与 E 盘冻结副本逐件一致，清单 SHA-256 `f605d24a5cc9a4908cfba220daa0fa54aa90c5bcb0d862b29f52450c04fd9fb5`。相对已人审的 S0 candidate-05，共新增 44、修改 17 个实现文件。[冻结清单](../evidence/s1-close-candidate-01.json) · [比较范围](<E:/Codex存储/KEI-Fabric-audits/s1-close/comparison/review-scope.json>)

## 原始测试与身份

- 原生 DSH 请求只进入一次，第 23 轮 36 条模型响应均为 `trae/deepseek-v4.1-flash`。报告在本 Codex 会话原生实收一次，队列已消费。两轴在同一时刻显示运行中，原生完成消息分别由 `s1-std`、`s1-spec` 返回，二者的会话身份已登记。[双轴与原生事件](../evidence/s1-close-candidate-01-acceptance/dsh-native-events.json)
- 后端、前端、OpenAPI 和协作检查通过。常规网页 8 项通过，登记和 `local-runs` 各在独立 PostgreSQL 上通过，隔离队列用例通过。复核逐件校验 30 份归档，并确认测试端口已释放。[独立报告](s1-close-candidate-01-deepseek.md)
- 原生浏览器记录了首页只读、匿名与跨项目边界、键盘打开草稿、同提交键和同运行编号、真实 worker、历史回执与 503 后恢复。监听器自测和 Console 事件可追溯。共保存 11 张图，原生证据确认 DeepSeek 读取了其中 7 张。[事件与截图](<E:/Codex存储/KEI-Fabric-audits/s1-close/independent-candidate-01>)
- Standards 归档与原生返回一致。Spec 归档省略了静态审查限制和几处补充说明。复核以直接提取的原生原文为依据，保留独立报告原有署名和归档。[Standards 原文](<E:/Codex存储/KEI-Fabric-audits/s1-close/codex-review-candidate-01/axis-native-standards.md>) · [Spec 原文](<E:/Codex存储/KEI-Fabric-audits/s1-close/codex-review-candidate-01/axis-native-spec.md>)

## 发现的处置

| 发现 | 技术复核 |
|---|---|
| 交接格式与链接 | S1 的 HEAD、候选、范围、环境、角色和后续动作可从账本、固定交接及对照清单取得。S1-D 交接在工作区存在，独立冻结包中只纳入该小步的 Spec。模板中的失效提交规范链接与 S0 版本完全一致，列为既有文档问题，随人审披露。 |
| 技能核验链 | S1-B 要求运行清单校验，项目文档提供独立命令。当前工作区核验了 45 项技能、734 个文件，安装脚本和锁定清单与 S1-B 已独立验收版本一致。 |
| 派发依赖 | 空冻结副本运行派发测试出现缺模块，依赖与项目记录的本地安装方式一致。在 E 盘隔离副本从已校验的技能源恢复后，清单核验通过，派发三项测试通过。S1.3 已登记并验收派发入口与重试去重。 |
| 租约超时 | 现有执行器通过轮询重新领取过期运行，旧尝试结果会被拒绝。隔离队列复验覆盖过期后的重领、状态与尝试顺序。接入长耗时执行器前仍需续租机制。 |
| 插入方回滚 | 隔离 PostgreSQL 18.6 观察到后提交者确实在等待事务锁。先提交者回滚后，后提交者成功并只留下一个运行。该条件下没有复现报告提出的 500。见 [PostgreSQL 唯一索引检查](https://www.postgresql.org/docs/18/index-unique-checks.html)。 |
| CDP 留证和跳过项 | 审查子任务查看时部分浏览器证据尚未落盘，最终归档与原生事件已经补齐。两个常规跳过项均用同候选独立库实际执行。 |
| 凭据和维护建议 | 当前执行能力以明确登记的本地入口为限，含外部凭据的版本继续按登记管理。代码复用、命名和视图拆分作为维护观察留档。 |

同键回滚、技能校验和从冻结片段恢复的技术复验在 E 盘隔离目录完成。已验收冻结候选作为本次人工审查对象。[技术复验证据](<E:/Codex存储/KEI-Fabric-audits/s1-close/codex-review-candidate-01>) · [独立回执](../evidence/s1-close-candidate-01-acceptance/independent-test.json)
