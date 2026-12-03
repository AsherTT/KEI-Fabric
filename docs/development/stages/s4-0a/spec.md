# S4.0a 阶段规格：真实账号体系与登录注册全栈闭环

## 1. 目标与边界

本小阶段把 KEI Fabric 的身份入口从浏览器原生 Basic Auth 弹窗升级为完整的**同源 HttpOnly Cookie 会话认证体系**（登录、注册、退出、当前会话查询、路由守卫与成员权限边界），同时**100% 保持现有本地操作者 Basic Auth 与全部 S1–S3 测试兼容**。

前端登录/注册页严格按用户于 `2026-12-02` 明确批准的 **方案 C 原型**（`frontend/prototypes/s4-auth-guide-c.html`）落地，禁止擅自退回旧版或引入原型演示按钮/硬编码演示密码。

## 2. 后端交付范围（`backend/`）

### 2.1 数据迁移（Alembic `0008_auth_users_sessions.py`）
- 接续 `down_revision = "0007_issue_retests"`，支持完整 `upgrade()` 与 `downgrade()`：
  1. `users` 表：
     - `id`: `String(64)` 主键（UUID/稳定标识）
     - `subject`: `String(64)` 唯一非空（用于与现有 `project_memberships.subject`、问题单/诊断/复测留痕主体无缝衔接；对于通过环境变量 `KEI_HUB_OPERATOR` 配置的本地操作者或注册账号，主体唯一可追踪）
     - `email`: `String(190)` 唯一非空（入库统一 `strip().lower()`）
     - `display_name`: `String(120)` 非空
     - `password_hash`: `String(256)` 非空（使用 Python 标准库 `hashlib.scrypt` 或安全 KDF，格式含算法前缀、随机盐与参数，严禁明文或弱哈希）
     - `default_role`: `String(24)` 非空，默认 `'readonly'`（约束 `IN ('readonly', 'member', 'admin')`）
     - `is_active`: `Boolean` 非空，默认 `True`
     - `created_at`: `DateTime(timezone=True)` 非空，默认 `now()`
     - `updated_at`: `DateTime(timezone=True)` 非空，默认 `now()`
  2. `auth_sessions` 表：
     - `token_hash`: `String(64)` 主键（仅存原始高熵随机 token 的 SHA-256，绝不明文落库）
     - `user_id`: `String(64)` 外键 `users.id`（`ON DELETE CASCADE`），非空，建索引
     - `created_at`: `DateTime(timezone=True)` 非空
     - `expires_at`: `DateTime(timezone=True)` 非空（默认 7 天滑动/固定有效期）
     - `revoked_at`: `DateTime(timezone=True)` 可空
     - `last_seen_at`: `DateTime(timezone=True)` 非空

### 2.2 认证模块（`backend/src/kei_hub/modules/auth.py` & `backend/src/kei_hub/api/auth.py`）
- 密码哈希与校验：`hash_password()` / `verify_password()` 使用 `hashlib.scrypt` + 16 字节随机盐 + `hmac.compare_digest` 恒定时间比对；注册密码强校验要求：**至少 10 位**，且大写字母、小写字母、数字、特殊符号中至少满足 3 类（或总计 ≥ 10 位且满足前端 4 条规则中至少 3 条：`len>=10`, `upper`, `num`, `sym` —— 为确保前后端基线 100% 一致，后端强制校验 `len >= 10` 且 `len>=10`、`[A-Z]`、`[0-9]`、`[^A-Za-z0-9]` 四项规则至少满足 3 项）。
- Cookie 会话名：`kei_session`（`HttpOnly=True`, `SameSite="lax"`, `Path="/"`, `Secure` 随 `KEI_HUB_COOKIE_SECURE=1` 或 HTTPS 启用，本地 HTTP 默认 `False`），响应一律带 `Cache-Control: no-store`。
- 必交付 REST 接口（全部导出进 OpenAPI 并更新 `frontend/openapi.json` 与 `frontend/src/api/generated.ts`）：
  1. `POST /api/v1/auth/register` (`operation_id="registerUser"`)
     - 请求体：`{ display_name, email, password }`
     - 校验：姓名非空（trim 后 2–80 字）、合法邮箱、密码满足安全基线；邮箱已存在返回 `409 Conflict`（清晰中文提示）。
     - 成功：写入 `users`（`default_role='readonly'`，生成唯一 `subject` 如 `usr_<12位hex>`），签发 `auth_sessions` 并下发 `Set-Cookie: kei_session=...`，返回 `201 Created` 与 `AuthUser`。
  2. `POST /api/v1/auth/login` (`operation_id="loginUser"`)
     - 请求体：`{ email, password }`（支持输入已注册邮箱，亦支持用配置环境变量 `KEI_HUB_OPERATOR` + `KEI_HUB_OPERATOR_PASSWORD` 对应本地操作者登录：若 `email` 匹配 `KEI_HUB_OPERATOR` 或 `{KEI_HUB_OPERATOR}@kei-fabric.local` 且密码匹配 `KEI_HUB_OPERATOR_PASSWORD`，自动确保本地操作者账号存在于 `users` 且 `subject == registry.subject` 并签发同源 Cookie 会话！这样既无缝承接所有既有 `project_memberships` 数据，又彻底摆脱浏览器 Basic 弹窗）。
     - 失败：统一返回 `401 Unauthorized`（`邮箱或密码不正确`），不泄露邮箱是否存在。
     - 成功：签发 `auth_sessions` 与 `Set-Cookie`，返回 `200 OK` 与 `AuthUser`。
  3. `POST /api/v1/auth/logout` (`operation_id="logoutUser"`)
     - 若存在 `kei_session` Cookie，则在库中标记 `revoked_at = now()`，并清除 Cookie（`max_age=0`）；未登录调用亦幂等返回 `204 No Content`。
  4. `GET /api/v1/auth/me` (`operation_id="getCurrentUser"`)
     - 校验当前 `kei_session` Cookie（或兼容现有 HTTP Basic 凭据）：
       - 已认证：返回 `200 OK` 与 `{ authenticated: true, user: { id, subject, email, display_name, default_role, auth_method } }`。
       - 未认证：返回 `200 OK` 与 `{ authenticated: false, user: null }`（避免未登录态打开首页或 `/login` 时浏览器控制台刷 401 红错！）。

