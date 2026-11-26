/* Amorphous gooey metaball liquid background matched to Freelanze's gray palette. */
(function () {
  'use strict';

  var mouseEl = document.getElementById('lb-m');
  if (!mouseEl) return;

  var blobs = [
    { el: document.getElementById('lb-0'), x: [14, 42, 22], y: [18, 44, 14], rx: 24, ry: 16, d: 18, phase: 0.4, speed: 0.35 },
    { el: document.getElementById('lb-1'), x: [84, 56, 88], y: [24, 56, 28], rx: 26, ry: 17, d: 23, phase: 1.9, speed: 0.28 },
    { el: document.getElementById('lb-2'), x: [48, 24, 66], y: [86, 62, 90], rx: 28, ry: 18, d: 27, phase: 3.3, speed: 0.31 },
    { el: document.getElementById('lb-3'), x: [90, 68, 94], y: [82, 70, 54], rx: 19, ry: 13, d: 21, phase: 4.8, speed: 0.38 }
  ];

  var reduced = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

  var tx = 50, ty = 50;
  var sx = 50, sy = 50;
  var vx = 0, vy = 0;
  var stiffness = 40;
  var damping = 18;

  if (!reduced) {
    window.addEventListener('pointermove', function (e) {
      tx = (e.clientX / Math.max(1, window.innerWidth)) * 100;
      ty = (e.clientY / Math.max(1, window.innerHeight)) * 100;
    }, { passive: true });
  }

  function easeInOut(t) {
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  }

  function sampleKeyframes(keys, p) {
    var seg = p * (keys.length - 1);
    var i = Math.min(keys.length - 2, Math.floor(seg));
    var f = easeInOut(seg - i);
    return keys[i] + (keys[i + 1] - keys[i]) * f;
  }

  // Build a smooth closed Catmull-Rom spline with organic multi-harmonic radii (no circular silhouette)
  var N = 8;
  var ptsX = new Float64Array(N);
  var ptsY = new Float64Array(N);

  function buildOrganicPath(cx, cy, rx, ry, t, phase, rot) {
    var cosR = Math.cos(rot);
    var sinR = Math.sin(rot);
    for (var i = 0; i < N; i++) {
      var a = (i / N) * Math.PI * 2;
      var wobble =
        1 +
        0.26 * Math.sin(a * 2 + t + phase) +
        0.18 * Math.cos(a * 3 - t * 1.3 + phase * 1.7) +
        0.10 * Math.sin(a * 4 + t * 0.8 - phase);
      var lx = Math.cos(a) * rx * wobble;
      var ly = Math.sin(a) * ry * wobble;
      ptsX[i] = cx + lx * cosR - ly * sinR;
      ptsY[i] = cy + lx * sinR + ly * cosR;
    }

    var d = 'M' + ptsX[0].toFixed(2) + ',' + ptsY[0].toFixed(2);
    for (var j = 0; j < N; j++) {
      var p0x = ptsX[(j - 1 + N) % N];
      var p0y = ptsY[(j - 1 + N) % N];
      var p1x = ptsX[j];
      var p1y = ptsY[j];
      var p2x = ptsX[(j + 1) % N];
      var p2y = ptsY[(j + 1) % N];
      var p3x = ptsX[(j + 2) % N];
      var p3y = ptsY[(j + 2) % N];

      var c1x = p1x + (p2x - p0x) / 6;
      var c1y = p1y + (p2y - p0y) / 6;
      var c2x = p2x - (p3x - p1x) / 6;
      var c2y = p2y - (p3y - p1y) / 6;

      d += 'C' + c1x.toFixed(2) + ',' + c1y.toFixed(2) + ' ' +
        c2x.toFixed(2) + ',' + c2y.toFixed(2) + ' ' +
        p2x.toFixed(2) + ',' + p2y.toFixed(2);
    }
    return d + 'Z';
  }

  function renderStatic() {
    for (var i = 0; i < blobs.length; i++) {
      var b = blobs[i];
      if (!b.el) continue;
      b.el.setAttribute('d', buildOrganicPath(b.x[0], b.y[0], b.rx, b.ry, 0, b.phase, b.phase * 0.5));
    }
    mouseEl.setAttribute('d', buildOrganicPath(50, 50, 12, 8, 0, 2.2, 0.4));
  }

  renderStatic();
  if (reduced) return;

  var start = performance.now();
  var last = start;

  function tick(now) {
    requestAnimationFrame(tick);
    if (document.hidden) {
      last = now;
      return;
    }

    var dt = Math.min(0.05, Math.max(0.001, (now - last) * 0.001));
    last = now;
    var elapsed = (now - start) * 0.001;

    for (var i = 0; i < blobs.length; i++) {
      var b = blobs[i];
      if (!b.el) continue;
      var cycle = (elapsed / b.d) % 2;
      var p = cycle <= 1 ? cycle : 2 - cycle;
      var cx = sampleKeyframes(b.x, p);
      var cy = sampleKeyframes(b.y, p);
      var rot = b.phase * 0.5 + elapsed * 0.06 * (i % 2 === 0 ? 1 : -1);
      b.el.setAttribute('d', buildOrganicPath(cx, cy, b.rx, b.ry, elapsed * b.speed, b.phase, rot));
    }

    var ax = (tx - sx) * stiffness - vx * damping;
    var ay = (ty - sy) * stiffness - vy * damping;
    vx += ax * dt;
    vy += ay * dt;
    sx += vx * dt;
    sy += vy * dt;

    var speed = Math.min(1.8, Math.hypot(vx, vy) * 0.02);
    var angle = Math.atan2(vy, vx);
    mouseEl.setAttribute(
      'd',
      buildOrganicPath(sx, sy, 11 + speed * 4, 8 - speed * 1.2, elapsed * 0.65, 2.2, angle)
    );
  }

  requestAnimationFrame(tick);
})();
