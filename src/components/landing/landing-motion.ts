/**
 * Motion for the landing page. `initLanding(root, copy)` wires every piece and returns the cleanup.
 * Pieces: flickering pixel grid on <canvas> (the page signature), a queue demo whose tasks move through
 * the real states, a terminal that types the real CLI commands, reveal on scroll and the mobile menu.
 * Everything pauses off screen and while the tab is hidden; prefers-reduced-motion keeps it static.
 * No dependencies. Ported from the prospect-local landing pipeline output (Astro, plain JS).
 */

export type QueueState = "pending" | "in_progress" | "in_review" | "completed";

export type LandingMotionCopy = {
  states: Record<QueueState, string>;
  tasks: { id: number; title: string; system: string }[];
  /** "PR #{{pr}} merged: 2 tasks completed" */
  merged: (pr: number) => string;
};

type Cleanup = () => void;

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function initLanding(root: HTMLElement | null, copy: LandingMotionCopy): Cleanup {
  if (!root) return () => {};
  const cleanups: Cleanup[] = [];
  root.classList.add("sx-js");

  cleanups.push(reveal(root));
  for (const c of root.querySelectorAll<HTMLCanvasElement>("canvas[data-pixels]")) {
    cleanups.push(pixels(c));
  }
  const queue = root.querySelector<HTMLElement>("[data-fila]");
  if (queue) cleanups.push(queueDemo(queue, copy));
  const term = root.querySelector<HTMLElement>("[data-terminal]");
  if (term) cleanups.push(terminal(term));
  const menu = root.querySelector<HTMLDetailsElement>("[data-menu]");
  if (menu) cleanups.push(mobileMenu(menu));

  return () => {
    for (const f of cleanups.splice(0)) {
      try {
        f();
      } catch {
        // Cleanup must never break unmounting.
      }
    }
  };
}

/* ---------------- reveal on scroll (once, opacity/transform only) ---------------- */
function reveal(root: HTMLElement): Cleanup {
  const targets = [...root.querySelectorAll<HTMLElement>("[data-reveal]")];
  if (reducedMotion() || !("IntersectionObserver" in window)) {
    targets.forEach((el) => el.classList.add("vis"));
    return () => {};
  }
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const el = e.target as HTMLElement;
        const siblings = el.parentElement
          ? [...el.parentElement.children].filter((x) => x.hasAttribute("data-reveal"))
          : [];
        const i = Math.max(0, siblings.indexOf(el));
        el.style.transitionDelay = Math.min(i, 5) * 70 + "ms";
        el.classList.add("vis");
        io.unobserve(el);
      }
    },
    { rootMargin: "0px 0px -10% 0px", threshold: 0.08 },
  );
  targets.forEach((el) => io.observe(el));
  return () => io.disconnect();
}

/* ---------------- mobile menu ----------------
 * <details> opens and closes by itself; we only close it when a section is picked, on outside
 * tap and on Escape. */
function mobileMenu(el: HTMLDetailsElement): Cleanup {
  const close = () => {
    el.open = false;
  };
  const onClick = (ev: MouseEvent) => {
    if ((ev.target as Element | null)?.closest("a")) close();
  };
  const onOutside = (ev: PointerEvent) => {
    if (el.open && !el.contains(ev.target as Node)) close();
  };
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key === "Escape") close();
  };
  el.addEventListener("click", onClick);
  document.addEventListener("pointerdown", onOutside);
  document.addEventListener("keydown", onKey);
  return () => {
    el.removeEventListener("click", onClick);
    document.removeEventListener("pointerdown", onOutside);
    document.removeEventListener("keydown", onKey);
  };
}

/* ---------------- pixel grid (canvas) ----------------
 * Gray squares of `cell` px with a `gap`, each with its own opacity that changes at random. Only the
 * cells that change are repainted (clearRect + fillRect), capped at ~24 fps. Cells near the pointer
 * light up and fade slowly. Edge fading is a per-cell weight computed once (data-fade), not a CSS
 * mask: mask-image over a full-screen canvas cost ~90% of the frame without a GPU. */
