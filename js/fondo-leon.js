// El león de Vidusa como red de puntos unidos, de fondo en el área de contenido.
// Adaptado de App Jurídico (js/fondo.js) con la paleta de Topografía:
// contorno en arena, relleno y puntos en naranja terracota.
// LeonRed.montar(contenedor) lo dibuja completo y centrado; LeonRed.quitar() lo retira.
// Respeta "reducir movimiento" del sistema y se pausa cuando la pestaña no está visible.
window.LeonRed = (() => {
  const L = window.LEON;
  const quieto = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Colores (r,g,b) — cámbialos aquí si se quiere otro tono
  const C_BORDE  = '214,190,160';  // arena: silueta
  const C_RELL   = '232,100,27';   // naranja: red interior
  const C_PUNTO  = '240,122,53';   // naranja claro: puntos

  const pts = [];
  const lineas = [];
  if (L) {
    for (let i = 0; i < L.p.length; i += 3) {
      pts.push({ x: L.p[i], y: L.p[i + 1], borde: L.p[i + 2] === 0, f: Math.random() * Math.PI * 2, v: 0.25 + Math.random() * 0.35 });
    }
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const a = pts[i], b = pts[j];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const max = a.borde && b.borde ? (L.db || 10) * 1.75 : (L.dr || 30) * 1.75;
        if (d < max) lineas.push([i, j, 1 - d / max, a.borde && b.borde]);
      }
    }
  }

  let actual = null;

  function quitar() {
    if (!actual) return;
    actual.detener();
    actual = null;
  }

  function montar(contenedor, { intensidad = 1 } = {}) {
    if (!L || !contenedor) return;
    if (actual && actual.contenedor === contenedor) return;
    quitar();
    const canvas = document.createElement('canvas');
    canvas.className = 'leon-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    contenedor.prepend(canvas);
    const ctx = canvas.getContext('2d');
    let W = 0, H = 0, escala = 1, ox = 0, oy = 0, mx = -9999, my = -9999, raf = 0, ultimo = 0;
    const inicio = performance.now();

    function medir() {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min((window.devicePixelRatio || 1) * 1.25, 2.5);
      W = r.width; H = r.height;
      canvas.width = Math.max(1, W * dpr); canvas.height = Math.max(1, H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // León completo ocupando todo el espacio disponible, centrado
      escala = Math.max(Math.min((H * 0.94) / L.h, (W * 0.94) / L.w), 0.1);
      ox = (W - L.w * escala) / 2;
      oy = (H - L.h * escala) / 2;
    }

    const px = new Float32Array(pts.length), py = new Float32Array(pts.length);
    const NIV = 6;

    function dibujar(t) {
      ctx.clearRect(0, 0, W, H);
      const entrada = Math.min(1, t / 1800) * intensidad;
      const amp = quieto ? 0 : 1.6;
      const ts = t / 1000;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        const s = ts * p.v + p.f;
        px[i] = ox + p.x * escala + Math.sin(s) * amp;
        py[i] = oy + p.y * escala + Math.cos(s * 0.8) * amp;
      }

      const lb = [], lr = [];
      for (let q = 0; q < NIV; q++) { lb.push(new Path2D()); lr.push(new Path2D()); }
      for (let n = 0; n < lineas.length; n++) {
        const [i, j, k, borde] = lineas[n];
        const v = 0.4 + 0.6 * k;
        const path = (borde ? lb : lr)[Math.min(NIV - 1, (v * NIV) | 0)];
        path.moveTo(px[i], py[i]); path.lineTo(px[j], py[j]);
      }
      ctx.lineWidth = 0.9;
      for (let q = 0; q < NIV; q++) {
        const nivel = (q + 0.5) / NIV;
        ctx.strokeStyle = `rgba(${C_BORDE},${0.85 * nivel * entrada})`; ctx.stroke(lb[q]);
        ctx.strokeStyle = `rgba(${C_RELL},${0.38 * nivel * entrada})`; ctx.stroke(lr[q]);
      }

      const pb = [];
      for (let q = 0; q < NIV; q++) pb.push(new Path2D());
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        const dx = px[i] - mx, dy = py[i] - my;
        const cerca = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy) / 160); // el mouse aviva los puntos cercanos
        const respiro = quieto ? 0.8 : 0.65 + 0.35 * Math.sin(ts * p.v * 1.3 + p.f);
        const v = Math.min(1, (p.borde ? 0.9 : 0.7) * respiro + cerca * 0.35);
        const r = p.borde ? 2.4 : 2.8;
        pb[Math.min(NIV - 1, (v * NIV) | 0)].rect(px[i] - r / 2, py[i] - r / 2, r, r);
      }
      for (let q = 0; q < NIV; q++) {
        ctx.fillStyle = `rgba(${C_PUNTO},${((q + 0.5) / NIV) * entrada})`;
        ctx.fill(pb[q]);
      }
    }

    function ciclo(ahora) {
      raf = requestAnimationFrame(ciclo);
      if (ahora - ultimo < 33) return; // ~30 fps basta para un fondo
      ultimo = ahora;
      dibujar(ahora - inicio);
    }
    const alMover = (e) => { const r = canvas.getBoundingClientRect(); mx = e.clientX - r.left; my = e.clientY - r.top; };
    const alVisibilidad = () => { cancelAnimationFrame(raf); if (!document.hidden && !quieto) raf = requestAnimationFrame(ciclo); };
    const ro = new ResizeObserver(() => { medir(); if (quieto) dibujar(99999); });

    medir();
    ro.observe(canvas);
    window.addEventListener('mousemove', alMover, { passive: true });
    document.addEventListener('visibilitychange', alVisibilidad);
    if (quieto) dibujar(99999); else raf = requestAnimationFrame(ciclo);

    actual = {
      contenedor,
      detener() {
        cancelAnimationFrame(raf);
        ro.disconnect();
        window.removeEventListener('mousemove', alMover);
        document.removeEventListener('visibilitychange', alVisibilidad);
        canvas.remove();
      },
    };
  }

  return { montar, quitar };
})();
