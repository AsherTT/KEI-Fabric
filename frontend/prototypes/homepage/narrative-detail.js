(() => {
  "use strict";

  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const agentTrack = document.querySelector("[data-agent-track]");
  const agentStage = agentTrack?.querySelector(".agent-sticky");
  const agentCopy = [...(agentTrack?.querySelectorAll("[data-agent-copy]") ?? [])];
  const flow = document.querySelector("[data-hear-narrative='workflow']");
  const canvas = flow?.querySelector("[data-narrative-flow]");
  const context = canvas?.getContext("2d");
  const targets = [...(flow?.querySelectorAll("[data-flow-target]") ?? [])];
  const integrations = document.querySelector("[data-hear-narrative='integrations']");
  const laneHost = integrations?.querySelector(".narrative-lanes");
  const laneToggle = integrations?.querySelector(".narrative-toggle");

  const clamp = (value) => Math.max(0, Math.min(1, value));
  let words = [];
  let frame = 0;
  let flowVisible = false;
  let canvasWidth = 0;
  let canvasHeight = 0;
  let flowClock = 0;
  let lastFrame = 0;
  let activeBranch = null;

  function buildAgentWords() {
    delete agentTrack.dataset.agentProgress;
    words = [];
    const locale = document.documentElement.lang;
    const segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(locale, { granularity: "word" }) : null;
    for (const element of agentCopy) {
      const text = element.textContent;
      const segments = segmenter
        ? [...segmenter.segment(text)].map(({ segment, isWordLike }) => [segment, isWordLike])
        : (text.match(locale.startsWith("zh") ? /\p{Script=Han}{1,2}|[^\p{Script=Han}\s]+|\s+/gu : /\S+|\s+/g) ?? []).map((segment) => [segment, /[\p{L}\p{N}]/u.test(segment)]);
      const fragment = document.createDocumentFragment();
      for (const [segment, wordLike] of segments) {
        if (!wordLike) {
          fragment.append(segment);
          continue;
        }
        const span = document.createElement("span");
        span.className = "narrative-word";
        span.textContent = segment;
        words.push(span);
        fragment.append(span);
      }
      element.replaceChildren(fragment);
    }
  }

  function paintAgents() {
    if (!agentTrack || !agentStage) return;
    const distance = Math.max(1, agentTrack.offsetHeight - agentStage.offsetHeight);
    const top = Number.parseFloat(getComputedStyle(agentStage).top) || 0;
    const progress = reduced.matches ? 1 : clamp((top - agentTrack.getBoundingClientRect().top) / distance);
    const staticView = reduced.matches || innerHeight <= 600;
    const reading = staticView ? 1 : clamp((progress - .035) / .625);
    const phase = progress.toFixed(4);
    if (agentTrack.dataset.agentProgress === phase && agentTrack.dataset.static === String(staticView)) return;
    agentTrack.dataset.agentProgress = phase;
    agentTrack.dataset.static = String(staticView);
    // Once the last word lights up, CSS finishes the entrance even if scrolling stops.
    agentTrack.toggleAttribute('data-reading', reading < 1);
    for (const [index, word] of words.entries()) {
      const light = clamp((reading * (words.length + 3) - index) / 4).toFixed(3);
      if (word.style.getPropertyValue("--word-light") !== light) word.style.setProperty("--word-light", light);
    }
  }

  function fitCanvas() {
    if (!canvas || !context || !flow) return;
    canvasWidth = flow.clientWidth;
    canvasHeight = flow.clientHeight;
    const scale = Math.min(devicePixelRatio || 1, 2);
    const width = Math.round(canvasWidth * scale);
    const height = Math.round(canvasHeight * scale);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    context.setTransform(scale, 0, 0, scale, 0, 0);
  }

  function path(start, first, second, end) {
    context.beginPath();
    context.moveTo(...start);
    context.bezierCurveTo(...first, ...second, ...end);
    context.stroke();
  }

  function pointOnCurve(start, first, second, end, t) {
    const a = 1 - t;
    return start.map((value, axis) => a ** 3 * value + 3 * a ** 2 * t * first[axis] + 3 * a * t ** 2 * second[axis] + t ** 3 * end[axis]);
  }

  function dot(x, y, radius, color) {
    context.beginPath();
    context.fillStyle = color;
    context.arc(x, y, radius, 0, 2 * Math.PI);
    context.fill();
  }

  function paintFlow() {
    if (!context || !flow || !canvasWidth || !canvasHeight) return;
    const w = canvasWidth;
    const h = canvasHeight;
    const x0 = w * .035;
    const gate = w * .397;
    const join = [w * .53, h * .5];
    const endX = w * .698;
    const levels = [.40, .50, .60].map((level) => level * h);
    const endpoints = [.20, .50, .80].map((level) => [endX, level * h]);
    const view = flow.getBoundingClientRect();
    const scrollPhase = clamp((innerHeight * .84 - view.top) / (view.height + innerHeight * .44));
    const phase = reduced.matches ? 0 : flowClock / 4400 + scrollPhase * 2;
    const branch = Math.floor(phase) % 3;
    const dotPhase = clamp((phase % 1 - .06) / .84);
    const radius = w < 560 ? 2 : 3;

    context.clearRect(0, 0, w, h);
    context.strokeStyle = "#89948a";
    context.lineWidth = 1;
    context.setLineDash([4, 5]);
    context.beginPath();
    context.moveTo(gate, h * .26);
    context.lineTo(gate, h * .74);
    context.stroke();
    context.setLineDash([]);

    for (const [row, y] of levels.entries()) {
      context.strokeStyle = "#bec2cc";
      path([x0, y], [gate * .64, y], [gate * .8, y], [gate, y]);
      path([gate, y], [gate + w * .055, y], [join[0] - w * .04, join[1]], join);
      for (let index = 0; index < 7; index += 1) {
        const t = (index * .147 + row * .092 + flowClock * .000158) % 1;
        dot(x0 + (gate - x0) * t, y, radius, t < .10 ? "#67766a83" : "#30323a");
      }
    }

    for (const [index, endpoint] of endpoints.entries()) {
      const first = [join[0] + w * .031, join[1]];
      const second = [endX - w * .046, endpoint[1]];
      const active = index === branch && !reduced.matches;
      context.strokeStyle = active ? "#44558b" : "#868d9b";
      context.lineWidth = active ? 1.45 : 1;
      path(join, first, second, endpoint);
      context.beginPath();
      context.arc(...endpoint, radius + 2, 0, 2 * Math.PI);
      context.stroke();
      if (active) {
        const [x, y] = pointOnCurve(join, first, second, endpoint, dotPhase * dotPhase * (3 - 2 * dotPhase));
        dot(x, y, radius * 3.1, "#a32f4035");
        dot(x, y, radius + 1, "#a32f40");
      }
    }
    const selected = reduced.matches ? -1 : branch;
    if (selected !== activeBranch) {
      activeBranch = selected;
      flow.dataset.flowBranch = String(selected);
      for (const [index, target] of targets.entries()) target.dataset.active = String(index === selected);
    }
  }

  const conditions = [
    [
      ["Test suite", "评测集"],
      ["Case version", "题目版本"],
      ["Scenario version", "场景版本"],
      ["Sample source", "样本来源"],
      ["Source revision", "资料版本"],
      ["Reference answer", "参考答案"],
      ["Required action", "必要动作"],
      ["Expected output", "预期输出"],
      ["Scoring rules", "评分规则"],
      ["Acceptance threshold", "通过阈值"],
      ["Holdout set", "留出验证集"],
      ["Baseline cases", "基线题目"],
      ["Negative controls", "反例对照"],
      ["Review samples", "复核样本"],
      ["Candidate cases", "候选题"],
    ],
    [
      ["Agent version", "智能体版本"],
      ["Model version", "模型版本"],
      ["Prompt version", "提示词版本"],
      ["Input data", "输入数据"],
      ["Tool access", "工具权限"],
      ["Run identity", "执行身份"],
      ["Run budget", "运行预算"],
      ["Execution environment", "执行环境"],
      ["Retrieval results", "检索结果"],
      ["Reranking", "重排结果"],
      ["Model context", "模型上下文"],
      ["Tool calls", "工具调用"],
      ["Retry attempts", "重试记录"],
      ["Run duration", "运行耗时"],
      ["Cost source", "费用来源"],
    ],
    [
      ["Source passage", "原文片段"],
      ["Page reference", "引用页码"],
      ["Reporting period", "报告期间"],
      ["Currency unit", "金额单位"],
      ["Source coverage", "证据覆盖"],
      ["Final answer", "最终回答"],
      ["Step trace", "步骤轨迹"],
      ["Missing evidence", "证据缺口"],
      ["Access scope", "访问范围"],
      ["Human annotation", "人工标注"],
      ["Rule version", "规则版本"],
      ["Failure reason", "失败原因"],
      ["Review decision", "复核结论"],
      ["Scoring criteria", "判定条件"],
      ["Evidence digest", "证据摘要"],
    ],
    [
      ["Baseline run", "基线运行"],
      ["Candidate version", "候选版本"],
      ["Allowed changes", "允许变更项"],
      ["Condition mismatch", "条件差异"],
      ["Paired cases", "配对题目"],
      ["Pass count", "通过数"],
      ["Failed cases", "未通过题"],
      ["Pending review", "待复核题"],
      ["New regressions", "新增退步"],
      ["Resolved cases", "已修复题"],
      ["Unscored cases", "缺测题目"],
      ["Score change", "得分变化"],
      ["Retest outcome", "复测结果"],
      ["Cost delta", "费用差异"],
      ["Adoption decision", "采用决定"],
    ],
  ];

  function buildLanes() {
    const column = document.documentElement.lang.startsWith('zh') ? 1 : 0;
    const list = integrations.querySelector('.integration-platforms');
    const labels = document.createDocumentFragment();
    const tracks = document.createDocumentFragment();
    for (const [row, terms] of conditions.entries()) {
      const viewport = document.createElement('div');
      viewport.className = 'narrative-lane-window';
      const track = document.createElement('div');
      track.className = 'narrative-lane';
      track.style.setProperty('--route-duration', [48, 56, 53, 50][row] + 's');
      track.style.setProperty('--route-delay', [-7, -13, -3, -19][row] + 's');
      const group = document.createElement('div');
      group.className = 'narrative-lane-group';
      for (const term of terms) {
        const item = document.createElement('li');
        item.textContent = term[column];
        labels.append(item);
        const pill = document.createElement('span');
        pill.className = 'narrative-platform';
        pill.textContent = term[column];
        group.append(pill);
      }
      track.append(group, group.cloneNode(true));
      viewport.append(track);
      tracks.append(viewport);
    }
    list.replaceChildren(labels);
    laneHost.replaceChildren(tracks);
    integrations.dataset.narrativeEnhanced = 'true';
  }

  function toggleLanes() {
      const paused = laneToggle.getAttribute("aria-pressed") !== "true";
      laneToggle.setAttribute("aria-pressed", String(paused));
      integrations.dataset.narrativePaused = String(paused);
      labelLanes();
  }

  function labelLanes() {
    const zh = document.documentElement.lang.startsWith('zh');
    const paused = laneToggle.getAttribute('aria-pressed') === 'true';
    laneToggle.textContent = zh ? (paused ? '继续滚动' : '暂停滚动') : (paused ? 'Resume' : 'Pause');
  }
  laneToggle.addEventListener('click',toggleLanes);

  function schedule() {
    if (!frame) frame = requestAnimationFrame(update);
  }

  function update(time) {
    frame = 0;
    if (flowVisible && lastFrame && !reduced.matches) flowClock += Math.min(50, time - lastFrame);
    lastFrame = flowVisible ? time : 0;
    paintAgents();
    paintFlow();
    if (flowVisible && !reduced.matches && !document.hidden) schedule();
  }

  const visibility = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.target === flow) {
        flowVisible = entry.isIntersecting;
        if (!flowVisible) lastFrame = 0;
      } else if (entry.target === integrations) {
        integrations.dataset.narrativeVisible = String(entry.isIntersecting);
      }
    }
    schedule();
  });

  if (flow && context) {
    fitCanvas();
    const size = new ResizeObserver(() => { fitCanvas(); schedule(); });
    size.observe(flow);
    visibility.observe(flow);
  }
  buildAgentWords();
  paintAgents();
  buildLanes();
  if (integrations) visibility.observe(integrations);
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule);
  document.addEventListener("visibilitychange", schedule);
  document.addEventListener("hear:locale", () => { buildAgentWords(); paintAgents(); buildLanes(); labelLanes(); schedule(); });
  reduced.addEventListener("change", schedule);
  schedule();
})();