### 2.3 统一鉴权依赖与向后兼容（`backend/src/kei_hub/api/projects.py` & `app.py`）
- `require_operator` 升级为双轨鉴权（优先级：**1. 有效且未过期的 `kei_session` Cookie → 2. 兼容现有 HTTP Basic 凭据**）：
  - 当通过 Cookie 认证时，返回绑定该真实登录用户 `subject` 的 `Registry(engine=..., subject=user.subject, password=...)`，因此：
    - `/api/v1/projects`、`/api/v1/projects/{id}`、`/runs`、`/experiments`、`/diagnoses`、`/issues`、`/retests` 全部自动按当前登录用户的 `subject` 严格校验 `project_memberships` 权限边界，越权返回 `404` / 隔离数据，零数据泄漏！
    - 新注册且尚未分配任何项目成员资格的用户，登录后查 `/api/v1/projects` 返回空数组 `[]`，尝试访问他人项目返回 `404`，完美体现项目级边界。
  - 当通过既有 HTTP Basic 凭据认证时，行为与 S1–S3 保持 **100% 兼容**（包括 `/registry-access`、既有 `sec-fetch-dest: empty` 返回 403、所有既有后端 pytest 零回归）。
- `app.py` SPA 路由新增 `/login` 与 `/register` 返回前端 `index.html`，确保直接刷新 `/login`、`/register` 不返回 404。

## 3. 前端交付范围（`frontend/`）