function pixels(canvas: HTMLCanvasElement): Cleanup {
  const ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) return () => {};
  const cell = Number(canvas.dataset.cell) || 4;
  const gap = Number(canvas.dataset.gap) || 2;
  const pitch = cell + gap;
  const maxA = Number(canvas.dataset.max) || 0.32; // max opacity of a cell
  const chance = Number(canvas.dataset.chance) || 0.18; // share of cells that change per second
  const radius = Number(canvas.dataset.raio) || 110; // pointer reach, px
  // data-fade: "radial fx fy rx ry" (center and radii as fractions of width/height) or
  // "linear-up" (full at the bottom, fading towards the top)
  const fade = (canvas.dataset.fade || "radial 0.78 0 1.3 1.1").split(/\s+/);
  const FPS = 24;
  const LEVELS = 32;
  const colors = Array.from(
    { length: LEVELS + 1 },
    (_, i) => `rgba(214,214,210,${(i / LEVELS).toFixed(3)})`,
  );

  let cols = 0;
  let rows = 0;
  let alpha = new Float32Array(0);
  let glow = new Float32Array(0);
  let marked = new Uint8Array(0);
  let weight = new Float32Array(0);
  let lit: number[] = [];
  let raf = 0;
  let last = 0;
  let onScreen = false;
  let stopped = reducedMotion();
  const pointer = { x: -1e4, y: -1e4, active: false };

  function paint(i: number) {
    const a = Math.min(1, (alpha[i] + glow[i]) * weight[i]);
    const x = (i % cols) * pitch;
    const y = ((i / cols) | 0) * pitch;
    ctx!.clearRect(x, y, cell, cell);
    if (a > 0.004) {
      ctx!.fillStyle = colors[Math.round(a * LEVELS)];
      ctx!.fillRect(x, y, cell, cell);
    }
  }

  function build() {
    const r = canvas.getBoundingClientRect();
    const W = Math.max(1, Math.round(r.width));
    const H = Math.max(1, Math.round(r.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    cols = Math.ceil(W / pitch);
    rows = Math.ceil(H / pitch);
    const n = cols * rows;
    alpha = new Float32Array(n);
    glow = new Float32Array(n);
    marked = new Uint8Array(n);
    weight = new Float32Array(n);
    lit = [];
    const smooth = (t: number) => {
      const u = Math.min(1, Math.max(0, t));
      return u * u * (3 - 2 * u);
    };
    for (let i = 0; i < n; i++) {
      alpha[i] = Math.random() * Math.random() * maxA; // more dark cells than bright ones
      const px = ((i % cols) * pitch + cell / 2) / W;
      const py = (((i / cols) | 0) * pitch + cell / 2) / H;
      if (fade[0] === "linear-up") {
        weight[i] = 1 - smooth((1 - py) / 0.95);
      } else {
        const dx = (px - Number(fade[1])) / Number(fade[3]);
        const dy = (py - Number(fade[2])) / Number(fade[4]);
        weight[i] = 1 - smooth((Math.sqrt(dx * dx + dy * dy) - 0.25) / 0.65);
      }
    }
    ctx!.clearRect(0, 0, W, H);
    for (let i = 0; i < n; i++) paint(i);
  }

  function frame(t: number) {
    raf = requestAnimationFrame(frame);
    const dt = t - last;
    if (dt < 1000 / FPS) return;
    last = t;
    const n = cols * rows;
    // 1) flicker: a share of the cells changes opacity
    const changes = Math.round((n * chance * Math.min(dt, 200)) / 1000);
    for (let k = 0; k < changes; k++) {
      const i = (Math.random() * n) | 0;
      alpha[i] = Math.random() * Math.random() * maxA;
      paint(i);
    }
    // 2) pointer: cells inside the radius light up
    if (pointer.active) {
      const c0 = Math.max(0, ((pointer.x - radius) / pitch) | 0);
      const c1 = Math.min(cols - 1, ((pointer.x + radius) / pitch) | 0);
      const r0 = Math.max(0, ((pointer.y - radius) / pitch) | 0);
      const r1 = Math.min(rows - 1, ((pointer.y + radius) / pitch) | 0);
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const dx = c * pitch + cell / 2 - pointer.x;
          const dy = r * pitch + cell / 2 - pointer.y;
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d > radius) continue;
          const i = r * cols + c;
          const b = (1 - d / radius) * 0.45;
          if (b > glow[i]) glow[i] = b;
          if (!marked[i]) {
            marked[i] = 1;
            lit.push(i);
          }
        }
      }
    }
    // 3) slowly dim what lit up
    if (lit.length) {
      const alive: number[] = [];
      for (const i of lit) {
        glow[i] *= 0.86;
        if (glow[i] < 0.01) {
          glow[i] = 0;
          marked[i] = 0;
        } else {
          alive.push(i);
        }
        paint(i);
      }
      lit = alive;
    }
  }

  function start() {
    if (raf || stopped || !onScreen || document.hidden) return;
    last = 0;
    raf = requestAnimationFrame(frame);
  }
  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  const io = new IntersectionObserver(
    ([e]) => {
      onScreen = e.isIntersecting;
      if (onScreen) start();
      else stop();
    },
    { threshold: 0.01 },
  );
  io.observe(canvas);
  const onVisibility = () => (document.hidden ? stop() : start());
  document.addEventListener("visibilitychange", onVisibility);
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  const onMq = () => {
    stopped = mq.matches;
    if (stopped) stop();
    else start();
  };
  mq.addEventListener("change", onMq);

  // The canvas has pointer-events:none, so the pointer is tracked on its parent.
  const parent = canvas.parentElement || canvas;
  const onMove = (ev: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    pointer.x = ev.clientX - r.left;
    pointer.y = ev.clientY - r.top;
    pointer.active = true;
  };
  const onLeave = () => {
    pointer.active = false;
  };
  parent.addEventListener("pointermove", onMove, { passive: true });
  parent.addEventListener("pointerleave", onLeave, { passive: true });

  let resizeTimer = 0;
  const ro = new ResizeObserver(() => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(build, 120);
  });
  ro.observe(canvas);
  build();
  start();

  return () => {
    stop();
    io.disconnect();
    ro.disconnect();
    window.clearTimeout(resizeTimer);
    document.removeEventListener("visibilitychange", onVisibility);
    mq.removeEventListener("change", onMq);
    parent.removeEventListener("pointermove", onMove);
    parent.removeEventListener("pointerleave", onLeave);
  };
}

