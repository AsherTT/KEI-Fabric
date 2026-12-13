(() => {
  "use strict";

  const zh = {
    "description": "KEI Fabric 用同一套题评测智能体，核对回答依据，比较改动前后的表现。",
    "skip": "跳到正文",
    "homeName": "KEI Fabric 首页",
    "mainNav": "主导航",
    "login": "登录",
    "signup": "注册",
    "cxHint": "选取样本，明确判断标准。",
    "evidenceHint": "从回答追溯到引用的资料。",
    "sampleHint": "用一份财报看四类典型问题。",
    "byRole": "评测",
    "resources": "运行报告",
    "company": "使用流程",
    "cx": "整理评测集",
    "compliance": "证据复核",
    "operations": "示例题",
    "sales": "版本对比",
    "labs": "运行明细",
    "blog": "问题诊断",
    "changelog": "问题复测",
    "partners": "证据链",
    "integrations": "运行条件",
    "bookDemo": "查看示例报告",
    "languageChoice": "语言",
    "useEnglish": "切换为英文",
    "useChinese": "切换为简体中文",
    "menu": "菜单",
    "heroKicker": "KEI Fabric · 智能体评测",
    "heroTitle": "智能体改版后，",
    "heroQuestion": "表现更好了吗？",
    "heroIntro": "让两个版本回答同一组问题。哪些题改对了，",
    "heroDetail": "哪些题反而答错了，点开就能核对当时用到的资料。",
    "seeAction": "看一条回答的依据",
    "heroAlt": "协作中的项目团队",
    "casesKicker": "评测设计",
    "casesTitle": "怎样才算答对？",
    "casesIntro": "先挑一个业务里真会遇到的问题，写清预期答案、可采信的出处，以及哪些情况需要人工判断。",
    "casesTabs": "评测步骤",
    "caseCompliance": "选题",
    "caseComplianceBody": "既要有日常问题，也要收进上次出错的边界情况。另留一组题，等改完再验证。",
    "caseEffort": "定标准",
    "caseEffortBody": "问本期收入，就把金额、期间、出处拆开核对。数字答对了，也可能引错了页。",
    "caseDrivers": "看过程",
    "caseDriversBody": "沿着检索、重排和生成步骤往下看，确认模型最后读到了哪些原文。",
    "caseRevenue": "做对照",
    "caseRevenueBody": "固定题目和评分规则，先确认两个版本改了哪些条件，再比较结果。",
    "seeImpact": "看例题",
    "agentsKicker": "证据复核",
    "agentsTitle": "数字答对了，依据呢？",
    "agentsSubtitle": "两次都回答“本期收入 120 万元”，只有一次把原文交给了模型。",
    "agentsIntro": "两次检索都找到了第 2 页。第二次重排后，传给模型的内容却是空的。只看最终答案，很容易漏掉这个差别。",
    "agentOne": "先核对金额",
    "agentOneBody": "对照第 2 页的收入行，确认金额、期间和单位都一致。",
    "agentTwo": "再追踪原文",
    "agentTwoBody": "逐步核对这一段有没有被检索到、有没有通过重排、有没有进入模型输入。",
    "agentThree": "标出缺口",
    "agentThreeBody": "输入记录为空时，保留金额核对结果，把出处这一项交给人工复核。",
    "storyKicker": "示例题",
    "storyHeading": "同一份报表，四种常见错法",
    "storyBrand": "FIN-01 · 收入",
    "storyTitle": "金额正确，出处缺失",
    "storyBody": "回答写了 120 万元，复核时还需要找到支持这个数字的原文。",
    "readStory": "查看运行过程",
    "workflowKicker": "问题诊断",
    "workflowHeading": "问题出在",
    "workflowHeadingEnd": "哪一步？",
    "workflowIntro": "从原文一路看到最终回答，先找出证据在哪一步断了，再决定改哪里。",
    "flowSource": "运行步骤",
    "flowTheme": "检索未命中",
    "flowCoach": "重排后遗漏",
    "flowCompliance": "回答缺少依据",
    "learn": "检索",
    "learnBody": "目标页没有出现在检索结果里，先查索引版本和查询条件。",
    "coach": "重排",
    "coachBody": "检索到了却没交给模型，就对照筛选前后的片段和排序。",
    "qaReview": "生成",
    "qaReviewBody": "原文已经进入模型，再逐项对照回答，检查金额、单位和引用。",
    "studioHeading": "从总分看到每一道题",
    "studioIntro": "以一组 120 题的示例评测为例，看看结果分布、场景差异和待复核的问题。",
    "studioTabs": "示例报告视图",
    "collections": "结果概览",
    "collectionsBody": "104 题通过，10 题未通过，还有 6 题需要人工判断。",
    "collectionsPrompt": "还有哪些题需要跟进？",
    "medicare": "场景表现",
    "medicareBody": "每个场景各有 24 题。出处核对的通过数最低，值得先查。",
    "medicarePrompt": "哪个场景最容易出错？",
    "bpo": "版本对照",
    "bpoBody": "把基线和两个候选版本放在一起看。除了新答对的题，也要看哪些题退步了。",
    "bpoPrompt": "改完后，有哪些题退步了？",
    "qa": "人工复核",
    "qaBody": "6 题的证据还不够。先看 FIN-01，核对第 2 页的收入原文。",
    "qaPrompt": "先查哪一条证据？",
    "checked": "题目数",
    "flagged": "未通过",
    "highest": "待复核",
    "disclosures": "场景数",
    "below": "通过",
    "programs": "版本数",
    "scored": "每版题数",
    "atRisk": "B 版退步",
    "agentsScored": "待复核",
    "coaching": "缺少出处",
    "sessions": "其他缺口",
    "studioDemo": "核对示例证据",
    "exampleRequest": "提问",
    "exampleData": "示例数据",
    "integrationsHeading": "两次运行，改了什么？",
    "integrationsIntro": "模型、提示词和文档版本都会影响结果。先把两次运行的条件摆在一起，再判断分数为什么变了。",
    "pauseIntegrationMotion": "暂停滚动",
    "securityKicker": "问题复测",
    "securityHeading": "把出过错的题留下来",
    "securityIntro": "修复后，用原题再跑一次，核对之前缺失的证据。经审核后，把有代表性的题收入下一版评测集。",
    "dataProtection": "保留原始记录",
    "dataProtectionBody": "把当时的回答、判定规则和原文片段放在一起。",
    "accessControl": "复核改动",
    "accessControlBody": "确认旧问题是否解决，也查看新增的失败项。",
    "resilience": "更新评测集",
    "resilienceBody": "审核候选题，确定哪些值得长期回归。",
    "closingKicker": "KEI Fabric",
    "closingTitle": "用同一组题，",
    "closingTitleEnd": "看清改动的效果。",
    "closingIntro": "从一条回答开始，核对数字背后的原文。",
    "requestClosingDemo": "查看 FIN-01",
    "footerIntro": "智能体评测与回归测试",
    "backTop": "回到顶部",
    "playDemo": "运行证据 · FIN-01",
    "closeDemo": "关闭证据",
    "demoAudio": "示例记录 · 未执行真实任务",
    "demoHeading": "本期收入是多少？",
    "demoLead": "两次都答了 120 万元。看看模型各自读到了什么。",
    "demoA": "运行 A · 有原文",
    "demoB": "运行 B · 待复核",
    "demoAInfo": "第 2 页收入片段排在首位，进入模型上下文。",
    "demoBInfo": "检索找到了同一片段，但重排结果为空，模型输入里也没有这段原文。",
    "reportKicker": "示例报告",
    "sampleNote": "评测示例数据",
};

  const root = document.documentElement;
  const header = document.querySelector(".site-header");
  const readingSections = [...document.querySelectorAll("main > section[id], footer[id]")];
  const languageButtons = [...document.querySelectorAll("[data-lang]")];
  const localizable = [
    ["copy", null], ["label", "aria-label"], ["alt", "alt"], ["description", "content"],
  ].flatMap(([name, attribute]) => [...document.querySelectorAll(`[data-${name}]`)].map((element) => ({
    element,
    attribute,
    key: element.dataset[name],
    english: attribute ? element.getAttribute(attribute) : element.textContent,
  })));
  const storageKey = "hear.prototype.locale";
  const englishTitle = document.title;
  let language = "en";

  function readLanguage() {
    const requested = new URL(location.href).searchParams.get("lang");
    if (requested === "zh" || requested === "en") return requested;
    try {
      return localStorage.getItem(storageKey) === "zh" ? "zh" : "en";
    } catch {
      return "en";
    }
  }

  function emit(target, name, detail) {
    target.dispatchEvent(new CustomEvent(name, { bubbles: true, detail }));
  }

  function setLanguage(next, remember = false) {
    const readLine = header.getBoundingClientRect().bottom + Math.min(90, innerHeight * .16);
    const current = remember ? readingSections.find((section) => {
      const rect = section.getBoundingClientRect();
      return rect.top <= readLine && rect.bottom > readLine;
    }) : null;
    const before = current?.getBoundingClientRect().top;
    language = next;
    root.lang = language === "zh" ? "zh-CN" : "en";
    root.dataset.locale = language;
    const access = "../login/index.html?lang=" + language;
    document.querySelector(".header-sign-in").href = access;
    document.querySelector(".header-demo").href = access + "&mode=register";
    document.title = language === "zh" ? "KEI Fabric · 智能体评测" : englishTitle;

    for (const { element, attribute, key, english } of localizable) {
      const value = language === "zh" ? (zh[key] ?? english) : english;
      if (attribute) element.setAttribute(attribute, value);
      else element.textContent = value;
    }
    for (const button of languageButtons) {
      button.setAttribute("aria-pressed", String(button.dataset.lang === language));
    }
    if (remember) {
      const url = new URL(location.href);
      url.searchParams.set("lang", language);
      if (current && (url.hash || current.id !== "hero")) url.hash = current.id;
      history.replaceState(history.state, "", url);
      try { localStorage.setItem(storageKey, language); } catch { /* The URL retains the selection. */ }
    }
    if (current) {
      requestAnimationFrame(() => window.scrollBy({ top: current.getBoundingClientRect().top - before, behavior: "instant" }));
    }
    emit(document, "hear:locale", { lang: root.lang, locale: root.lang, language });
  }

  for (const button of languageButtons) {
    button.addEventListener("click", () => {
      if (language !== button.dataset.lang) setLanguage(button.dataset.lang, true);
    });
    button.addEventListener("keydown", event => {
      const direction = {ArrowLeft: 0, Home: 0, ArrowRight: 1, End: 1}[event.key];
      if (direction === undefined) return;
      event.preventDefault();
      languageButtons[direction].focus();
      languageButtons[direction].click();
    });
  }
  window.addEventListener("popstate", () => {
    const selected = readLanguage();
    if (selected !== language) setLanguage(selected);
  });
  setLanguage(readLanguage());

  const nav = document.getElementById("site-nav");
  const mobileMenu = document.querySelector(".mobile-menu");
  const mobile = matchMedia("(max-width: 1020px)");
  let selectedGroup = null;

  const triggers = [...nav.querySelectorAll(".nav-trigger")];
  // Two groups can point to the same chapter. Retain the entry the reader used.
  const chapterLinks = [...nav.querySelectorAll(".nav-panel a")];
  let preferredLink, currentLink, pendingFrame;
  function updateHeader() {
    pendingFrame = 0;
    const scrolled = scrollY > 12;
    if (header.hasAttribute("data-scrolled") !== scrolled) header.toggleAttribute("data-scrolled", scrolled);
    const line = header.offsetHeight + Math.min(96, innerHeight * .16);
    const section = scrolled && readingSections.find(section => {
      const rect = section.getBoundingClientRect();
      return rect.top <= line && line < rect.bottom;
    });
    const hash = section ? "#" + section.id : "";
    const link = preferredLink?.hash === hash ? preferredLink : chapterLinks.find(item => item.hash === hash);
    if (currentLink === link) return;
    currentLink?.removeAttribute("aria-current");
    currentLink?.closest(".nav-group").removeAttribute("data-current");
    currentLink = link;
    link?.setAttribute("aria-current", "location");
    link?.closest(".nav-group").setAttribute("data-current", "");
  }
  function scheduleHeader() {
    if (!pendingFrame) pendingFrame = requestAnimationFrame(updateHeader);
  }
  for (const event of ["scroll", "resize", "pageshow", "hashchange", "load"]) {
    window.addEventListener(event, scheduleHeader, { passive: true });
  }
  document.addEventListener("hear:locale", scheduleHeader);
  updateHeader();

  let closeTimer;
  let hovered = false;
  function setGroup(next = null, fromHover = false) {
    clearTimeout(closeTimer);
    hovered = fromHover;
    if (next === selectedGroup) return;
    if (selectedGroup) {
      selectedGroup.setAttribute("aria-expanded", "false");
      document.getElementById(selectedGroup.getAttribute("aria-controls")).hidden = true;
    }
    selectedGroup = next;
    if (selectedGroup) {
      selectedGroup.setAttribute("aria-expanded", "true");
      document.getElementById(selectedGroup.getAttribute("aria-controls")).hidden = false;
    }
  }

  function setMenu(open) {
    header.dataset.menuOpen = String(open);
    mobileMenu.setAttribute("aria-expanded", String(open));
    if (!open) setGroup();
  }

  for (const trigger of triggers) {
    const group = trigger.parentElement;
    group.addEventListener("pointerenter", event => {
      clearTimeout(closeTimer);
      if (mobile.matches || event.pointerType !== "mouse" || nav.querySelector(".nav-panel:focus-within")) return;
      if (trigger !== selectedGroup) setGroup(trigger, true);
    });
    group.addEventListener("pointerleave", event => {
      if (mobile.matches || event.pointerType !== "mouse" || selectedGroup !== trigger) return;
      closeTimer = setTimeout(() => {
        if (!group.querySelector(".nav-panel:focus-within")) setGroup();
      }, 180);
    });
  }
  nav.addEventListener("keydown", event => {
    const trigger = event.target.closest(".nav-group")?.querySelector(".nav-trigger");
    if (!trigger) return;
    const links = [...trigger.parentElement.querySelectorAll("a")];
    const {key} = event;
    if (key === "ArrowDown" || key === "ArrowUp") {
      event.preventDefault();
      setGroup(trigger);
      const position = links.indexOf(event.target);
      const index = key === "ArrowDown" ? position + 1 : position < 0 ? -1 : position - 1;
      links.at(index % links.length).focus();
    } else if (!mobile.matches && (key === "ArrowLeft" || key === "ArrowRight")) {
      event.preventDefault();
      const index = triggers.indexOf(trigger) + (key === "ArrowLeft" ? -1 : 1);
      const next = triggers.at(index % triggers.length);
      if (selectedGroup) setGroup(next);
      next.focus();
    }
  });
  document.addEventListener("focusin", event => {
    if (!nav.contains(event.target) && event.target !== mobileMenu) setMenu(false);
    else if (selectedGroup && !selectedGroup.parentElement.contains(event.target)) setGroup();
  });
  mobileMenu.addEventListener("click", event => {
    const open = header.dataset.menuOpen !== "true";
    setMenu(open);
    if (open && event.detail === 0) triggers[0].focus();
  });
  mobile.addEventListener("change", () => {
    if (mobile.matches && nav.contains(document.activeElement)) mobileMenu.focus();
    setMenu(false);
  });
  nav.addEventListener("click", (event) => {
    const group = event.target.closest(".nav-trigger");
    if (group) setGroup(selectedGroup === group && !hovered ? null : group);
    const link = event.target.closest("a");
    if (link) {
      preferredLink = link.closest(".nav-panel") ? link : null;
      setMenu(false);
      scheduleHeader();
    }
  });
  document.addEventListener("pointerdown", (event) => {
    if (!nav.contains(event.target) && !mobileMenu.contains(event.target)) setMenu(false);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || document.getElementById("demo-dialog").open) return;
    if (selectedGroup) {
      const trigger = selectedGroup;
      setGroup();
      trigger.focus();
    } else if (header.dataset.menuOpen === "true") {
      setMenu(false);
      mobileMenu.focus();
    }
  });

  const dialog = document.getElementById("demo-dialog");

  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let smoothScroll;
  function matchScrollPreference() {
    smoothScroll?.destroy();
    smoothScroll = undefined;
    if (!reduced.matches && window.Lenis) {
      smoothScroll = new Lenis({
        autoRaf: true, lerp: .135, syncTouch: false,
        prevent: node => node.closest?.('dialog, .nav-panel, .mobile-actions')
      });
    }
  }
  matchScrollPreference();
  reduced.addEventListener('change', matchScrollPreference);
  // Leave keyboard, anchor and menu navigation at the browser's actual position.
  function stopGlide() {
    if (smoothScroll?.isScrolling) smoothScroll.scrollTo(scrollY, { immediate: true, force: true });
  }
  document.addEventListener('keydown', stopGlide, true);
  document.addEventListener('pointerdown', stopGlide, true);
  window.addEventListener('hashchange', stopGlide);
  const previews = [...document.querySelectorAll("[data-preview]")];
  const inView = new Set();
  let launcher = null;

  function syncPreviews() {
    for (const media of previews) {
      if (inView.has(media) && !document.hidden && !dialog.open && !reduced.matches && !media.closest("[hidden]")) {
        media.play().catch(() => {});
      } else {
        media.pause();
      }
    }
  }

  const visibility = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) inView.add(entry.target);
      else inView.delete(entry.target);
    }
    syncPreviews();
  }, { threshold: .15 });
  for (const preview of previews) visibility.observe(preview);
  document.addEventListener("visibilitychange", syncPreviews);
  reduced.addEventListener("change", syncPreviews);

  for (const switcher of document.querySelectorAll("[data-tabset]")) {
    const tablist = switcher.querySelector("[role=tablist]");
    const tabs = [...tablist.querySelectorAll("[role=tab]")];
    const panels = [...switcher.querySelectorAll("[data-panel]")];

    function select(index) {
      for (const [position, tab] of tabs.entries()) {
        const current = position === index;
        tab.setAttribute("aria-selected", String(current));
        tab.tabIndex = current ? 0 : -1;
        panels[position].hidden = !current;
      }
      syncPreviews();
      emit(switcher, "hear:tab", { group: switcher.dataset.tabset, index, id: panels[index].id });
    }

    tablist.addEventListener("click", (event) => {
      const tab = event.target.closest("[role=tab]");
      if (tab) select(Number(tab.dataset.index));
    });
    tablist.addEventListener("keydown", (event) => {
      const at = tabs.indexOf(event.target);
      if (at < 0) return;
      const choice = {
        ArrowLeft: (at + tabs.length - 1) % tabs.length,
        ArrowRight: (at + 1) % tabs.length,
        Home: 0,
        End: tabs.length - 1,
      }[event.key];
      if (!Number.isInteger(choice)) return;
      event.preventDefault();
      select(choice);
      tabs[choice].focus();
    });
  }

  for (const button of document.querySelectorAll("[data-open-demo]")) {
    button.addEventListener("click", () => {
      launcher = button;
      dialog.showModal();
      syncPreviews();

    });
  }
  function closeDemo() {

    dialog.close();
  }

  dialog.querySelector("[data-close-demo]").addEventListener("click", closeDemo);

  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) closeDemo();
  });
  dialog.addEventListener("close", () => {

    syncPreviews();
    launcher?.focus();
  });
})();
