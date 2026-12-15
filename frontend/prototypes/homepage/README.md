# KEI Fabric 双语首页原型

在仓库根目录运行 `python -m http.server 8080 --bind 127.0.0.1 --directory frontend/prototypes`，打开[中文](http://127.0.0.1:8080/homepage/index.html?lang=zh)或[英文](http://127.0.0.1:8080/homepage/index.html?lang=en)。页面使用只读示例数据，无需后端。右侧登录与注册入口保留语言选择，连接同级 [登录注册原型](../login/README.md)。请从两个目录的共同上级启动服务。

## 评测插画

[home/evaluation](home/evaluation/) 按场景保存同名 PNG 原画、MP4 短片和 GIF 导出件。页面播放 MP4，减少动态时显示 PNG。GIF 只供单独取用。替换素材时同步更新三种格式。

| 位置 | 文件名 | 画面 |
| --- | --- | --- |
| 首屏轮播 | compare、evidence、retest | 版本对照、证据复核、复测结果 |
| 评测设计 | select、criteria、trace、versions | 选题、定标准、看过程、做对照 |
| 财务例题 | citation、period、unit、consolidation | 出处、期间、单位、跨表核对 |
| 问题复测 | regression | 复测归档 |

原画由 ImageGen 绘制。[animate.js](home/evaluation/animate.js) 保存局部动效绘制逻辑。`getScene(index, img, ctx, width, height)` 返回逐帧绘制函数，输入一轮中的进度（0 至 1，不含 1）。首屏依次对应 0、10、11，评测设计对应 1–4，财务例题对应 5–8，复测归档对应 9。每段 5 秒，MP4 为 24 帧/秒，GIF 为 12 帧/秒。网页运行时由 [hear-motion.js](hear-motion.js) 控制播放和滚动。

## 依赖与来源

- [Manrope](assets/Manrope-OFL.txt) 和 [Noto Sans SC 字体子集](assets/Noto-Sans-SC-OFL.txt) 随附 OFL 文本。首页、登录注册及工作区共用 [Manrope 与 HearHan](assets/typography.css)，见[界面规范](../../../docs/design/README.md)。`hear-han-4.woff2` 为同源 Noto Sans SC 可变字重补字，按页面文案从 [Google Fonts](https://fonts.google.com/noto/specimen/Noto+Sans+SC) 取得。工作区子集仍保存在同级 workspace 目录，分发三页时保留原有相对目录。hear-han-3.woff2 由 [Google Fonts 的 Noto Sans SC](https://fonts.google.com/noto/specimen/Noto+Sans+SC) 补齐 35 个汉字，字重范围 300–700，字体资源随原型本地加载。归档版统一用 Manrope 代替预览中的 Byrd。
- [Lenis 1.3.30](assets/Lenis-LICENSE.txt) 用于平滑滚动，随附 MIT 许可。
- [收尾星球](home/door-paint/field.png) 为独立生成的纸绘地貌。星点、三道轨迹和投影前后关系由 hear-motion.js 随滚动绘制。减少动态模式直接显示完整构图。

## 顶部导航

沿用 [Hear](https://www.hear.ai/) 的分组和首组说明结构，参考 [Radix Navigation Menu](https://www.radix-ui.com/primitives/docs/components/navigation-menu) 的交互方式，按本页已有 HTML 与 JavaScript 独立实现。未复制外站代码或图标。桌面悬停或点击切换，指针移出后短暂延迟关闭，方向键切组或在组内移动，Esc 退回触发按钮。窄屏用菜单按钮与折叠列表。右侧使用文本登录链接与注册主按钮，财报示例仍可从运行报告和页脚打开。

首页顶栏在顶部默认使用暖石白。展开导航或下滚超过 12px 时改为石墨底，深底用浅靛波浪线指示当前分组，浮层保持纸白。回到顶部且菜单关闭时恢复浅色。减少动态时直接切换颜色。

## 账号入口与示例题切换

- 参考 [shadcn Button](https://ui.shadcn.com/docs/components/radix/button) 的链接与主按钮层级。登录和注册均使用可直接打开的原生链接，后者带 mode=register。窄屏保留两个入口，最窄档使用品牌图标。
- 参考 [HeroUI Tabs](https://heroui.com/en/docs/react/components/tabs) 的选中指示器和 [HeroUI Button](https://heroui.com/en/docs/react/components/button) 的按压状态。示例题沿用原有键盘与面板逻辑，选中底色随四个选项滑动，英文窄屏为两行，减少动态时直接切换。组件仅参考交互，自行编写样式，未引入外站代码或依赖。
