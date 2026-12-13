(() => {
  'use strict';

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const layerFiles = {
    'case-compliance': ['home/evaluation/select.png', 'home/evaluation/select.mp4'],
    'case-cx': ['home/evaluation/criteria.png', 'home/evaluation/criteria.mp4'],
    'case-operations': ['home/evaluation/trace.png', 'home/evaluation/trace.mp4'],
    'case-revenue': ['home/evaluation/versions.png', 'home/evaluation/versions.mp4'],
    crocus: ['home/evaluation/citation.png', 'home/evaluation/citation.mp4'],
    altshuler: ['home/evaluation/period.png', 'home/evaluation/period.mp4'],
    champion: ['home/evaluation/unit.png', 'home/evaluation/unit.mp4'],
    evest: ['home/evaluation/consolidation.png', 'home/evaluation/consolidation.mp4'],
    security: ['home/evaluation/regression.png', 'home/evaluation/regression.mp4'],
  };
  const clamp = (value) => Math.max(0, Math.min(1, value));

  function node(tag, className) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    return element;
  }

  function markSlot(slot, name) {
    slot.classList.add('hear-motion-slot', 'hear-motion-' + name);
    slot.dataset.hearMotionReady = 'true';
  }

  function isShown(element) {
    return !element.closest('[hidden]') && element.getClientRects().length > 0;
  }

  function installHero(slot, watch, media, localeUpdates) {
    const poster = slot.querySelector('img');
    const controls = slot.closest('#hero').querySelector('.scene-controls');
    const selectors = Array.from(controls.querySelectorAll('[data-slide]'));
    const toggle = controls.querySelector('[data-playback]');
    const scenes = ['compare', 'evidence', 'retest'];
    const labels = {
      en: ['Compare agent versions', 'Check source evidence', 'Retest the corrected case'],
      zh: ['版本对照', '证据复核', '问题复测']
    };
    let current = 0;
    let visible = false;
    let paused = false;
    let previousBand = 0;
    const failed = new Set();
    const clips = scenes.map((scene, index) => {
      const clip = addVideo(slot, 'home/evaluation/' + scene + '.mp4');
      clip.classList.add('scene-film');
      clip.dataset.scene = scene;
      clip.addEventListener('playing', () => {
        if (index === current && !reduced.matches) showClip(index);
      });
      clip.addEventListener('ended', () => {
        if (current !== index || paused) return;
        const next = [(index + 1) % 3, (index + 2) % 3].find(i => !failed.has(i));
        select(next ?? index);
      });
      clip.addEventListener('error', () => {
        failed.add(index);
        describe();
        if (current === index) showClip(-1);
      });
      return clip;
    });

    function showClip(index) {
      clips.forEach((clip, i) => clip.classList.toggle('is-on', i === index));
    }

    function describe() {
      const zh = document.documentElement.lang.startsWith('zh');
      const descriptions = zh ? labels.zh : labels.en;
      controls.setAttribute('aria-label', zh ? '评测场景' : 'Evaluation scenes');
      selectors.forEach((btn,i) => {
        btn.setAttribute('aria-label', descriptions[i]);
        btn.setAttribute('aria-pressed', String(i === current));
      });
      poster.alt = descriptions[current];
      toggle.hidden = reduced.matches || failed.has(current);
      toggle.dataset.paused = String(paused);
      toggle.setAttribute('aria-label', paused ? (zh ? '播放轮播' : 'Play slideshow') : (zh ? '暂停轮播' : 'Pause slideshow'));
    }

    function sync() {
      const playable = visible && !document.hidden && !document.querySelector('dialog[open]') &&
        !paused && !reduced.matches && !failed.has(current);
      clips.forEach((clip,i) => {
        if (!playable || i !== current) {
          if (!clip.paused) clip.pause();
          return;
        }
        if (!clip.hasAttribute('src')) clip.src = clip.dataset.motionSource;
        if (clip.ended) clip.currentTime = 0;
        if (clip.paused) clip.play().catch(error => {
          if (error.name === 'NotAllowedError' && current === i) {
            paused = true;
            describe();
          }
        });
      });
      if (reduced.matches || failed.has(current)) showClip(-1);
      describe();
    }

    function select(index) {
      current = index;
      slot.dataset.scene = scenes[index];
      poster.src = 'home/evaluation/' + scenes[index] + '.png';
      if (paused) showClip(-1);
      sync();
    }

    selectors.forEach((btn,i) => btn.addEventListener('click', () => select(i)));
    toggle.addEventListener('click', () => { paused = !paused; sync(); });
    watch(slot, shown => { visible = shown; sync(); });
    media.push(sync);
    localeUpdates.push(describe);
    controls.hidden = false;
    select(0);

    return () => {
      const progress = clamp(-slot.getBoundingClientRect().top / Math.max(1, slot.offsetHeight));
      const band = progress >= .48 ? 2 : progress >= .18 ? 1 : 0;
      if (band === previousBand) return;
      previousBand = band;
      if (!paused && !reduced.matches && progress < .92) select(band);
    };
  }


  function addVideo(slot, file, existing) {
    const video = existing ?? node('video');
    video.classList.add('hear-motion-video');
    if (!existing) video.dataset.motionSource = file;
    video.preload = 'none';
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.tabIndex = -1;
    video.setAttribute('aria-hidden', 'true');
    video.addEventListener('playing', () => {
      slot.dataset.hearMotionPlaying = 'true';
    });
    video.addEventListener('error', () => {
      delete slot.dataset.hearMotionPlaying;
      slot.dataset.hearMotionMedia = 'poster';
    });
    if (!existing) slot.append(video);
    return video;
  }

  function installClip(slot, files, observeMedia) {
    markSlot(slot, 'clip');
    const image = slot.querySelector('img') ?? node('img');
    image.classList.add('hear-motion-poster');
    if (!image.parentElement) {
      image.src = files[0];
      image.alt = '';
      image.loading = 'lazy';
      image.decoding = 'async';
      slot.prepend(image);
    }
    const existing = slot.querySelector('video');
    const clip = addVideo(slot, files[1], existing);
    clip.loop = true;
    if (!existing?.hasAttribute('data-preview')) observeMedia(slot, clip);
  }

  function installStudio(slot, key, localeUpdates) {
    const index = ['collections', 'medicare', 'bpo', 'qa'].indexOf(key.slice(7));
    const copy = slot.parentElement.querySelector('.studio-copy');
    const kicker = node('p', 'industry');
    copy.prepend(kicker);
    const titles = [
      ['Test set · FIN','Evaluation summary','Cases requiring follow-up in the last 12 runs','Total cases','Failed checks','Awaiting review'],
      ['Scenario breakdown','Pass counts','24 cases per scenario','Total cases','Equal groups','Across all groups'],
      ['Controlled comparison','Version comparison','Fixed cases and criteria','Baseline + A + B','Same test set','Compared with baseline'],
      ['Human review','Open questions','Grouped by evidence gap','Unresolved cases','Missing citations','Period or unit']
    ];
    const chinese = [
      ['财务评测集 · FIN','评测概览','近 12 次运行中，未通过和待复核的题数','本次题量','未达到标准','等待人工判断'],
      ['分场景统计','各场景通过数','每个场景各 24 题','全部题目','每组题量相同','累计通过'],
      ['同条件对照','版本对比','题目和评分标准相同','基线和两个候选','使用同一题本','相对基线'],
      ['证据复核','待复核问题','按证据缺口归类','尚未判定','缺少引用','期间或单位']
    ];
    const top = node('div', 'report-top');
    const heading = node('div', '');
    const title = node('strong', '');
    const caption = node('span', '');
    heading.append(title, caption);
    const range = node('div', 'periods');
    top.append(heading, range);
    slot.prepend(top);
    const hints = [...slot.querySelectorAll('dd')].map(dd => {
      const hint = node('span','metric-note');
      dd.after(hint);
      return hint;
    });
    const body = node('div','report-body');
    slot.append(body);
    const tooltip = node('span','plot-hover');
    if (index === 0) {
      body.addEventListener('pointermove', event => {
        const plot = body.querySelector('.line-plot');
        if (!plot) return;
        const box = plot.getBoundingClientRect();
        const day = Math.round(11 * clamp((event.clientX - box.left) / box.width));
        const count = Number(plot.dataset.values.split(',')[day]);
        const zh = document.documentElement.lang.startsWith('zh');
        tooltip.textContent = zh ? '第 ' + (day+1) + ' 次 · ' + count + ' 题' : 'Run ' + (day+1) + ' · ' + count + ' cases';
        tooltip.style.left = Math.max(22, Math.min(78, day / 11 * 100)) + '%';
        tooltip.style.top = Math.max(16, (1 - count / 30) * box.height + plot.offsetTop - 32) + 'px';
        body.append(tooltip);
      });
      body.addEventListener('pointerleave', () => tooltip.remove());
    }
    function chart(zh) {
      const values = [25,22,24,18,21,27,22,19,21,15,18,16];
      const points = values.map((v,i)=>[i*900/(values.length-1),230-v*230/30]);
      let line = 'M'+points[0];
      for(let i=1;i<points.length;i++) {
        const [x,y]=points[i], [previousX,previousY]=points[i-1];
        const middle=(x+previousX)/2;
        line+=' C'+middle+','+previousY+' '+middle+','+y+' '+x+','+y;
      }
      return '<div class="chart-key"><b>'+(zh?'需跟进题数':'Cases to follow up')+'</b><span>'+(zh?'本次 16 题':'Latest · 16')+'</span></div>'+
        '<svg class="line-plot" data-values="'+values.join(',')+'" viewBox="0 0 900 230" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="coral-wash" x2="0" y2="1"><stop stop-color="#a32f40" stop-opacity=".29"/><stop offset="1" stop-color="#a32f40" stop-opacity="0"/></linearGradient></defs>'+
        [0,46,92,138,184,230].map(y=>'<path d="M0 '+y+'h900" stroke="#eee"/>').join('')+
        '<path d="'+line+' V230H0Z" fill="url(#coral-wash)"/><path d="'+line+'" fill="none" stroke="#a32f40" stroke-width="3"/></svg>';
    }
    function content(zh) {
      if(index===0) return chart(zh);
      if(index===1) {
        const groups=zh?['金额','期间','单位','多表核对','出处']:['Amount','Period','Unit','Cross-check','Source'];
        return '<div class="chart-key"><b>'+(zh?'通过题数':'Passed')+'</b> / 24</div>'+[23,22,21,20,18].map((v,i)=>
          '<div class="coverage"><span>'+groups[i]+'</span><div><i style="width:'+v/24*100+'%"></i></div><b>'+v+'</b></div>').join('');
      }
      if(index===2) {
        const labels=zh?['版本','通过','未通过','待复核','退步']:['Version','Passed','Failed','Pending','Regressed'];
        const rows=[[zh?'基线':'Baseline',96,18,6,'—'],['A',101,13,6,3],['B',104,10,6,2]];
        return '<table><thead><tr>'+labels.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
      }
      const groups=zh?['缺少出处','报告期间不明','单位不明']:['Missing source','Unclear period','Unclear unit'];
      const ids=['FIN-01 · FIN-12 · FIN-31 · FIN-58','FIN-64','FIN-86'];
      return groups.map((label,i)=>'<div class="coaching"><div>'+label+'<small>'+ids[i]+'</small></div><strong>'+[4,1,1][i]+'</strong></div>').join('');
    }
    function fill() {
      const zh=document.documentElement.lang.startsWith('zh');
      const row=(zh?chinese:titles)[index];
      kicker.textContent=row[0];
      title.textContent=row[1];
      caption.textContent=row[2];
      range.textContent=zh?'示例数据':'Sample data';
      hints.forEach((hint,i)=>hint.textContent=row[i+3]);
      body.innerHTML=content(zh);
      slot.setAttribute('aria-label',row[1]);
    }
    fill();
    localeUpdates.push(fill);
  }


  function workflow(slot, watch, measure) {
    markSlot(slot, 'workflow');
    const canvas = node('canvas', 'hear-motion-flow');
    canvas.setAttribute('aria-hidden', 'true');
    slot.append(canvas);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let width = 0;
    let height = 0;
    let visible = false;
    let request = 0;

    const routeColors = ['#f36e55', '#4c9277', '#5d879b'];
    const smooth = (u) => u * u * (3 - 2 * u);
    const lanes = Array.from({ length: 3 }, (_, lane) => [
      ...Array.from({ length: 12 }, (_, bead) => ({
        shift: ((bead * 0.087 + 0.029 * Math.sin((bead + 2) * (lane + 1) * 1.7)) + 1) % 1,
        finding: (bead + lane * 2) % 5 === 1,
        radius: 1.9 + 0.65 * ((bead * 7 + lane * 3) % 9) / 8,
      })),
    ]);

    function draw(now) {
      request = 0;
      if (!width || !height || !visible) return;
      const compact = width < 640;
      const middle = height * 0.5;
      const spacing = height * (compact ? 0.095 : 0.091);
      const targets = [height * 0.16, middle, height * 0.84];
      const start = width * 0.016;
      const gate = width * (compact ? 0.43 : 0.47);
      const join = width * (compact ? 0.53 : 0.535);
      const end = width * (compact ? 0.91 : 0.78);
      ctx.clearRect(0, 0, width, height);
      ctx.lineWidth = 0.95;
      ctx.strokeStyle = 'rgba(29,29,31,.30)';
      ctx.setLineDash([2.5, 4.2]);
      ctx.beginPath();
      ctx.moveTo(gate, height * 0.265);
      ctx.lineTo(gate, height * 0.735);
      ctx.stroke();
      ctx.setLineDash([]);

      for (let i = 0; i < lanes.length; i++) {
        const y = middle + (i - 1) * spacing;
        const dest = targets[i];
        ctx.strokeStyle = 'rgba(29,29,31,.25)';
        ctx.beginPath();
        ctx.moveTo(start, y);
        ctx.lineTo(gate, y);
        ctx.bezierCurveTo(gate + (join - gate) / 2, y, join - (join - gate) / 2, middle, join, middle);
        ctx.bezierCurveTo(join + (end - join) / 3, middle, end - (end - join) / 3, dest, end, dest);
        ctx.stroke();

        for (const bead of lanes[i]) {
          const offset = reduced.matches ? 0.32 : now / (4800 + 500 * i);
          const t = (offset + bead.shift) % 1;
          const x = mix(start, bead.finding ? end : join, t);
          const pathY = x < gate ? y
            : x < join ? mix(y, middle, smooth((x - gate) / (join - gate)))
              : mix(middle, dest, smooth((x - join) / (end - join)));
          ctx.fillStyle = x > join ? routeColors[i] : 'rgba(29,29,31,.76)';
          ctx.beginPath();
          ctx.arc(x, pathY, x > join ? bead.radius + 0.75 : bead.radius, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = '#f2efe7';
        ctx.strokeStyle = 'rgba(29,29,31,.38)';
        ctx.beginPath();
        ctx.arc(end, dest, compact ? 5.2 : 6.9, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      if (!reduced.matches && !document.hidden) request = requestAnimationFrame(draw);
    }

    function refresh() {
      if (request) cancelAnimationFrame(request);
      request = 0;
      if (visible && !document.hidden) request = requestAnimationFrame(draw);
    }

    measure(slot, () => {
      width = slot.clientWidth;
      height = slot.clientHeight;
      if (!width || !height) return;
      const ratio = Math.min(1.75, devicePixelRatio || 1);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      refresh();
    });
    watch(slot, (seen) => {
      visible = seen;
      refresh();
    });
    return refresh;
  }

  function mix(a, b, t) {
    return a + (b - a) * t;
  }

  function installDoor(slot) {
    const section = slot.closest('#contact');
    const pin = slot.closest('.closing-grid');
    const copy = pin.lastElementChild;
    section.dataset.hearDoorTrack = 'true';
    pin.dataset.hearDoorPin = 'true';
    const passage = node('div', 'passage');
    passage.setAttribute('aria-hidden', 'true');
    const vector = name => document.createElementNS('http://www.w3.org/2000/svg', name);
    const scene = vector('svg');
    scene.setAttribute('width', '100%');
    scene.setAttribute('height', '100%');
    const arches = vector('g');
    arches.setAttribute('class', 'arch-lines');
    arches.setAttribute('fill', 'none');
    arches.setAttribute('stroke', '#44558b');
    const paths = Array.from({length:25}, (_, index) => {
      const path = vector('path');
      path.setAttribute('stroke-opacity', .46 - index * .016);
      path.setAttribute('vector-effect','non-scaling-stroke');
      arches.append(path);
      return path;
    });
    const seed = vector('circle');
    seed.setAttribute('fill', '#30323a');
    seed.setAttribute('class', 'iris');
    seed.setAttribute('r', '0');
    scene.append(arches, seed);
    passage.append(scene);
    pin.prepend(passage);
    // Ellipses share a projection. Draw their back halves behind the globe.
    const sky = vector('svg');
    sky.setAttribute('viewBox', '-540 -180 1080 360');
    sky.setAttribute('class', 'constellation');
    const mark = (tag, attrs, parent = sky) => {
      const item = vector(tag);
      for (const [name, value] of Object.entries(attrs)) item.setAttribute(name, value);
      parent.append(item);
      return item;
    };
    const stars = mark('g', {fill:'#f6f4f1'});
    for (let i = 1; i < 85; i++) {
      const x = 506 * Math.sin(i * 14.571);
      const y = 154 * Math.cos(i * 2.378);
      if (x*x + y*y < 21000) continue;
      if (i % 11 === 0) {
        mark('path', {d:'M0 -7 Q1 0 6 0 Q1 0 0 7 Q-1 0 -6 0 Q-1 0 0 -7', transform:'translate('+x+' '+y+')'}, stars);
      } else {
        mark('circle', {cx:x, cy:y, r:i%3 === 0 ? 1.5 : 1, opacity:.28+i%5*.13}, stars);
      }
    }
    const plane = mark('g', {transform:'rotate(-7)'});
    const tracks = [
      {rx:245, ry:44, color:'#a6b4d3', size:8, start:1.2, turns:1.3},
      {rx:352, ry:75, color:'#e3b465', size:13, start:.2, turns:1.03},
      {rx:473, ry:108, color:'#a4b7ac', size:10, start:1.05, turns:.88}
    ];
    const far = mark('g', {}, plane);
    const world = mark('image', {href:'home/door-paint/field.png', x:-156,y:-156,width:312,height:312, transform:'rotate(7)'}, plane);
    const near = mark('g', {}, plane);
    for (const t of tracks) {
      t.lines = [far,near].map((layer,side) => mark('path', {
        d:'M-'+t.rx+' 0 A'+t.rx+' '+t.ry+' 0 0 '+(1-side)+' '+t.rx+' 0',
        fill:'none', stroke:t.color, 'stroke-width':1.8, opacity:side ? .93 : .62,
        pathLength:1, 'stroke-dasharray':'1 1'
      }, layer));
      t.point = mark('g',{},far);
      mark('circle',{r:t.size+7,fill:t.color,opacity:.21},t.point);
      mark('circle',{r:t.size,fill:t.color},t.point);
      mark('circle',{cx:-t.size*.3,cy:-t.size*.33,r:t.size*.32, fill:'#fff9ed', opacity:.45},t.point);
    }
    slot.append(sky);
    const smooth = t => t * t * (3 - 2 * t);
    let previous = '';
    return () => {
      const rect = section.getBoundingClientRect();
      const progress = reduced.matches || innerHeight <= 600 ? 1 : clamp(-rect.top / Math.max(1, rect.height - pin.offsetHeight));
      const key = progress.toFixed(5) + ':' + pin.clientWidth + ':' + pin.clientHeight;
      if (key === previous) return;
      previous = key;
      const phase = (a, b) => smooth(clamp((progress - a) / (b - a)));
      const approach = phase(.025, .39);
      const rise = phase(.132, .405);
      const iris = phase(.39, .648);
      const reveal = phase(.62, .735);
      // Draw at viewport resolution, even when the small dot covers the whole scene.
      const width = pin.clientWidth;
      const height = pin.clientHeight;
      const zoom = 1.02 * Math.pow(5.25, approach);
      const base = Math.min(width, height * 1.08);
      const center = width / 2;
      const bottom = height * 1.08;
      const crown = bottom - height * .40 * zoom;
      if (progress < .67) {
        paths.forEach((path, i) => {
          const radius = base * (.07 + i * .0175) * zoom;
          const left = center - radius;
          path.setAttribute('d', 'M' + left + ' ' + bottom + 'V' + crown +
            'a' + radius + ' ' + radius + ' 0 0 1 ' + radius * 2 + ' 0V' + bottom);
        });
        // The arch field is already visible as the previous section scrolls out.
        // The dot then crosses the bottom edge and rises through the opening.
        seed.setAttribute('opacity', phase(.135, .16));
        seed.setAttribute('cx', center);
        seed.setAttribute('cy', height * (1.012 - .512 * rise));
        seed.setAttribute('r', progress <= .135 ? 0 : 8 + iris * Math.hypot(width, height) / 2);
      }
      passage.style.visibility = progress >= .67 ? 'hidden' : 'visible';
      copy.style.opacity = reveal;
      copy.style.transform = 'translateY(' + (32 * (1 - reveal)) + 'px)';
      copy.inert = reveal < .45;
        const travel = phase(.69, 1);
        const open = phase(.65, .82);
        slot.style.opacity = phase(.64, .72);
        stars.setAttribute('opacity', open);
        world.setAttribute('transform', 'rotate(7) scale(' + ((.28 + .72 * open) * (width <= 600 ? 1.36 : 1)) + ')');
        for (const [i, t] of tracks.entries()) {
          const drawn = phase(.68+i*.035, .86+i*.035);
          for (const line of t.lines) line.setAttribute('stroke-dashoffset', 1-drawn);
          const angle = Math.PI * (t.start + 2 * t.turns * travel);
          const depth = Math.sin(angle);
          const layer = depth < 0 ? far : near;
          if (t.point.parentNode !== layer) layer.append(t.point);
          t.point.setAttribute('opacity', phase(.77+i*.03, .85+i*.03));
          t.point.setAttribute('transform', 'translate(' + t.rx*Math.cos(angle) + ' ' + t.ry*depth + ')');
        }
      slot.dataset.hearMotionProgress = progress.toFixed(3);
    };
  }


  function selectedTab(tabs) {
    return Math.max(0, tabs.findIndex(tab => tab.getAttribute('aria-selected') === 'true'));
  }

  function installChapter(rootId, mode, wake) {
    const root = document.getElementById(rootId);
    const switcher = root?.querySelector('[data-tabset]');
    if (!switcher) return;
    const tabs = [...switcher.querySelectorAll('[role="tab"]')];
    const panels = [...switcher.querySelectorAll('[data-panel]')];
    if (panels.length < 2 || panels.length !== tabs.length) return;

    const track = node('div', 'hear-chapter-track');
    track.dataset.hearChapter = mode;
    const frame = node('div', 'hear-chapter-pin');
    const viewport = node('div', 'hear-chapter-window');
    const rail = node('div', 'hear-chapter-panel-rail');
    const counter = node('span', 'hear-chapter-counter');
    counter.setAttribute('aria-hidden', 'true');

    const intro = switcher.previousElementSibling?.matches('.section-intro')
      ? switcher.previousElementSibling : null;
    (intro ?? switcher).before(track);
    track.append(frame);
    if (intro) frame.append(intro);
    frame.append(switcher);
    panels[0].before(viewport);
    viewport.append(rail);
    const typeFields = [];
    for (const [index, panel] of panels.entries()) {
      rail.append(panel);
      if (mode === 'studio') {
        const full = panel.querySelector('.prompt > span:last-child');
        if (full) {
          full.classList.add('hear-studio-complete');
          const shown = node('span', 'hear-studio-typing');
          shown.setAttribute('aria-hidden', 'true');
          full.after(shown);
          typeFields[index] = { full, shown };
        }
      }
      if (mode === 'roles') {
        const step = node('span', 'hear-role-card-index');
        step.setAttribute('aria-hidden', 'true');
        step.textContent = String(index + 1).padStart(2, '0') + ' / ' + String(panels.length).padStart(2, '0');
        panel.append(step);
      }
    }
    if (mode === 'studio') {
      intro.append(counter);
      const controls = node('div','studio-controls');
      controls.append(switcher.querySelector('[role=tablist]'),root.querySelector('.studio-cta'));
      frame.append(controls);
    }

    const header = document.querySelector('.site-header');
    let automatic = false;
    const values = panels.map(panel => [...panel.querySelectorAll('dd')].map(element => ({
      element, total: Number(element.textContent.replaceAll(',', ''))
    })));
    const number = new Intl.NumberFormat('en-US');
    let painted;
    let paintedProgress;
    let manualUntilScroll;
    let stride = 0;
    let paintedStride;
    const startStep = selectedTab(tabs);

    function geometry() {
      const rect = track.getBoundingClientRect();
      const pinTop = mode === 'studio' ? 0 : (header?.offsetHeight ?? 0) + 5;
      stride = rail.clientWidth;
      const distance = Math.max(1, track.offsetHeight - frame.offsetHeight);
      return { rect, pinTop, distance };
    }

    function semantics(index) {
      track.dataset.hearChapterStep = String(index);
      counter.textContent = String(index + 1).padStart(2, '0') + ' / ' + String(panels.length).padStart(2, '0');
      panels.forEach((panel, place) => {
        panel.inert = place !== index;
        panel.setAttribute('aria-hidden', String(place !== index));
      });
    }

    function paint(position, scrollProgress, arrival = 1) {
      const precise = position;
      const progress = scrollProgress ?? 1;
      if (paintedStride === stride && painted === precise && paintedProgress === progress && (mode !== 'studio' || progress > 0)) return;
      paintedStride = stride;
      painted = precise;
      paintedProgress = progress;
      track.dataset.hearChapterPosition = precise.toFixed(3);
      if (mode === 'studio') {
        rail.style.setProperty('--report-x', -stride * precise + 'px');
        for (const [index, panel] of panels.entries()) {
          const entry = [0, .096, .429, .762][index];
          const local = reduced.matches || innerHeight <= 600 || scrollProgress === undefined ? 1
            : index === 0 ? clamp((arrival - .56) * 2.3)
            : clamp((progress - entry) / .193);
          const typed = local;
          const offset = index - precise;
          const distance = Math.abs(offset);
          const tilt = reduced.matches ? 0 : Math.max(-1, Math.min(1, offset + (index === 0 ? 1 - arrival : 0)));
          panel.style.setProperty('--bank', (tilt * 4.2 - .6) + 'deg');
          panel.style.setProperty('--lift', (Math.abs(tilt) * 6) + '%');
          const offscreen = distance > 1.01;
          panel.style.visibility = offscreen ? 'hidden' : 'visible';
          if (offscreen) continue;
          if (panel.dataset.hearTypedProgress === local.toFixed(4)) continue;
          panel.style.setProperty('--bar-reveal', String(local));
          panel.style.setProperty('--sweep', (110 * local - 5) + '%');

          panel.style.setProperty('--draw', (100 * (1 - local)) + '%');
          for (const {element, total} of values[index]) {
            const result = number.format(Math.round(total * (1 - Math.pow(1 - local, 3))));
            if (element.textContent !== result) element.textContent = result;
          }
          panel.dataset.hearTypedProgress = typed.toFixed(4);
          const field = typeFields[index];
          if (field) {
            const text = Array.from(field.full.textContent);
            const visible = text.slice(0, Math.ceil(typed * text.length)).join('');
            if (field.shown.textContent !== visible) field.shown.textContent = visible;
          }
        }
        return;
      }
      for (const [index, panel] of panels.entries()) {
        const difference = index - precise;
        const below = Math.max(0, difference);
        const past = Math.max(0, -difference);
        panel.style.setProperty('--hear-role-lift', (below * 119) + '%');
        panel.style.setProperty('--hear-role-scale', String(1 - Math.min(past, 2) * 0.032 - Math.min(below, 2) * 0.015));
        panel.style.setProperty('--hear-role-opacity', String((1 - clamp((past - .56) / .52)) * (1 - clamp((below - .77) / .23))));
        panel.style.setProperty('--hear-role-order', String(index + 1));
      }
    }

    function update() {
      const { rect, pinTop, distance } = geometry();
      const value = pinTop + 'px';
      if (track.style.getPropertyValue('--hear-chapter-top') !== value) {
        track.style.setProperty('--hear-chapter-top', value);
      }
      if (reduced.matches || (mode === 'studio' && innerHeight <= 600)) {
        paint(selectedTab(tabs));
        return;
      }
      if (rect.bottom <= 0 || rect.top >= innerHeight) return;
      if (manualUntilScroll !== undefined && Math.abs(scrollY - manualUntilScroll) <= 2) return;
      manualUntilScroll = undefined;
      if (switcher.contains(document.activeElement) && document.activeElement.matches('a:focus-visible')) return;
      const progress = clamp((pinTop - rect.top) / distance);
      // Keep movement proportional to wheel travel between the four reports.
      const unit = progress * (panels.length - 1);
      const position = mode === 'studio' ? unit - .23 * Math.sin(unit * 2 * Math.PI) / (2 * Math.PI) : unit;
      track.dataset.hearChapterProgress = progress.toFixed(4);
      paint(position, progress, clamp(1 - rect.top / innerHeight));
      const index = Math.round(position);
      if (index === selectedTab(tabs)) return;
      automatic = true;
      tabs[index].click();
      automatic = false;
    }

    switcher.addEventListener('hear:tab', (event) => {
      if (event.target !== switcher) return;
      const index = selectedTab(tabs);
      semantics(index);
      if (automatic) return;
      paint(index);
      if (reduced.matches || (mode === 'studio' && innerHeight <= 600)) return;
      const { rect, pinTop, distance } = geometry();
      if ((mode === 'studio' || rect.top <= pinTop + 2) && rect.bottom > pinTop) {
        const point = index / (panels.length - 1);
        const destination = Math.round(scrollY + rect.top - pinTop + point * distance);
        manualUntilScroll = destination;
        window.scrollTo({ top: destination, behavior: 'instant' });
      } else {
        manualUntilScroll = scrollY;
      }
    });
    document.addEventListener('hear:locale', () => {
      paintedProgress = undefined;
      for (const panel of panels) delete panel.dataset.hearTypedProgress;
      paint(painted ?? startStep, Number(track.dataset.hearChapterProgress) || 0);
    });
    switcher.addEventListener('focusout', wake);
    semantics(startStep);
    paint(startStep);
    return update;
  }

  function installStories(localeUpdates) {
    const section = document.getElementById('use-cases');
    const original = section?.querySelector('#customer-story.story-panel, .story-panel');
    if (!original || section.querySelector('[data-tabset="stories"]')) return;

    const stories = [
      ['crocus', 'FIN-01', 'Source', '出处'],
      ['altshuler', 'FIN-02', 'Period', '期间'],
      ['champion', 'FIN-03', 'Units', '单位'],
      ['evest', 'FIN-04', 'Cross-check', '跨表核对'],
    ];
    const details = [
      [],
      ['A quarter or a year?', 'The question asks for quarterly revenue. An annual total answers a different question.', '问季度，答全年', '问题要的是本季收入。即使全年合计抄对了，统计期间也不符合要求。'],
      ['A missing unit changes the answer', 'A table lists 120 in units of ten thousand yuan. Reporting ¥120 changes the amount by a factor of 10,000.', '表头里的单位漏了', '表格写的是 120，表头标明单位为万元。直接回答 120 元，金额就差了一万倍。'],
      ['Two tables, two different totals', 'A group total includes subsidiaries. Check whether the question asks for the group or the parent company.', '合并报表还是母公司报表？', '合并报表包含子公司的数据。核对收入之前，先看题目问的是集团还是母公司。']
    ];
    const carousel = node('div', 'hear-story-carousel');
    carousel.id = original.id || 'customer-story';
    carousel.dataset.hearStoryCarousel = 'true';
    const tablist = node('div', 'hear-story-tabs');
    tablist.setAttribute('role', 'tablist');
    original.before(carousel);
    carousel.append(tablist);

    const panels = [];
    const tabs = [];
    let active = -1;
    function activate(index, moveFocus) {
      if (index === active) return;
      for (const [i, tab] of tabs.entries()) {
        const selected = i === index;
        tab.setAttribute('aria-selected', String(selected));
        tab.tabIndex = selected ? 0 : -1;
        panels[i].hidden = !selected;
        if (!selected) panels[i].querySelector('video')?.pause();
      }
      active = index;
      carousel.dataset.hearStoryStep = String(index);
      if (moveFocus) tabs[index].focus({ preventScroll: true });
      carousel.dispatchEvent(new CustomEvent('hear:tab', {
        bubbles: true, detail: { group: 'stories', index, id: panels[index].id },
      }));
    }

    for (const [index, [media, name]] of stories.entries()) {
      const panel = index === 0 ? original : node('article', 'story-panel hear-story-alternate');
      panel.id = 'hear-story-panel-' + index;
      panel.setAttribute('role', 'tabpanel');
      panel.tabIndex = 0;
      const tab = node('button');
      tab.id = 'hear-story-tab-' + index;
      tab.type = 'button';
      tab.textContent = name;
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-controls', panel.id);
      panel.setAttribute('aria-labelledby', tab.id);

      if (index) {
        const art = node('div', 'media-surface');
        art.dataset.hearMedia = media;
        const copy = node('div', 'story-copy hear-story-copy');
        copy.append(node('p','eyebrow'),node('h3'),node('p'));
        panel.append(art, copy);
      }
      panels.push(panel);
      tabs.push(tab);
      tablist.append(tab);
      carousel.append(panel);

      tab.addEventListener('click', () => activate(index, false));
      tab.addEventListener('keydown', (event) => {
        const next = {
          ArrowLeft: (index + tabs.length - 1) % tabs.length,
          ArrowRight: (index + 1) % tabs.length,
          Home: 0,
          End: tabs.length - 1,
        }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        activate(next, true);
      });
    }

    const label = () => {
      const chinese = document.documentElement.lang.toLowerCase().startsWith('zh');
      tablist.setAttribute('aria-label', chinese ? '示例题' : 'Sample cases');
      stories.forEach((story,i)=>{
        tabs[i].textContent = story[chinese ? 3 : 2];
        if (!i) return;
        const copy=panels[i].querySelector('.story-copy');
        copy.firstElementChild.textContent=story[1];
        copy.querySelector('h3').textContent=details[i][chinese ? 2 : 0];
        copy.lastElementChild.textContent=details[i][chinese ? 3 : 1];
      });
    };
    localeUpdates.push(label);
    label();
    activate(0, false);
  }

  function init() {
    const localeUpdates = [];
    installStories(localeUpdates);
    const slots = [...document.querySelectorAll('[data-hear-media]')];
    if (!slots.length) return;
    const dialog = document.getElementById('demo-dialog');
    const visibility = new Map();
    const measures = new Map();
    const media = [];
    const animated = [];
    const scroll = [];
    let pendingScroll = 0;
    let pendingMedia = 0;
    const observer = typeof IntersectionObserver === 'function'
      ? new IntersectionObserver(entries => {
        for (const { target, isIntersecting, intersectionRatio } of entries) {
          const active = isIntersecting && intersectionRatio >= 0.12;
          target.dataset.hearMotionVisible = String(active);
          for (const listener of visibility.get(target) || []) listener(active);
        }
      }, { threshold: [0, 0.12, 0.35] }) : null;
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(entries => {
      for (const { target } of entries) measures.get(target)?.();
    }) : null;

    function watch(target, listener) {
      if (!visibility.has(target)) visibility.set(target, []);
      visibility.get(target).push(listener);
      if (observer) observer.observe(target);
      else listener(true);
    }

    function measure(target, listener) {
      measures.set(target, listener);
      resize?.observe(target);
      listener();
    }

    function observeMedia(slot, video, permitted = () => true) {
      let visible = false;
      function sync() {
        const permittedNow = visible && isShown(slot) && permitted()
          && !document.hidden && !dialog?.open && !reduced.matches;
        if (!permittedNow) {
          if (!video.paused) video.pause();
          if (reduced.matches) delete slot.dataset.hearMotionPlaying;
          return;
        }
        if (video.dataset.motionSource && !video.getAttribute('src')) video.src = video.dataset.motionSource;
        if (video.paused && !video.ended && !video.error) video.play().catch(() => {});
      }
      media.push(sync);
      watch(slot, active => {
        visible = active;
        sync();
      });
      return sync;
    }

    for (const slot of slots) {
      if (slot.dataset.hearMotionReady === 'true') continue;
      const key = slot.dataset.hearMedia;
      if (key === 'hero-visual') scroll.push(installHero(slot, watch, media, localeUpdates));
      else if (layerFiles[key]) installClip(slot, layerFiles[key], observeMedia);
      else if (key === 'agents') markSlot(slot, 'agent-shade');
      else if (key === 'workflow') {
        const refresh = workflow(slot, watch, measure);
        if (refresh) animated.push(refresh);
      } else if (key.startsWith('studio-')) {
        installStudio(slot, key, localeUpdates);
      } else if (key === 'door' || key === 'closing-door') {
        scroll.push(installDoor(slot));
      }
    }
    if (observer && !reduced.matches) {
      for (const block of document.querySelectorAll('[data-hear-reveal]')) {
        block.dataset.hearMotionReveal = 'pending';
        watch(block, seen => {
          if (seen) block.dataset.hearMotionReveal = 'shown';
        });
      }
    }


    function sync() {
      for (const update of media) update();
      for (const refresh of animated) refresh();
    }

    function onTab() {
      if (pendingMedia) return;
      pendingMedia = requestAnimationFrame(() => {
        pendingMedia = 0;
        for (const update of media) update();
      });
    }

    function onLocale() {
      for (const refresh of localeUpdates) refresh();
      for (const callback of measures.values()) callback();
      onScroll();
    }

    function onScroll() {
      if (pendingScroll || !scroll.length) return;
      pendingScroll = requestAnimationFrame(() => {
        pendingScroll = 0;
        for (const draw of scroll) draw();
      });
    }

    for (const [root, mode] of [['roles', 'roles'], ['studio', 'studio']]) {
      const updateChapter = installChapter(root, mode, onScroll);
      if (updateChapter) scroll.push(updateChapter);
    }
    document.addEventListener('hear:tab', onTab);
    document.addEventListener('hear:locale', onLocale);
    document.addEventListener('visibilitychange', sync);
    if (dialog) new MutationObserver(sync).observe(dialog, { attributes: true, attributeFilter: ['open'] });
    window.addEventListener('resize', () => { if (!resize) onLocale(); onScroll(); }, { passive: true });
    if (scroll.length) window.addEventListener('scroll', onScroll, { passive: true });
    reduced.addEventListener('change', () => { sync(); onScroll(); });
    onScroll();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
