/* Floating 3D digital workspace for the Freelanze hero.
   Built with DOM & SVG builders (no innerHTML), CSP 'self' compliant. */
(function () {
  'use strict';

  var SVGNS = 'http://www.w3.org/2000/svg';

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function svgEl(tag, attrs) {
    var n = document.createElementNS(SVGNS, tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    }
    return n;
  }

  function buildLaptopSvg() {
    var svg = svgEl('svg', { viewBox: '0 0 390 310', 'aria-hidden': 'true' });
    var defs = svgEl('defs');

    var metal = svgEl('linearGradient', { id: 'ws-metal', x2: '1', y2: '1' });
    [['0', 'var(--ws-lid-1, #4b4d57)'], ['.35', 'var(--ws-lid-2, #373941)'], ['.7', 'var(--ws-lid-3, #43454f)'], ['1', 'var(--ws-lid-4, #2a2c32)']].forEach(function (s) {
      var st = svgEl('stop', { offset: s[0] });
      st.style.stopColor = s[1];
      metal.appendChild(st);
    });
    defs.appendChild(metal);

    var base = svgEl('linearGradient', { id: 'ws-base', x2: '0', y2: '1' });
    [['0', 'var(--ws-base-1, #32343c)'], ['.55', 'var(--ws-base-2, #434650)'], ['1', 'var(--ws-base-3, #525560)']].forEach(function (s) {
      var st = svgEl('stop', { offset: s[0] });
      st.style.stopColor = s[1];
      base.appendChild(st);
    });
    defs.appendChild(base);

    var keys = svgEl('pattern', { id: 'ws-keys', width: '17', height: '13', patternUnits: 'userSpaceOnUse' });
    var krect = svgEl('rect', { width: '15', height: '11', rx: '2' });
    krect.style.fill = 'var(--ws-key, #1c1d22)';
    keys.appendChild(krect);
    keys.appendChild(svgEl('path', { d: 'M4 4h3', stroke: '#7b808e', 'stroke-width': '.6' }));
    defs.appendChild(keys);

    svg.appendChild(defs);

    var g = svgEl('g');
    var lid = svgEl('rect', { x: '36', y: '7', width: '318', height: '206', rx: '13', fill: 'url(#ws-metal)' });
    lid.style.stroke = 'var(--ws-stroke, #5c5f6b)';
    g.appendChild(lid);
    g.appendChild(svgEl('rect', { x: '40', y: '11', width: '310', height: '198', rx: '10', fill: '#15161b' }));
    g.appendChild(svgEl('circle', { cx: '195', cy: '14', r: '1.7', fill: '#5d606c' }));
    var deck = svgEl('path', { d: 'M36 213H354L388 279Q390 284 385 286H5Q0 284 2 279Z', fill: 'url(#ws-base)' });
    deck.style.stroke = 'var(--ws-stroke, #5c5f6b)';
    g.appendChild(deck);
    var lip = svgEl('path', { d: 'M2 280H388V286Q385 292 374 292H16Q5 292 2 286Z' });
    lip.style.fill = 'var(--ws-lip, #2a2c33)';
    g.appendChild(lip);
    var hinge = svgEl('path', { d: 'M43 212H347L351 217H39Z' });
    hinge.style.fill = 'var(--ws-hinge, #24252b)';
    g.appendChild(hinge);

    var kg = svgEl('g', { transform: 'translate(49 224) skewX(-4) scale(1 .62)' });
    kg.appendChild(svgEl('rect', { width: '296', height: '63', rx: '3', fill: 'url(#ws-keys)' }));
    var sb = svgEl('rect', { x: '90', y: '52', width: '110', height: '11', rx: '2' });
    sb.style.fill = 'var(--ws-key, #1c1d22)';
    kg.appendChild(sb);
    g.appendChild(kg);

    var pad = svgEl('path', { d: 'M143 265H247L254 278H136Z' });
    pad.style.fill = 'var(--ws-pad, #3a3d46)';
    pad.style.stroke = 'var(--ws-stroke, #5c5f6b)';
    g.appendChild(pad);
    svg.appendChild(g);
    return svg;
  }

  window.createFloatingWorkspace = function () {
    var root = el('div', 'workspace');
    var stage = el('div', 'stage');
    var scale = el('div', 'scale');
    var scene = el('div', 'scene');
    var shadow = el('div', 'shadow');
    var machine = el('div', 'machine');

    machine.appendChild(buildLaptopSvg());

    var editor = el('div', 'editor');
    var toolbar = el('div', 'toolbar');
    ['#f18d8a', '#e7bc76', '#83c5a3'].forEach(function (c) {
      var d = el('i', 'dot');
      d.style.background = c;
      toolbar.appendChild(d);
    });
    toolbar.appendChild(el('div', 'filename', 'workspace / project.js'));
    editor.appendChild(toolbar);

    var ebody = el('div', 'editor-body');
    var sidebar = el('div', 'sidebar');
    ['\u25a4', '\u2315', '\u2442', '\u2699'].forEach(function (s) { sidebar.appendChild(el('span', null, s)); });
    ebody.appendChild(sidebar);

    var filearea = el('div', 'filearea');
    filearea.appendChild(el('div', 'tabs', 'JS \u00a0 project.js'));
    var codearea = el('div', 'codearea');
    filearea.appendChild(codearea);
    ebody.appendChild(filearea);
    editor.appendChild(ebody);

    var status = el('div', 'status');
    status.appendChild(el('span', null, '\u2442 main \u00a0 \u2713 Ready'));
    status.appendChild(el('span', null, 'JavaScript \u00a0 UTF-8'));
    editor.appendChild(status);
    machine.appendChild(editor);

    // Floating glass cards
    var g1 = el('button', 'glass g1');
    g1.type = 'button'; g1.setAttribute('data-card', '0'); g1.setAttribute('aria-pressed', 'false');
    g1.appendChild(el('div', 'symbol', '</>'));
    g1.appendChild(el('div', 'name', 'Development'));
    var snip = el('div', 'snippet');
    snip.appendChild(document.createTextNode('const create = () =>'));
    snip.appendChild(document.createElement('br'));
    snip.appendChild(document.createTextNode("  'Something great';"));
    g1.appendChild(snip);

    var g2 = el('button', 'glass g2');
    g2.type = 'button'; g2.setAttribute('data-card', '1'); g2.setAttribute('aria-pressed', 'false');
    g2.appendChild(el('div', 'symbol', '\u2733'));
    g2.appendChild(el('div', 'name', 'Creative design'));
    g2.appendChild(el('div', 'sub', 'Designed with purpose.'));
    var pal = el('div', 'palette');
    ['#dbeaff', '#8ca6ed', '#b7a2dd', '#91d8c8'].forEach(function (c) {
      var sw = el('i'); sw.style.background = c; pal.appendChild(sw);
    });
    g2.appendChild(pal);

    var metricEl = el('div', 'metric', '+0.0%');
    var chartSvg = svgEl('svg', { class: 'chart', viewBox: '0 0 130 36', 'aria-hidden': 'true' });
    var areaPath = svgEl('path', { class: 'chart-area', d: 'M0 31 C8 31 12 21 21 24 S35 30 43 20 S56 13 65 16 S80 23 89 11 S105 16 114 7 L130 2 V36H0Z', fill: '#81a9db33' });
    var linePath = svgEl('path', { class: 'chart-line', d: 'M0 31 C8 31 12 21 21 24 S35 30 43 20 S56 13 65 16 S80 23 89 11 S105 16 114 7 L130 2', stroke: '#548dc6', 'stroke-width': '2', fill: 'none' });
    chartSvg.appendChild(areaPath);
    chartSvg.appendChild(linePath);
    var g3 = el('button', 'glass g3');
    g3.type = 'button'; g3.setAttribute('data-card', '2'); g3.setAttribute('aria-pressed', 'false');
    g3.appendChild(el('div', 'sub', 'PROJECT PERFORMANCE'));
    g3.appendChild(metricEl);
    g3.appendChild(chartSvg);
    g3.appendChild(el('div', 'sub', 'Built for growth'));

    var g4 = el('button', 'glass g4');
    g4.type = 'button'; g4.setAttribute('data-card', '3'); g4.setAttribute('aria-pressed', 'false');
    var deliv = el('div', 'delivery');
    deliv.appendChild(el('div', 'check', '\u2713'));
    var dt = el('div');
    dt.appendChild(el('div', 'name', 'Project delivery'));
    dt.appendChild(el('div', 'sub', 'Successfully completed'));
    deliv.appendChild(dt);
    g4.appendChild(deliv);
    var prog = el('div', 'progress');
    prog.appendChild(el('span', null, 'Project progress'));
    var pctEl = el('strong', null, '0%');
    prog.appendChild(pctEl);
    g4.appendChild(prog);
    g4.appendChild(el('div', 'bar'));

    scene.appendChild(machine);
    scene.appendChild(g1);
    scene.appendChild(g2);
    scene.appendChild(g3);
    scene.appendChild(g4);
    scale.appendChild(scene);
    stage.appendChild(scale);
    root.appendChild(stage);

    function fit() {
      root.style.setProperty('--scale', String(Math.min(1, root.clientWidth / 640, root.clientHeight / 440)));
    }
    var ro = null;
    if ('ResizeObserver' in window) {
      ro = new ResizeObserver(fit);
      ro.observe(root);
    }
    setTimeout(fit, 0);

    var initial = [
      'const project = {', "  name: 'Digital Studio',", "  status: 'Ready to launch',", '  progress: 100', '};',
      '', 'function launch(project) {', '  return project.progress === 100;', '}', 'console.log(launch(project));'
    ];
    var snippets = [
      ['// Development', 'const stack = ["React", "Node.js"];', '', 'function build(features) {', '  return features.map(feature => ({', '    name: feature,', '    ready: true', '  }));', '}', 'build(stack);'],
      ['// Creative design', 'const theme = {', '  radius: 16,', '  primary: "#8CA6ED",', '  background: "#FFFFFF",', '  typography: "Inter"', '};', '', 'Object.freeze(theme);'],
      ['// Project analytics', 'const previous = 1000;', 'const current = 1482;', '', 'const growth =', '  ((current - previous)', '    / previous) * 100;', '', 'console.log(growth.toFixed(1));'],
      ['// Project delivery', 'const tasks = [true, true, true];', '', 'const completed =', '  tasks.every(task => task);', '', 'if (completed) {', '  console.log("Ready to launch!");', '}']
    ];

    function renderCode(lines) {
      codearea.replaceChildren();
      lines.forEach(function (line, i) {
        var row = el('div', 'line');
        row.style.animationDelay = (i * 55) + 'ms';
        row.appendChild(el('span', 'num', String(i + 1)));
        var content = el('span');
        line.split(/("[^"]*"|'[^']*'|\b(?:const|function|return|if|true)\b|\b\d+(?:\.\d+)?\b)/g).forEach(function (t) {
          var s = el('span', null, t);
          if (t.charAt(0) === '"' || t.charAt(0) === "'") s.className = 'green';
          else if (/^(const|function|return|if|true)$/.test(t)) s.className = 'purple';
          else if (/^\d/.test(t)) s.className = 'orange';
          content.appendChild(s);
        });
        if (i === lines.length - 1) content.appendChild(el('span', 'caret'));
        row.appendChild(content);
        codearea.appendChild(row);
      });
    }
    renderCode(initial);

    // Smooth cinematic number count-ups for metric (+48.2%) and progress (100%)
    var reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      metricEl.textContent = '+48.2%';
      pctEl.textContent = '100%';
    } else {
      var startTs = performance.now();
      var dur = 1500;
      (function tick(nowTs) {
        var p = Math.min(1, (nowTs - startTs) / dur);
        var e = 1 - Math.pow(1 - p, 3);
        metricEl.textContent = '+' + (48.2 * e).toFixed(1) + '%';
        pctEl.textContent = Math.round(100 * e) + '%';
        if (p < 1) requestAnimationFrame(tick);
      })(startTs);
    }

    var current = -1;
    var cards = [g1, g2, g3, g4];
    cards.forEach(function (b) {
      b.addEventListener('click', function () {
        var n = Number(b.getAttribute('data-card'));
        current = current === n ? -1 : n;
        cards.forEach(function (c) {
          var active = Number(c.getAttribute('data-card')) === current;
          c.classList.toggle('active', active);
          c.setAttribute('aria-pressed', String(active));
        });
        renderCode(current === -1 ? initial : snippets[current]);
      });
    });

    return {
      el: root,
      destroy: function () { if (ro) ro.disconnect(); }
    };
  };
})();