/* ---------------- queue demo: example tasks moving through the real states ----------------
 * Two agents claim two tasks, complete them with the same PR, the merge closes both and the queue
 * moves on. The server-rendered markup is the static frame (reduced motion and no JS). */
function queueDemo(el: HTMLElement, copy: LandingMotionCopy): Cleanup {
  if (reducedMotion()) return () => {};
  const list = el.querySelector<HTMLElement>("[data-fila-lista]");
  const term = el.querySelector<HTMLElement>("[data-fila-term]");
  if (!list || !term || copy.tasks.length < 4) return () => {};
  // Snapshot the server-rendered nodes so cleanup can hand React back exactly what it rendered.
  const initialList = [...list.childNodes];
  const initialTerm = [...term.childNodes];

  const tasks = copy.tasks;
  let base = 0;
  let pr = 318;
  let rows: HTMLLIElement[] = [];
  let timers: number[] = [];
  let onScreen = false;
  let running = false;
  let step = 0;

  function row(task: (typeof tasks)[number], state: QueueState): HTMLLIElement {
    const li = document.createElement("li");
    li.dataset.estado = state;
    const id = document.createElement("span");
    id.className = "sx-fila__id";
    id.textContent = `#${task.id}`;
    const title = document.createElement("span");
    title.className = "sx-fila__titulo";
    title.textContent = task.title;
    const sys = document.createElement("span");
    sys.className = "sx-fila__sis";
    sys.textContent = task.system;
    title.appendChild(sys);
    const st = document.createElement("span");
    st.className = "sx-estado";
    st.textContent = copy.states[state];
    li.append(id, title, st);
    return li;
  }
  function render() {
    rows = [0, 1, 2, 3].map((k) => row(tasks[(base + k) % tasks.length], "pending"));
    list!.replaceChildren(...rows);
    term!.replaceChildren();
  }
  function setState(k: number, state: QueueState) {
    const li = rows[k];
    if (!li) return;
    li.dataset.estado = state;
    const label = li.querySelector(".sx-estado");
    if (label) label.textContent = copy.states[state];
  }
  function line(cls: string, text: string) {
    const s = document.createElement("span");
    s.className = "sx-l " + cls;
    s.textContent = text;
    term!.appendChild(s);
    while (term!.children.length > 3) term!.removeChild(term!.firstChild!);
  }
  const idAt = (k: number) => tasks[(base + k) % tasks.length].id;
  const script: (() => void)[] = [
    () => {
      setState(0, "in_progress");
      line("sx-l--cmd", `sturnix claim ${idAt(0)} --agent claude-code`);
    },
    () => {
      setState(1, "in_progress");
      line("sx-l--cmd", `sturnix claim ${idAt(1)} --agent codex`);
    },
    () => {
      setState(0, "in_review");
      line("sx-l--cmd", `sturnix complete ${idAt(0)} --notes "PR #${pr}"`);
    },
    () => {
      setState(1, "in_review");
      line("sx-l--cmd", `sturnix complete ${idAt(1)} --notes "PR #${pr}"`);
    },
    () => {
      setState(0, "completed");
      setState(1, "completed");
      line("sx-l--ev", copy.merged(pr));
    },
    () => {
      rows[0]?.classList.add("sx-saindo");
      rows[1]?.classList.add("sx-saindo");
    },
    () => {
      base = (base + 2) % tasks.length;
      pr += 1;
      render();
    },
  ];
  const waits = [1500, 1300, 1700, 1300, 1900, 1400, 600];
  function schedule() {
    if (!running) return;
    const i = step % script.length;
    timers.push(
      window.setTimeout(() => {
        if (!running) return;
        script[i]();
        step++;
        schedule();
      }, waits[i]),
    );
  }
  function start() {
    if (running || !onScreen || document.hidden) return;
    running = true;
    schedule();
  }
  function stop() {
    running = false;
    timers.forEach((t) => window.clearTimeout(t));
    timers = [];
  }

  render();
  const io = new IntersectionObserver(
    ([e]) => {
      onScreen = e.isIntersecting;
      if (onScreen) start();
      else stop();
    },
    { threshold: 0.2 },
  );
  io.observe(el);
  const onVisibility = () => (document.hidden ? stop() : start());
  document.addEventListener("visibilitychange", onVisibility);
  return () => {
    stop();
    io.disconnect();
    document.removeEventListener("visibilitychange", onVisibility);
    list.replaceChildren(...initialList);
    term.replaceChildren(...initialTerm);
  };
}

