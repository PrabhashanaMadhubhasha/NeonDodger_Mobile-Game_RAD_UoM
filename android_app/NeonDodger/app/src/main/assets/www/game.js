/* Neon Dodger — core game logic
 * Pure Canvas 2D + vanilla ES6, no dependencies.
 * States: READY -> PLAYING -> PAUSED -> PLAYING -> OVER -> READY
 */
(function () {
  "use strict";

  // ---------- DOM ----------
  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");
  const scoreEl = document.getElementById("score");
  const bestEl = document.getElementById("best");
  const startScreen = document.getElementById("start-screen");
  const pauseScreen = document.getElementById("pause-screen");
  const gameoverScreen = document.getElementById("gameover-screen");
  const finalScoreEl = document.getElementById("final-score");
  const newBestEl = document.getElementById("new-best");
  const playBtn = document.getElementById("play-btn");
  const resumeBtn = document.getElementById("resume-btn");
  const retryBtn = document.getElementById("retry-btn");
  const pauseBtn = document.getElementById("pause-btn");

  // ---------- Constants ----------
  const STORAGE_KEY = "neon_dodger_best_score";
  const ORB_SCORE = 35;
  const PLAYER_RADIUS = 16;
  const BASE_SHARD_SPAWN_MS = 900;
  const MIN_SHARD_SPAWN_MS = 260;
  const DIFFICULTY_RAMP_MS = 22000; // time to reach near-min spawn interval
  const BASE_FALL_SPEED = 160; // px/s
  const MAX_FALL_SPEED = 520;
  const ORB_SPAWN_MS = 1400;

  const STATE = { READY: "READY", PLAYING: "PLAYING", PAUSED: "PAUSED", OVER: "OVER" };

  // ---------- Global mutable state (exposed for test harness) ----------
  let state = STATE.READY;
  let width = 0, height = 0, dpr = 1;
  let player = { x: 0, y: 0, targetX: 0 };
  let shards = [];
  let orbs = [];
  let particles = [];
  let score = 0;
  let best = 0;
  let elapsedMs = 0;
  let lastSpawnMs = 0;
  let lastOrbMs = 0;
  let lastFrameTime = 0;
  let shakeAmount = 0;
  let rafId = null;

  window.__neonDodger = { getState: () => state, getScore: () => score, getBest: () => best };

  // ---------- Persistence ----------
  function loadBest() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? parseInt(raw, 10) || 0 : 0;
    } catch (e) { return 0; }
  }
  function saveBest(v) {
    try { localStorage.setItem(STORAGE_KEY, String(v)); } catch (e) { /* ignore quota/denied */ }
  }

  // ---------- Resize ----------
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (state === STATE.READY) {
      player.x = width / 2;
      player.targetX = width / 2;
      player.y = height - 110;
    }
  }
  window.addEventListener("resize", resize);

  // ---------- Input ----------
  function setSteerTarget(clientX) {
    const margin = PLAYER_RADIUS + 6;
    player.targetX = Math.max(margin, Math.min(width - margin, clientX));
  }

  canvas.addEventListener("pointerdown", (e) => {
    if (state === STATE.PLAYING) setSteerTarget(e.clientX);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (state === STATE.PLAYING && e.buttons > 0 || (state === STATE.PLAYING && e.pointerType === "touch")) {
      setSteerTarget(e.clientX);
    }
  });
  // Simple, robust drag handling that also works headlessly with mouse.move
  let dragging = false;
  canvas.addEventListener("pointerdown", () => { dragging = true; });
  window.addEventListener("pointerup", () => { dragging = false; });
  window.addEventListener("pointermove", (e) => {
    if (dragging && state === STATE.PLAYING) setSteerTarget(e.clientX);
  });

  const keys = new Set();
  window.addEventListener("keydown", (e) => {
    if (["ArrowLeft", "ArrowRight", "a", "d", "A", "D"].includes(e.key)) keys.add(e.key.toLowerCase());
    if (e.key === " " && state === STATE.PLAYING) togglePause();
  });
  window.addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));

  // ---------- Entity spawning ----------
  function spawnShard() {
    const size = 10 + Math.random() * 14;
    shards.push({
      x: Math.random() * (width - size * 2) + size,
      y: -size,
      size,
      rot: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 4,
      speed: currentFallSpeed() * (0.85 + Math.random() * 0.3),
      hue: Math.random() < 0.5 ? "#ff3d81" : "#ff6cd9",
    });
  }

  function spawnOrb() {
    const r = 9;
    orbs.push({
      x: Math.random() * (width - r * 2) + r,
      y: -r,
      r,
      speed: currentFallSpeed() * 0.7,
      pulse: Math.random() * Math.PI * 2,
    });
  }

  function currentFallSpeed() {
    const t = Math.min(elapsedMs / DIFFICULTY_RAMP_MS, 1);
    return BASE_FALL_SPEED + t * (MAX_FALL_SPEED - BASE_FALL_SPEED);
  }
  function currentSpawnInterval() {
    const t = Math.min(elapsedMs / DIFFICULTY_RAMP_MS, 1);
    return BASE_SHARD_SPAWN_MS - t * (BASE_SHARD_SPAWN_MS - MIN_SHARD_SPAWN_MS);
  }

  function spawnBurst(x, y, color) {
    for (let i = 0; i < 14; i++) {
      const angle = (Math.PI * 2 * i) / 14 + Math.random() * 0.3;
      const speed = 60 + Math.random() * 140;
      particles.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 500 + Math.random() * 300,
        age: 0,
        color,
      });
    }
  }

  // ---------- State transitions ----------
  function showOverlay(el) { el.classList.remove("hidden"); }
  function hideOverlay(el) { el.classList.add("hidden"); }

  function toReady() {
    state = STATE.READY;
    hideOverlay(pauseScreen);
    hideOverlay(gameoverScreen);
    showOverlay(startScreen);
    best = loadBest();
    bestEl.textContent = "Best: " + best;
    scoreEl.textContent = "0";
  }

  function startRun() {
    state = STATE.PLAYING;
    hideOverlay(startScreen);
    hideOverlay(pauseScreen);
    hideOverlay(gameoverScreen);
    shards = []; orbs = []; particles = [];
    score = 0; elapsedMs = 0; lastSpawnMs = 0; lastOrbMs = 0; shakeAmount = 0;
    player.x = width / 2; player.targetX = width / 2; player.y = height - 110;
    scoreEl.textContent = "0";
    lastFrameTime = performance.now();
    if (!rafId) rafId = requestAnimationFrame(loop);
  }

  function togglePause() {
    if (state === STATE.PLAYING) {
      state = STATE.PAUSED;
      showOverlay(pauseScreen);
    } else if (state === STATE.PAUSED) {
      state = STATE.PLAYING;
      hideOverlay(pauseScreen);
      lastFrameTime = performance.now();
    }
  }

  function endRun() {
    state = STATE.OVER;
    const isNewBest = score > best;
    if (isNewBest) { best = score; saveBest(best); }
    finalScoreEl.textContent = String(Math.ceil(score));
    bestEl.textContent = "Best: " + best;
    if (isNewBest) showOverlay(newBestEl); else hideOverlay(newBestEl);
    showOverlay(gameoverScreen);
  }

  // ---------- Collision ----------
  function circleHitsRotatedSquare(cx, cy, cr, sx, sy, ssize) {
    // Approximate shard as circle for robust, cheap collision.
    const dx = cx - sx, dy = cy - sy;
    const dist = Math.sqrt(dx * dx + dy * dy);
    return dist < cr + ssize * 0.55;
  }

  // ---------- Update ----------
  function update(dt, now) {
    elapsedMs += dt;

    // steer (smoothed)
    player.x += (player.targetX - player.x) * Math.min(1, dt / 90);
    if (keys.has("arrowleft") || keys.has("a")) player.x -= 0.42 * dt;
    if (keys.has("arrowright") || keys.has("d")) player.x += 0.42 * dt;
    const margin = PLAYER_RADIUS + 6;
    player.x = Math.max(margin, Math.min(width - margin, player.x));
    player.targetX = Math.max(margin, Math.min(width - margin, player.targetX));

    // spawn
    lastSpawnMs += dt;
    const interval = currentSpawnInterval();
    if (lastSpawnMs >= interval) { lastSpawnMs = 0; spawnShard(); }

    lastOrbMs += dt;
    if (lastOrbMs >= ORB_SPAWN_MS) { lastOrbMs = 0; spawnOrb(); }

    // shards
    for (let i = shards.length - 1; i >= 0; i--) {
      const s = shards[i];
      s.y += s.speed * (dt / 1000);
      s.rot += s.rotSpeed * (dt / 1000);
      if (s.y - s.size > height) { shards.splice(i, 1); continue; }
      if (circleHitsRotatedSquare(player.x, player.y, PLAYER_RADIUS * 0.7, s.x, s.y, s.size)) {
        shakeAmount = 18;
        spawnBurst(player.x, player.y, "#ff6cd9");
        shards.splice(i, 1);
        endRun();
        return;
      }
    }

    // orbs
    for (let i = orbs.length - 1; i >= 0; i--) {
      const o = orbs[i];
      o.y += o.speed * (dt / 1000);
      o.pulse += dt / 200;
      if (o.y - o.r > height) { orbs.splice(i, 1); continue; }
      const dx = player.x - o.x, dy = player.y - o.y;
      if (Math.sqrt(dx * dx + dy * dy) < PLAYER_RADIUS + o.r) {
        score += ORB_SCORE;
        spawnBurst(o.x, o.y, "#ffd76c");
        orbs.splice(i, 1);
      }
    }

    // continuous score
    score += dt * 0.012;

    // particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.age += dt;
      if (p.age >= p.life) { particles.splice(i, 1); continue; }
      p.x += p.vx * (dt / 1000);
      p.y += p.vy * (dt / 1000);
      p.vx *= 0.96; p.vy *= 0.96;
    }

    if (shakeAmount > 0) shakeAmount = Math.max(0, shakeAmount - dt * 0.05);

    scoreEl.textContent = String(Math.ceil(score));
  }

  // ---------- Render ----------
  function drawStars() {
    ctx.fillStyle = "#0a0a14";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "rgba(255,255,255,0.35)";
    const seed = 12345;
    for (let i = 0; i < 46; i++) {
      const x = (Math.sin(i * 999 + seed) * 0.5 + 0.5) * width;
      const y = (Math.sin(i * 12.9 + seed) * 0.5 + 0.5) * height;
      ctx.fillRect(x, y, 1.6, 1.6);
    }
  }

  function drawPlayer() {
    ctx.save();
    ctx.translate(player.x, player.y);
    ctx.shadowColor = "#5ce1ff";
    ctx.shadowBlur = 20;
    ctx.fillStyle = "#5ce1ff";
    ctx.beginPath();
    ctx.moveTo(0, -PLAYER_RADIUS);
    ctx.lineTo(PLAYER_RADIUS * 0.85, PLAYER_RADIUS * 0.8);
    ctx.lineTo(0, PLAYER_RADIUS * 0.4);
    ctx.lineTo(-PLAYER_RADIUS * 0.85, PLAYER_RADIUS * 0.8);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawShards() {
    for (const s of shards) {
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.rot);
      ctx.shadowColor = s.hue;
      ctx.shadowBlur = 14;
      ctx.fillStyle = s.hue;
      ctx.beginPath();
      ctx.moveTo(0, -s.size);
      ctx.lineTo(s.size, 0);
      ctx.lineTo(0, s.size);
      ctx.lineTo(-s.size, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  function drawOrbs() {
    for (const o of orbs) {
      const pulse = 1 + Math.sin(o.pulse) * 0.15;
      ctx.save();
      ctx.translate(o.x, o.y);
      ctx.shadowColor = "#ffd76c";
      ctx.shadowBlur = 18;
      ctx.fillStyle = "#ffd76c";
      ctx.beginPath();
      ctx.arc(0, 0, o.r * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawParticles() {
    for (const p of particles) {
      const alpha = 1 - p.age / p.life;
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
    }
    ctx.globalAlpha = 1;
  }

  function render() {
    ctx.save();
    if (shakeAmount > 0) {
      ctx.translate((Math.random() - 0.5) * shakeAmount, (Math.random() - 0.5) * shakeAmount);
    }
    drawStars();
    drawParticles();
    drawOrbs();
    drawShards();
    if (state !== STATE.OVER) drawPlayer();
    ctx.restore();
  }

  // ---------- Main loop ----------
  function loop(now) {
    const dt = Math.min(now - lastFrameTime, 48); // clamp to avoid spiral on tab-switch
    lastFrameTime = now;
    if (state === STATE.PLAYING) update(dt, now);
    render();
    rafId = requestAnimationFrame(loop);
  }

  // ---------- Wire up buttons ----------
  playBtn.addEventListener("click", startRun);
  retryBtn.addEventListener("click", startRun);
  resumeBtn.addEventListener("click", togglePause);
  pauseBtn.addEventListener("click", togglePause);

  // ---------- Boot ----------
  resize();
  toReady();
  render();
  rafId = requestAnimationFrame(loop);
})();