### 3.1 严格按方案 C 落地 `/login` 与 `/register` 页面（`frontend/src/features/auth/`）
- 参照已批准原型 `frontend/prototypes/s4-auth-guide-c.html` 实现生产级组件（`AuthPage.tsx` + `auth.css`），完整还原方案 C 全部视觉与交互特性：
  1. 顶栏 `KEI ✳ | Fabric` + `返回首页` 链接（**移除**原型专用的「方案 C 标签」「模拟后端断连」「重播开场」按钮及表单内的「测试密码错误抖动」「测试弱密码拦截」「演示密码：kei-2026」文字）。
  2. 自适应铺满任意分辨率的酸柠跑马灯（hover 暂停、尊重 `prefers-reduced-motion`）。
  3. 左侧降噪舞台：居中主标题 `Agent 评测 ✳ 以证为尺` + 副标题 + 两张对角 5px 实体厚卡（A1 丝滑 3D Tilt，无重叠）：
     - **左深炭厚卡**：真实探测 `/api/v1/health`（记录真实 RTT 毫秒数与最近 7 次柱图，6 根历史柱静默暗灰、仅最新 1 根亮酸柠，悬停提亮，点击卡片或「重新检测」按钮实时重探；断连时切换赤陶红离线态并同步联动右侧主按钮）。
     - **右淡薰衣草厚卡**：
       - 登录态 (`PUBLIC ACCESS · 免登录体验`)：真实 `<Link>` 直达 `/portal/finance/quality` 与 `/` 首页演示 + 安全会话零数据泄漏说明。
       - 注册态 (`SIGNUP CHECKLIST · 注册进度`)：实时同步右侧 `你的姓名 / 工作邮箱 / 设置密码` 校验状态，**支持双向聚焦联动**（聚焦右侧字段高亮左卡对应行；点击左卡任一行光标直跳右侧对应输入框）。
     - 底部 3 列单行注脚（替代 Basic 弹窗 / 项目级边界 / 操作留痕）。
  4. 右侧独立纯白「主操作舱」（浅暖底 `#efede8` 衬托，圆角卡片无 `side-tab` 彩条）：
     - 顶部滑动胶囊切换 `账号登录` / `注册账号`（同步路由 `/login` ↔ `/register`），切页带 `Text Reveal` 与 `Stagger Rows` 列表渐显。
     - 输入框带底部中心向外展开的紫焦点线、密码「显示/隐藏」眼睛切换按钮、主按钮 `Enter ↵` 键帽提示。
     - 登录失败触发 `Code Shake` 与清晰错误提示；后端断连时主按钮同步切换为赤陶色重试态，点击触发 `/api/v1/health` 重探。
     - 注册表单带实时 4 段 `Strength Meter` + 4 项规则芯片，全页统一使用「密码 / 设置密码 / 密码强度」（严禁出现「口令」）。
     - 支持 `next` 查询参数（如 `/login?next=/portal/catalog`），登录/注册成功后自动跳回目标工作区并刷新 `auth-me` 查询缓存；若已登录访问 `/login` 或 `/register`，自动重定向至目标页或 `/portal/catalog`。

### 3.2 应用路由、请求封装与 Portal 顶栏登录态
- `frontend/src/app/App.tsx`：注册 `/login` 与 `/register` 路由。
- `frontend/src/api/client.ts`：
  - 新增 `getCurrentUser()`、`loginUser()`、`registerUser()`、`logoutUser()`（统一携带 `credentials: 'same-origin'`）。
  - `requestProject` 统一携带 `credentials: 'same-origin'`，保留 `ProjectRequestError` 状态码语义。
- `frontend/src/features/portal/Portal.tsx` 与 `ProjectRegistry.tsx`：
  - 公开只读示例（`/portal/finance/*`、`/portal/support/*`、`/portal/release/*`）与首页 `/` **免登录可继续浏览**（零回归）。
  - 顶栏显示当前登录态：
    - 未登录：显示清晰「登录 / 注册」入口链接至 `/login?next=<当前路径>`；
    - 已登录：显示当前用户姓名与「退出登录」按钮（点击调用 `POST /api/v1/auth/logout`，清空查询缓存并刷新状态）。
  - `ProjectRegistry`（`/portal/catalog` 等需认证项目目录）未登录时不再引导跳旧浏览器 Basic 弹窗，而是提供清晰的「前往登录工作台」按钮指向 `/login?next=...`（同时后端仍保留 `/registry-access` 兼容）。

## 4. 验收标准与自检要求

1. **后端自检（隔离 PostgreSQL）**：
   - Alembic 从空库 `upgrade head` → `downgrade 0007_issue_retests` → `upgrade head` 往返无错。
   - 新增 `backend/tests/test_auth.py` 覆盖：注册成功与重复邮箱 409、弱密码拦截 422/400、登录成功签发 HttpOnly Cookie 与错误密码 401、`/api/v1/auth/me` 已登录/未登录态、退出登录吊销会话后 Cookie 失效、新注册用户项目隔离（`/api/v1/projects` 空列表 + 越权访问返回 404）、本地操作者环境变量账号 Cookie 登录无缝读取已有项目、原有 HTTP Basic 鉴权完全向后兼容。
   - 全部后端测试（既有 + 新增）与 `ruff check` 100% 通过。
2. **契约与前端构建自检**：
   - 重新导出 `frontend/openapi.json` 并生成 `frontend/src/api/generated.ts`，`test_contract.py` 通过。
   - `frontend`：`oxlint`、`tsc --noEmit`、`vite build` 全部通过（0 error）。
3. **浏览器 E2E 实测（Playwright）**：
   - 新增 `frontend/e2e/auth.spec.ts` 覆盖：`/login` 正常登录进入 `/portal/catalog` 并展示已登录用户名 → 刷新页面会话保持 → 退出登录清空状态 → `/register` 实时强度条与左卡双向聚焦联动 → 弱密码拦截 + 登录错误密码 `Code Shake` → 模拟 `/api/v1/health` 503 断连态左右联动与重测恢复 → `1440×900` 单屏无重叠与 `390×844` 零横向溢出。
   - 既有全部 Playwright 套件（15 项）全部通过，零回归。
