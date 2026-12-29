/* =========================================================================
   RE World: the man climbing the Journey staircase (about.html)
   Every footfall is planned from the real step positions, so the feet land
   on the stairs at any screen size. Without JavaScript, or with reduced
   motion, the staircase simply shows finished.
   ========================================================================= */
(function () {
  "use strict";
  const root = document.getElementById("journey");
  if (!root) return;
  const stage = root.querySelector(".re-climb__stage");
  const items = [...stage.querySelectorAll("li")];
  const blocks = items.map((li) => li.querySelector(".re-climb__block"));
  const button = root.querySelector(".re-climb__btn");
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const NS = "http://www.w3.org/2000/svg";
  const PACE = 270; // milliseconds per footstep

  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "re-climb__man");
  svg.setAttribute("aria-hidden", "true");
  // Units: the figure is about 112 tall, feet at y = 0, facing right.
  svg.innerHTML =
    '<g data-p="flag"><path d="M0 0V-96" stroke="#fff" stroke-width="3" stroke-linecap="round"/><path d="M1-95h44l-9 13 9 13H1z" fill="#CA2026"/><text x="7" y="-76" fill="#fff" font-family="Archivo Narrow,Arial Narrow,sans-serif" font-weight="700" font-size="18">RE</text></g>' +
    '<g data-p="man" fill="none" stroke-linecap="round" stroke-linejoin="round">' +
    '<path data-p="armB" stroke="#B9B6B1" stroke-width="7"/>' +
    '<path data-p="legB" stroke="#A3A09B" stroke-width="10"/><path data-p="shoeB" stroke="#1E1D1D" stroke-width="7"/>' +
    '<path data-p="legF" stroke="#DAD7D2" stroke-width="10"/><path data-p="shoeF" stroke="#1E1D1D" stroke-width="7"/>' +
    '<g data-p="body"><path d="M0-4 3-32" stroke="#CA2026" stroke-width="19"/><path d="M-9-13 10-11" stroke="#fff" stroke-width="3.5" stroke-linecap="butt"/>' +
    '<path d="M4-40v-5" stroke="#B87A55" stroke-width="7"/><circle cx="6" cy="-52" r="9" fill="#C98B64"/>' +
    '<path d="M-5-54a11 11 0 0 1 22 0z" fill="#fff"/><path d="M-5-54h27" stroke="#fff" stroke-width="3"/></g>' +
    '<path data-p="armF" stroke="#F5F4F1" stroke-width="7"/><circle data-p="hand" r="4" fill="#C98B64"/></g>';
  stage.appendChild(svg);
  const part = {};
  svg.querySelectorAll("[data-p]").forEach((el) => { part[el.dataset.p] = el; });

  const THIGH = 25, SHIN = 25, UPPER = 15, FORE = 14;
  let scale, plants, reached;

  // Turn the staircase as laid out now into a list of footfalls.
  function measure() {
    const css = getComputedStyle(stage);
    const px = (name) => parseFloat(css.getPropertyValue(name));
    const box = stage.getBoundingClientRect();
    const tread = px("--tread"), rise = px("--rise"), man = px("--man");
    scale = Math.min(1.05, (man - 8) / 116);
    const stride = 27 * scale;
    plants = []; reached = [];
    blocks.forEach((block, i) => {
      const r = block.getBoundingClientRect();
      const left = r.left - box.left, y = r.top - box.top, last = i === blocks.length - 1;
      const from = left + (i ? tread * 0.6 : r.width * 0.12);
      const to = last ? left + r.width * 0.42 : r.right - box.left - 3 * tread - stride * 0.4;
      const n = Math.max(1, Math.round((to - from) / stride));
      reached.push(plants.length);
      for (let k = 0; k <= n; k++) plants.push({ x: from + ((to - from) * k) / n, y });
      if (!last) for (let k = 0; k < 3; k++) plants.push({ x: r.right - box.left - (2.5 - k) * tread, y: y - ((k + 1) * rise) / 4 });
      else part.flag.setAttribute("transform", "translate(" + (left + r.width * 0.68) + " " + y + ") scale(" + scale * 1.1 + ")");
    });
    // Bring both feet together at the top.
    const end = plants[plants.length - 1];
    plants.push({ x: end.x + 5 * scale, y: end.y });
  }

  // Middle joint of a two-part limb; side picks which way it bends.
  function joint(ax, ay, bx, by, l1, l2, side) {
    const dx = bx - ax, dy = by - ay;
    const d = Math.min(Math.hypot(dx, dy) || 0.01, l1 + l2 - 0.01);
    const a = Math.atan2(dy, dx) + side * Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))));
    return [ax + l1 * Math.cos(a), ay + l1 * Math.sin(a)];
  }
  const line = (...p) => "M" + p.map((q) => q[0].toFixed(1) + " " + q[1].toFixed(1)).join("L");

  // pos: whole part = footsteps taken, fraction = progress through the next one. cheer: 0 to 1.
  function draw(pos, cheer) {
    const lastStep = plants.length - 2;
    const n = Math.min(Math.floor(pos), lastStep);
    const t = Math.min(1, pos - n);
    const stand = plants[n], prev = plants[Math.max(0, n - 1)], next = plants[n + 1];
    const e = t * t * (3 - 2 * t);
    const climb = Math.max(0, prev.y - next.y) / scale;
    const lift = Math.sin(Math.PI * t) * (9 + climb * 0.35) * scale;
    // Rise early in the swing so the toe clears the edge of the stair.
    const swing = { x: prev.x + (next.x - prev.x) * e, y: prev.y + (next.y - prev.y) * Math.min(1, e * 1.5) - lift };
    const x0 = (prev.x + stand.x) / 2, x1 = (stand.x + next.x) / 2;
    const y0 = (prev.y + stand.y) / 2, y1 = (stand.y + next.y) / 2;
    const ox = x0 + (x1 - x0) * t, oy = y0 + (y1 - y0) * t;
    part.man.setAttribute("transform", "translate(" + ox + " " + oy + ") scale(" + scale + ")");
    const local = (q) => [(q.x - ox) / scale, (q.y - oy) / scale];
    const a = local(stand), b = local(swing);
    const feet = n % 2 ? [b, a] : [a, b]; // front foot, back foot
    const hip = [0, -51 + Math.abs(Math.cos(Math.PI * t)) * 2.5 * (1 - cheer) - 4.5 * cheer]; // stands tall at the top
    ["F", "B"].forEach((side, k) => {
      const ankle = [feet[k][0] - 1, feet[k][1] - 6];
      const knee = joint(hip[0], hip[1], ankle[0], ankle[1], THIGH, SHIN, -1);
      part["leg" + side].setAttribute("d", line(hip, knee, ankle));
      part["shoe" + side].setAttribute("d", line([feet[k][0] - 2, feet[k][1] - 3.5], [feet[k][0] + 6, feet[k][1] - 3.5]));
    });
    part.body.setAttribute("transform", "translate(" + hip[0] + " " + hip[1] + ") rotate(" + (5 * (1 - cheer)) + ")");
    // Arms swing opposite to the legs.
    const shoulder = [hip[0] + 4, hip[1] - 32];
    const reach = Math.max(-1, Math.min(1, (feet[0][0] - feet[1][0]) / 45));
    [["armF", -reach], ["armB", reach]].forEach(([name, s], k) => {
      let u = Math.PI / 2 - s * 0.75, f = u - 0.55;
      if (k === 0) { u += (-0.45 - u) * cheer; f += (-1.25 - f) * cheer; }
      const elbow = [shoulder[0] + UPPER * Math.cos(u), shoulder[1] + UPPER * Math.sin(u)];
      const hand = [elbow[0] + FORE * Math.cos(f), elbow[1] + FORE * Math.sin(f)];
      part[name].setAttribute("d", line(shoulder, elbow, hand));
      if (k === 0) { part.hand.setAttribute("cx", hand[0]); part.hand.setAttribute("cy", hand[1]); }
    });
    items.forEach((li, i) => li.classList.toggle("is-on", pos >= reached[i]));
  }

  let clock = 0, lastTime = 0, frame = 0, paused = false, visible = false, done = false;

  function tick(now) {
    frame = 0;
    clock += Math.max(0, Math.min(50, now - lastTime)); // the first frame can predate run()
    lastTime = now;
    const end = plants.length - 1;
    const pos = Math.min(end, clock / PACE);
    const cheer = Math.max(0, Math.min(1, (clock - end * PACE) / 400));
    draw(pos, cheer);
    if (cheer < 1) return run();
    done = true;
    button.textContent = "Play again";
  }
  function run() {
    if (frame || paused || done || !visible) return;
    lastTime = performance.now();
    frame = requestAnimationFrame(tick);
  }

  measure();
  window.addEventListener("resize", () => {
    const share = clock / ((plants.length - 1) * PACE);
    measure();
    if (!done && !reduced) clock = share * (plants.length - 1) * PACE;
    if (done || reduced) draw(plants.length - 1, 1); else draw(Math.min(plants.length - 1, clock / PACE), 0);
  }, { passive: true });

  if (reduced) { draw(plants.length - 1, 1); return; }

  root.classList.add("is-climbing");
  draw(0, 0);
  button.hidden = false;
  button.addEventListener("click", () => {
    if (done) { done = paused = false; clock = 0; }
    else paused = !paused;
    button.textContent = paused ? "Play" : "Pause";
    run();
  });
  // Walk only while the staircase is on screen.
  new IntersectionObserver((entries) => {
    visible = entries[entries.length - 1].isIntersecting;
    run();
  }, { threshold: 0.35 }).observe(stage);
})();
