# KEI Fabric 登录与注册交互原型

[登录](http://127.0.0.1:8080/login/) · [注册](http://127.0.0.1:8080/login/?mode=register) · [注册首次提交模拟断线](http://127.0.0.1:8080/login/?mode=register&state=offline) · [英文](http://127.0.0.1:8080/login/?lang=en)

可以直接打开 index.html。要与首页联看，在仓库根目录运行以下命令。

    python -B -m http.server 8080 --bind 127.0.0.1 --directory frontend/prototypes

只输入虚构信息，例如林然、demo@example.com、Sample2026。登录也可填本地账号 demo。本页仅检查输入并演示流程，未调用产品 API，不会创建账号、验证真实身份或持久保存密码。模拟断线页在首次通过校验时显示失败，再次提交可完成演示。

## 对照及交互

保留首页配色、字体、双语切换、免登录财报示例和已确认的《回答对照》原画。登录区按视口中心定位，背景独立虚化 2.5px。窄屏下插画排在表单下方，短屏可向下滚动。姓名 2 至 80 字，工作邮箱按现有 AuthPage 规则检查。密码至少 10 位，并包含大写字母、数字、特殊符号中的至少两类。分段提示显示各项达成情况。

| 参考 | 采用及调整 |
| --- | --- |
| [BoardUI Auth Card](https://www.boardui.com/components/auth-card) · [shadcn Login](https://ui.shadcn.com/blocks/login) · [GitHub](https://github.com/shadcn-ui/ui) | 单列常驻标签、同页登录和注册切换。共用字段平移，新字段淡入，保留邮箱并清空密码。无需社交登录。 |
| [HeroUI InputGroup](https://heroui.com/en/docs/react/components/input-group) · [Bencho Password reveal](https://bencho.dev/blocks/pass-reveal) | 输入组焦点环、显隐按钮按压反馈，立即切换并保留光标或选区。 |
| [Bencho Password strength](https://bencho.dev/blocks/password-strength) | 四项规则分别点亮，配勾选和剩余条件提示，严格按本项目注册规则判定。 |
| [Bencho Form error](https://bencho.dev/blocks/form-error) | 错误贴近字段，提交后聚焦首错并轻微横向提示。修正后逐项清除，减少动态偏好下关闭动画。 |

以上仅作为组件结构和行为参考。复用本地原型的 HTML、CSS 与 JavaScript，未引入外站源码或付费资源。插画来自本轮用户确认的原图。随附首页的字体和 Lenis 许可位于 ../homepage/assets。原型与产品代码隔离，浏览器自检不代表正式验收。