/* ---------------- CLI terminal: types the real commands when it enters the screen ---------------- */
function terminal(el: HTMLElement): Cleanup {
  const lines = [...el.querySelectorAll<HTMLElement>(".sx-term__l")];
  const cursor = el.querySelector<HTMLElement>(".sx-term__cursor");
  if (reducedMotion() || !lines.length) {
    lines.forEach((l) => l.classList.add("on"));
    return () => {};
  }
  const timers: number[] = [];
  let done = false;
  // Only command lines are typed; their text node is swapped for a temporary one and restored on
  // cleanup, so the React-rendered nodes are left as they were.
  const originals = lines.map((l) => [...l.childNodes]);
  const texts = lines.map((l) => l.textContent ?? "");

  function type(i: number) {
    if (i >= lines.length) {
      cursor?.classList.add("on");
      return;
    }
    const l = lines[i];
    l.classList.add("on");
    if (!l.classList.contains("sx-term__l--cmd")) {
      timers.push(
        window.setTimeout(() => type(i + 1), l.classList.contains("sx-term__l--vazia") ? 60 : 110),
      );
      return;
    }
    const target = texts[i];
    const node = document.createTextNode("");
    l.replaceChildren(node);
    let k = 0;
    const tick = () => {
      k++;
      node.data = target.slice(0, k);
      if (k < target.length) timers.push(window.setTimeout(tick, 28 + Math.random() * 40));
      else timers.push(window.setTimeout(() => type(i + 1), 420));
    };
    tick();
  }
  const io = new IntersectionObserver(
    ([e]) => {
      if (e.isIntersecting && !done) {
        done = true;
        timers.push(window.setTimeout(() => type(0), 200));
        io.disconnect();
      }
    },
    { threshold: 0.3 },
  );
  io.observe(el);
  return () => {
    timers.forEach((t) => window.clearTimeout(t));
    io.disconnect();
    lines.forEach((l, i) => {
      l.replaceChildren(...originals[i]);
      l.classList.remove("on");
    });
    cursor?.classList.remove("on");
  };
}
