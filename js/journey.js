/* =========================================================================
   RE World: the Journey staircase (about.html)
   A man climbs the job site from the first landing to the last. Machines
   start up as he passes, and a scissor lift takes him up the final stretch.
   Every footfall is planned from the real step positions, so the feet land
   on the stairs at any screen size. The whole scene is a function of one
   clock: render(ms). Without JavaScript the text shows in full; with
   reduced motion the finished scene is shown still.
   ========================================================================= */
(function () {
  "use strict";
  const root = document.getElementById("journey");
  if (!root) return;
  const stage = root.querySelector(".re-climb__stage");
  const items = [...stage.querySelectorAll(".re-climb__steps > li")];
  const blocks = items.map((li) => li.querySelector(".re-climb__block"));
  const years = items.map((li) => parseInt(li.querySelector("time").textContent, 10));
  const button = root.querySelector(".re-climb__btn");
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const NS = "http://www.w3.org/2000/svg";
  const PACE = 215, RIDE = 1900, WAIT = 250, FINISH = 1100, START = 700; // milliseconds
  const RED = "#CA2026";

  const clamp = (v) => Math.max(0, Math.min(1, v));
  const ease = (t) => t * t * (3 - 2 * t);
  const num = (v) => v.toFixed(1);
  const line = (...p) => "M" + p.map((q) => num(q[0]) + " " + num(q[1])).join("L");
  const at = (x, y, s) => "translate(" + num(x) + " " + num(y) + ") scale(" + s.toFixed(3) + ")";

  function layer(html, before) {
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("class", "re-climb__art");
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = html;
    stage.insertBefore(svg, before);
    return svg;
  }

  // Behind the stairs: a tower crane and a building frame in faint blueprint lines.
  const back = layer('<g fill="none" stroke="#fff" stroke-opacity=".17" stroke-width="1.5"><path data-p="site"/><path data-p="hook" stroke-opacity=".4"/></g>', stage.firstChild);
  const plank = (y, label, dir) => {
    const x = dir > 0 ? -6 : 6;
    return '<g data-sign><path d="M' + x + " " + y + "h" + (label.length > 9 ? 68 : 58) * dir + "l" + 8 * dir + " 8l" + -8 * dir + " 8H" + x + 'z" fill="#3A3939"/><text x="' + (dir > 0 ? -1 : 1) + '" y="' + (y + 11.8) + '" text-anchor="' + (dir > 0 ? "start" : "end") + '" fill="#fff" stroke="none" font-family="Archivo Narrow,Arial Narrow,sans-serif" font-weight="600" font-size="11">' + label + "</text></g>";
  };
  // Units: the figure is about 112 tall, feet at y = 0, facing right.
  const front = layer(
    '<g fill="none" stroke="#fff" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round">' +
      // 2017 Navi Mumbai: its towers, and a flamingo from the Thane Creek wetlands
      '<g data-p="m0"><path data-p="gate" pathLength="1" stroke-dasharray="1" d="M-49 0V-52H-31V0M-31-34H-29V-78L-20-86-11-78V0M-11-46H6V0M-43-42h6M-43-32h6M-43-22h6M-43-12h6M-23-68h6M-23-56h6M-23-44h6M-23-32h6M-23-20h6M-5-36h5M-5-26h5M-5-16h5"/>' +
        '<path data-p="bird" pathLength="1" stroke-dasharray="1" stroke="#FFB3B5" stroke-width="2.6" d="M29 0V-32M29-16L37-22 30-29M23 0H33M13-36Q22-52 36-47C46-43 42-31 30-31Q20-31 13-36M39-44C52-52 30-62 36-73Q41-80 47-74L49-66 45-69"/></g>' +
      // 2018 fleet growth: a scissor lift and a truck-mounted lift, 2020 Niftylift: a boom
      '<g data-p="m1"><path data-p="stack1"/><path data-p="deck1" stroke="' + RED + '" stroke-width="3"/></g>' +
      '<g data-p="truck"><path d="M-50-13H18V-21H-50zM18-13V-37H33L44-25V-13zM24-31H31L37-25H24zM-43-21v-7h16v7M-36-11.5a5.5 5.5 0 1 0 .1 0M32-11.5a5.5 5.5 0 1 0 .1 0" fill="#4A4949"/><path data-p="truckBoom" stroke-width="4"/><path data-p="truckCage" stroke="' + RED + '" stroke-width="3"/></g>' +
      '<g data-p="m2"><path data-p="base"/><path data-p="boom" stroke-width="4"/><path data-p="cage" stroke="' + RED + '" stroke-width="3"/></g>' +
      // 2022: a signpost to the four countries, and a spider lift
      '<g data-p="m3"><path d="M0 0V-117M-9 0H9" stroke-width="3"/>' + plank(-113, "DUBAI", 1) + plank(-95, "USA", -1) + plank(-77, "SRI LANKA", 1) + plank(-59, "BANGLADESH", -1) + "</g>" +
      '<g data-p="spider"><path data-p="legs"/><path d="M-14-11H14V-22H-14zM-11-9H11a3.8 3.8 0 0 1 0 7.6H-11a3.8 3.8 0 0 1 0-7.6" fill="#4A4949"/><path data-p="spiderBoom" stroke-width="3.6"/><path data-p="spiderCage" stroke="' + RED + '" stroke-width="3"/></g>' +
      '<g data-p="lift"><path data-p="stack" stroke="#DAD7D2"/><path data-p="deck" stroke="' + RED + '" stroke-width="4"/><path data-p="rail" stroke="' + RED + '" stroke-width="2.4"/></g>' +
    "</g>" +
    '<g data-p="flag"><path d="M0 0V-100" stroke="#fff" stroke-width="3" stroke-linecap="round"/><g data-p="cloth"><path d="M1-99h44l-9 13 9 13H1z" fill="' + RED + '"/><text x="7" y="-80" fill="#fff" font-family="Archivo Narrow,Arial Narrow,sans-serif" font-weight="700" font-size="18">RE</text></g></g>' +
    '<g data-p="man" fill="none" stroke-linecap="round" stroke-linejoin="round">' +
      '<path data-p="armB" stroke="#B9B6B1" stroke-width="7"/>' +
      '<path data-p="legB" stroke="#A3A09B" stroke-width="10"/><path data-p="shoeB" stroke="#1E1D1D" stroke-width="7"/>' +
      '<path data-p="legF" stroke="#DAD7D2" stroke-width="10"/><path data-p="shoeF" stroke="#1E1D1D" stroke-width="7"/>' +
      '<g data-p="body"><path d="M0-4 3-32" stroke="' + RED + '" stroke-width="19"/><path d="M-9-13 10-11" stroke="#fff" stroke-width="3.5" stroke-linecap="butt"/>' +
      '<path d="M4-40v-5" stroke="#B87A55" stroke-width="7"/><circle cx="6" cy="-52" r="9" fill="#C98B64"/>' +
      '<path d="M-5-54a11 11 0 0 1 22 0z" fill="#fff"/><path d="M-5-54h27" stroke="#fff" stroke-width="3"/></g>' +
      '<path data-p="armF" stroke="#F5F4F1" stroke-width="7"/><circle data-p="hand" r="4" fill="#C98B64"/></g>' +
    // The year tag above him, like the height tags on the home page
    '<g data-p="tag"><path d="M-23-24H23V-3H5L0 3-5-3H-23z" fill="' + RED + '"/><text data-p="year" y="-8.5" text-anchor="middle" fill="#fff" font-family="IBM Plex Mono,monospace" font-weight="500" font-size="14"></text></g>', null);
  const part = {};
  stage.querySelectorAll("[data-p]").forEach((el) => { part[el.dataset.p] = el; });
  const signs = [...front.querySelectorAll("[data-sign]")];
  const set = (name, d) => part[name].setAttribute("d", d);
  const move = (name, x, y, s) => part[name].setAttribute("transform", at(x, y, s));

  const THIGH = 25, SHIN = 25, UPPER = 15, FORE = 14, DECK = 17;
  let scale, walk, exit, times, total, lift, jib;

  // Turn the staircase as laid out now into footfalls and a timetable.
  function measure() {
    const css = getComputedStyle(stage);
    const px = (name) => parseFloat(css.getPropertyValue(name));
    const box = stage.getBoundingClientRect();
    const tread = px("--tread"), rise = px("--rise");
    scale = Math.min(1.05, (px("--man") - 26) / 122);
    const stride = 27 * scale, wide = 74 * scale;
    walk = []; exit = [];
    const reached = [];
    const stroll = (list, from, to, y) => {
      const n = Math.max(1, Math.round((to - from) / stride));
      for (let k = 0; k <= n; k++) list.push({ x: from + ((to - from) * k) / n, y: y });
    };
    const rect = blocks.map((b) => {
      const r = b.getBoundingClientRect();
      return { l: r.left - box.left, r: r.right - box.left, w: r.width, y: r.top - box.top };
    });
    rect.slice(0, 4).forEach((r, i) => {
      const gap = i < 3 ? 3 * tread : wide;
      reached.push(walk.length);
      stroll(walk, r.l + (i ? tread * 0.6 : r.w * 0.1), r.r - gap - stride * 0.45, r.y);
      if (i < 3) for (let k = 0; k < 3; k++) walk.push({ x: r.r - (2.5 - k) * tread, y: r.y - ((k + 1) * rise) / 4 });
      const narrow = r.w < 90;
      const room = r.w - gap, mid = r.l + room / 2, y = r.y - 1;
      // Width of the drawing on each landing; the signs may lean out over the stairs before them.
      const size = [100, 168, 116, 166][i], spare = [gap * 0.4, 0, 9999, 44][i];
      const art = Math.min(scale * (narrow ? 0.72 : 1), narrow && i ? 9 : (room + spare) / size);
      if (i === 1) {
        move("m1", mid - 54 * art, y, art);
        move("truck", mid + (narrow ? 0 : 34 * art), y, art);
      } else if (i === 3) {
        const post = r.l + room - 96 * art;
        move("m3", post, y, art);
        move("spider", narrow ? mid : post + 42 * art, y, art);
        signs.forEach((g) => { g.lastChild.style.display = art < 0.85 ? "none" : ""; });
      } else move("m" + i, mid, y, art);
      // A phone has room for one machine per landing; the lift he rides is the scissor lift.
      if (i === 1 || i === 3) part["m" + i].style.display = narrow ? "none" : "";
    });
    const low = rect[3], top = rect[4];
    lift = { x: low.r - wide / 2 - 2 * scale, y: low.y, from: DECK, to: (low.y - top.y) / scale };
    const deckY = low.y - DECK * scale;
    walk.push({ x: lift.x - 8 * scale, y: deckY }, { x: lift.x + 4 * scale, y: deckY }, { x: lift.x - 1 * scale, y: deckY });
    exit.push({ x: lift.x + 1 * scale, y: top.y });
    stroll(exit, top.l + 10 * scale, top.l + top.w * (top.w < 90 ? 0.3 : 0.42), top.y);
    exit.push({ x: exit[exit.length - 1].x + 5 * scale, y: top.y });
    move("flag", top.l + top.w * (top.w < 90 ? 0.74 : 0.68), top.y, scale);

    const aboard = START + (walk.length - 1) * PACE;
    times = reached.map((n) => (n ? START + n * PACE : 0));
    times.push(aboard + WAIT * 2 + RIDE + PACE);
    lift.start = aboard + WAIT;
    lift.off = aboard + WAIT * 2 + RIDE;
    total = lift.off + (exit.length - 1) * PACE + FINISH;

    // Backdrop, only where there is open space above the stairs.
    const W = box.width, roomy = W > 850;
    back.style.display = roomy ? "" : "none";
    if (roomy) {
      const m = W * 0.44, y = 46, foot = rect[2].y, r = W * 0.735, bx = W * 0.6, step = W * 0.04;
      let d = "M" + (m - 7) + " " + foot + "V" + y + "M" + (m + 7) + " " + foot + "V" + y;
      for (let k = y; k < foot - 14; k += 14) d += "M" + (m - 7) + " " + k + "l14 14M" + (m + 7) + " " + k + "l-14 14";
      d += "M" + (m - 80) + " " + y + "H" + r + "M" + (m - 80) + " " + (y + 12) + "H" + r + "V" + y + "M" + (m - 80) + " " + y + "v26h26v-14";
      for (let k = m + 7; k < r - 12; k += 12) d += "M" + k + " " + (y + 12) + "l6-12 6 12";
      d += "M" + m + " " + (y - 30) + "L" + (m - 74) + " " + y + "M" + m + " " + (y - 30) + "L" + (r - 40) + " " + y + "M" + (m - 7) + " " + y + "L" + m + " " + (y - 30) + "l7 30";
      for (let c = 0; c < 5; c++) d += "M" + (bx + c * step) + " " + low.y + "V" + (150 + (c > 2 ? 46 : 0));
      for (let f = 0; f * 46 + 150 < low.y; f++) d += "M" + bx + " " + (150 + f * 46) + "H" + (bx + step * (f ? 4 : 2));
      set("site", d);
      jib = { from: m + 40, to: r - 30, y: y + 12 };
    } else jib = null;
  }

  // Middle joint of a two-part limb; side picks which way it bends.
  function joint(ax, ay, bx, by, l1, l2, side) {
    const dx = bx - ax, dy = by - ay;
    const d = Math.min(Math.hypot(dx, dy) || 0.01, l1 + l2 - 0.01);
    const a = Math.atan2(dy, dx) + side * Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))));
    return [ax + l1 * Math.cos(a), ay + l1 * Math.sin(a)];
  }

  // steps: footfalls. pos: whole part = steps taken, fraction = progress through the next one.
  // rest: 0 walking, 1 standing tall. wave: 0 to 1. up: how far the lift has carried him.
  function drawMan(steps, pos, rest, wave, up) {
    const n = Math.min(Math.floor(pos), steps.length - 2);
    const t = Math.min(1, pos - n), e = ease(t);
    const stand = steps[n], prev = steps[Math.max(0, n - 1)], next = steps[n + 1];
    const climb = Math.max(0, prev.y - next.y) / scale;
    const raise = Math.sin(Math.PI * t) * (Math.min(9, Math.abs(next.x - prev.x) / scale) + climb * 0.35) * scale;
    // Rise early in the swing so the toe clears the edge of the stair.
    const swing = { x: prev.x + (next.x - prev.x) * e, y: prev.y + (next.y - prev.y) * Math.min(1, e * 1.5) - raise };
    const x0 = (prev.x + stand.x) / 2, x1 = (stand.x + next.x) / 2;
    const y0 = (prev.y + stand.y) / 2, y1 = (stand.y + next.y) / 2;
    const ox = x0 + (x1 - x0) * t, oy = y0 + (y1 - y0) * t;
    move("man", ox, oy - up, scale);
    const local = (q) => [(q.x - ox) / scale, (q.y - oy) / scale];
    const a = local(stand), b = local(swing);
    const feet = n % 2 ? [b, a] : [a, b]; // front foot, back foot
    const hip = [0, -51 + Math.abs(Math.cos(Math.PI * t)) * 2.5 * (1 - rest) - 4.5 * rest];
    ["F", "B"].forEach((side, k) => {
      const ankle = [feet[k][0] - 1, feet[k][1] - 6];
      const knee = joint(hip[0], hip[1], ankle[0], ankle[1], THIGH, SHIN, -1);
      set("leg" + side, line(hip, knee, ankle));
      set("shoe" + side, line([feet[k][0] - 2, feet[k][1] - 3.5], [feet[k][0] + 6, feet[k][1] - 3.5]));
    });
    part.body.setAttribute("transform", "translate(" + num(hip[0]) + " " + num(hip[1]) + ") rotate(" + num(5 * (1 - rest)) + ")");
    // Arms swing opposite to the legs.
    const shoulder = [hip[0] + 4, hip[1] - 32];
    const reach = Math.max(-1, Math.min(1, (feet[0][0] - feet[1][0]) / 45));
    [["armF", -reach], ["armB", reach]].forEach(([name, s], k) => {
      let u = Math.PI / 2 - s * 0.75, f = u - 0.55;
      if (k === 0) { u += (-0.45 - u) * wave; f += (-1.25 - f) * wave; }
      const elbow = [shoulder[0] + UPPER * Math.cos(u), shoulder[1] + UPPER * Math.sin(u)];
      const hand = [elbow[0] + FORE * Math.cos(f), elbow[1] + FORE * Math.sin(f)];
      set(name, line(shoulder, elbow, hand));
      if (k === 0) { part.hand.setAttribute("cx", num(hand[0])); part.hand.setAttribute("cy", num(hand[1])); }
    });
    move("tag", ox + 5 * scale, oy - up - 124 * scale, Math.max(0.8, scale));
  }

  // Scissor lift of half-width w with its deck h above the ground; n pairs of arms.
  function scissor(w, h, n) {
    const bottom = -11, each = (h + bottom - 1) / n;
    let arms = "M" + -w + "-11H" + w + "V-5H" + -w + "zM" + (-w + 9) + "-3a3 3 0 1 0 .1 0M" + (w - 9) + "-3a3 3 0 1 0 .1 0";
    for (let k = 0; k < n; k++) {
      const y = bottom - k * each, x = w - 5;
      arms += line([-x, y], [x, y - each]) + line([x, y], [-x, y - each]);
    }
    return { arms: arms, deck: line([-w, -h], [w, -h]) };
  }
  const rails = (w, h, tall) => "M" + -w + " " + num(-h) + "v" + -tall + "H" + w + "v" + tall + "M" + -w + " " + num(-h - tall / 2) + "H" + w;

  function render(ms) {
    const on = items.map((li, i) => ms >= times[i]);
    items.forEach((li, i) => li.classList.toggle("is-on", on[i]));
    const go = (i, dur) => ease(clamp((ms - times[i]) / dur));

    // Machines wake up as he reaches them.
    ["gate", "bird"].forEach((name, k) => part[name].setAttribute("stroke-dashoffset", (1 - clamp((ms - k * 500) / 1400)).toFixed(3)));
    const high = 22 + 48 * go(1, 1300), small = scissor(24, high, 3);
    set("stack1", small.arms);
    set("deck1", small.deck + rails(24, high, 18));
    const cage = (tip) => "M" + num(tip[0]) + " " + num(tip[1] + 5) + "h16v-17h-16zm0-8.5h16";
    const mix = (p, a, b) => [a[0] + (b[0] - a[0]) * p, a[1] + (b[1] - a[1]) * p];
    const tr = go(1, 1900), truckTip = mix(tr, [30, -46], [32, -102]);
    set("truckBoom", line([-35, -28], mix(tr, [-4, -42], [-12, -74]), truckTip));
    set("truckCage", cage(truckTip));
    const sp = go(3, 1700), foot = 19 + 14 * sp, spiderTip = mix(sp, [12, -36], [34, -106]);
    set("legs", "M-12-17L" + num(-foot + 6) + "-21L" + num(-foot) + " 0M" + num(-foot - 4) + " 0h8M12-17L" + num(foot - 6) + "-21L" + num(foot) + " 0M" + num(foot - 4) + " 0h8");
    set("spiderBoom", line([0, -22], mix(sp, [-14, -34], [27, -54]), spiderTip));
    set("spiderCage", cage(spiderTip));
    const b = go(2, 1500);
    const elbow = [-20 + 14 * b, -24 - 38 * b], tip = [elbow[0] + 46 + 4 * b, elbow[1] + 6 - 30 * b];
    set("base", "M-44-10H4V-20H-44zM-34-6a4 4 0 1 0 .1 0M-6-6a4 4 0 1 0 .1 0M-32-20v-6h18v6");
    set("boom", line([-24, -26], elbow, tip));
    set("cage", "M" + num(tip[0]) + " " + num(tip[1] + 6) + "h18v-20h-18zm0-10h18");
    signs.forEach((g, k) => {
      const p = ease(clamp((ms - times[3] - k * 170) / 350));
      g.setAttribute("transform", "scale(" + p.toFixed(3) + " 1)");
    });
    [["m1", 1], ["truck", 1], ["m2", 2], ["m3", 3], ["spider", 3]].forEach(([m, k]) => part[m].setAttribute("opacity", (0.45 + 0.55 * go(k, 500)).toFixed(2)));

    // The lift waits low, rides up with him, and stays up.
    const ride = ease(clamp((ms - lift.start) / RIDE));
    const h = lift.from + (lift.to - lift.from) * ride;
    const s = scissor(35, h, 4);
    move("lift", lift.x, lift.y, scale);
    set("stack", s.arms); set("deck", s.deck); set("rail", rails(35, h, 34));

    if (ms < lift.off) {
      const pos = Math.max(0, Math.min(walk.length - 1, (ms - START) / PACE));
      const rest = pos === 0 ? 1 : pos < walk.length - 1 ? 0 : clamp((ms - lift.start + WAIT) / 250);
      drawMan(walk, pos, rest, 0, (h - lift.from) * scale);
    } else {
      const pos = Math.min(exit.length - 1, (ms - lift.off) / PACE);
      const done = clamp((ms - total + FINISH) / 450);
      drawMan(exit, pos, done, done, 0);
    }
    const raised = ease(clamp((ms - times[4]) / 900));
    part.cloth.setAttribute("transform", "translate(0 " + num(68 * (1 - raised)) + ")");

    let i = on.lastIndexOf(true);
    if (i < 0) i = 0;
    const next = Math.min(i + 1, 4);
    const share = next === i ? 0 : clamp((ms - times[i]) / (times[next] - times[i]));
    part.year.textContent = Math.floor(years[i] + (years[next] - years[i]) * share);
    if (jib) {
      const x = jib.from + (jib.to - jib.from) * ease(clamp(ms / total));
      set("hook", "M" + num(x - 8) + " " + jib.y + "h16M" + num(x) + " " + jib.y + "v46m0 0l-13 13h26zm-15 13h30v8h-30z");
    }
  }

  let clock = 0, lastTime = 0, frame = 0, paused = false, visible = false, done = false;

  function tick(now) {
    frame = 0;
    clock = Math.min(total, clock + Math.max(0, Math.min(50, now - lastTime))); // the first frame can predate run()
    lastTime = now;
    render(clock);
    if (clock < total) return run();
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
    const share = done || reduced ? 1 : clock / total;
    measure();
    clock = share * total;
    render(clock);
  }, { passive: true });

  if (reduced) { render(total); return; }

  root.classList.add("is-climbing");
  render(0);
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
