# KEI Fabric 首页主参考原站筛选

2026 年 11 月 24 日。当前选择对象是现行原站的整体体验。品牌视觉方案待选，首页仍仅展示用途和固定示例，真实任务输入保留在 Portal。

**优先看 Osmo。** 它把有动感的入口、产品说明和真正的工作界面编成一段连续叙事。另留两个风格立场明确的候选，Studio Size 看字体与剪辑，monopo london 看渐变与指针。建议先挑一个主站，以便后续还原同一套构图和运动规律。

## 三个入围原站

| 主参考候选 | 桌面从首屏往下看 | 导航、移动端与适用性 |
|---|---|---|
| **A · Osmo** | 浅背景、大字和弧形排列的资源卡片定下构图。向下滚，倾斜卡片向画幅边缘退去，说明与 Showreel 接上，随后看到 The Vault 产品界面。后半部由疏朗说明切到深色会员区，页脚放大字标。主要动感来自构图变化和章节衔接。 | 顶部中央保留紧凑导航。390px 下标题换行，仍保留资源卡与章节顺序，点 Menu 能打开产品入口。适合作为从“展示一个错题”走到“实际工作台能查什么”的首页母版。若选它，需要为示例、证据和工作界面准备真实可读的内容。[原站](https://www.osmo.supply/) · [Awwwards 收录](https://www.awwwards.com/sites/osmo) · [原站滚动实录](<E:/Codex存储/KEI-Fabric-design/original-sites-01/原站滚动实录/osmo.gif>) |
| **B · Studio Size** | 黑底、紧排白字，首屏末词轮换，下方是大面积动态作品。滚动依次进入 Featured Work 项目网格、大字号宣言和 Services 列表；服务段用亮暗字与影像配合。空间节奏来自内容密度、字号和画幅的切换。 | 桌面导航在首屏顶部。手机用菜单入口，可打开 Portfolio、About、Labs 等，作品下方保留清晰的 Showreel 控件。适合偏好黑白、速度感、编辑排版的人。若 KEI 图片很少，需要靠运行过程或逐题对照本身支撑这些大画幅。[原站](https://studio-size.com/) · [Awwwards 收录](https://www.awwwards.com/sites/studio-size) · [原站滚动实录](<E:/Codex存储/KEI-Fabric-design/original-sites-01/原站滚动实录/size.gif>) |
| **C · monopo london** | 首屏以黑底流动色场包住居中的短句，指针经过文字时，圆形局部区域显出另一种语言。向下滚到 Recent Work，项目画面居中出现，周围色场换色；继续滚到黑色联系页收尾。这里要分别看持续的环境动效、指针反馈、滚动换段。 | 手机保留渐变、标题和逐项目浏览，首屏无需桌面指针也可读。适合想让首页有更强先锋感和沉浸感的人。长时间读日志、数字和证据的 Portal 需要更安静的内容区。[原站](https://monopo.london/) · [Awwwards 收录](https://www.awwwards.com/sites/monopo-london) · [官方归档的指针交互](https://www.awwwards.com/inspiration/monopo-london-mouse-interaction) · [原站滚动实录](<E:/Codex存储/KEI-Fabric-design/original-sites-01/原站滚动实录/monopo.gif>) |

## 其他看过的样本

- **Lenis** 的黑粉字形揭幕、长滚动和层叠画面有很强的辨识度。它适合单独研究滚轮手感；若采用整站作为骨架，首页走到任务入口的距离会比较长。[原站](https://lenis.dev/) · [Awwwards](https://www.awwwards.com/sites/lenis-2) · [开源滚动库](https://github.com/darkroomengineering/lenis)
- **Jitter** 的浅色排版、模板带和产品演示适合说明软件能力，现行首页更接近常见软件产品页。**Fluid Glass** 的滚动遮罩切幕值得精看，视觉效果高度依赖建筑项目摄影。[Jitter](https://jitter.video/) · [Jitter 收录](https://www.awwwards.com/sites/jitter) · [Fluid Glass](https://fluid.glass/) · [滚动遮罩归档](https://www.awwwards.com/inspiration/wipe-transition-on-scroll-fluid-glass)
- **Exo Ape** 靠全幅影像与大字连接章节，移植到本产品对影像素材要求较高。**Exat** 的字形试验和强色排版更适合单一字体展示。[Exo Ape](https://www.exoape.com/) · [Exo Ape 收录](https://www.awwwards.com/sites/exo-ape) · [Exat](https://exat.hottype.co/) · [Exat 收录](https://www.awwwards.com/sites/exat-typeface)
- 核对入围站点时同时检查 Awwwards 归档和 Visit Site 当前目标。例如 Opal Tadpole 的归档入口如今跳到新官网，不能据此重现当年的完整页面。[Opal 归档](https://www.awwwards.com/sites/opal-tadpole)

## 核查边界和选择后的步骤

在 Edge 上分别检查了入围原站的 1440px 桌面与 390px 触摸视口，从首屏滚到后续章节，对照原站与作品归档。滚动短录是实际浏览器画面，各约 8 秒，覆盖开场和向下滚动的片段。滚动、鼠标、视频自播与页面入场可能同时发生；未把没有独立验证的效果归因为某个具体动画库。Awwwards 是作品收录平台，页面公开可看与代码、素材的许可是两件事。

用户选定一个主站后，先拆原站的首屏比例、字体层级、导航状态、滚动起止点、停驻和退场方式、渐变触发及窄屏降级，再用已有设计技能制作同一段可滚动的 KEI 原型，用录屏并排比较。此次产物只用于选站。
