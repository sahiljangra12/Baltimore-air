/* Baltimore Air — illustrated, animated Baltimore skyline.
 * Original artwork drawn in SVG: rowhouses, Washington Monument, Bromo-Seltzer Tower,
 * downtown towers, World Trade Center, USS Constellation, Seven Foot Knoll Lighthouse,
 * port cranes. Sky follows the real local time; haze thickens with the live AQI. */
window.Skyline = (() => {
  'use strict';
  let host, svg, seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const r1 = n => Math.round(n * 10) / 10;

  function windows(x, y, w, h, opt = {}) {
    const cw = opt.cw || 9, rh = opt.rh || 12, ww = opt.ww || 4, wh = opt.wh || 6, pad = opt.pad || 6, top = opt.top || 10, lit = opt.lit ?? .34;
    const cols = Math.floor((w - pad * 2 + (cw - ww)) / cw), rows = Math.floor((h - top - 6) / rh);
    const off = x + (w - (cols * cw - (cw - ww))) / 2;
    let s = '';
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const on = rnd() < lit, tw = on && rnd() < .12;
      s += `<rect class="w${on ? ' on' : ''}${tw ? ' tw' : ''}" x="${r1(off + c * cw)}" y="${r1(y + top + r * rh)}" width="${ww}" height="${wh}"${tw ? ` style="animation-delay:${r1(rnd() * 8)}s"` : ''}/>`;
    }
    return s;
  }
  function tower(x, w, h, layer = 'near', opt = {}) {
    const y = 400 - h;
    let s = `<rect class="${layer}" x="${x}" y="${y}" width="${w}" height="${h}"/>`;
    if (opt.step) s += `<rect class="${layer}" x="${x + w * .18}" y="${y - opt.step}" width="${w * .64}" height="${opt.step}"/>`;
    if (opt.ant) s += `<line class="ant" x1="${x + w / 2}" y1="${y - (opt.step || 0)}" x2="${x + w / 2}" y2="${y - (opt.step || 0) - opt.ant}"/><circle class="beacon" cx="${x + w / 2}" cy="${y - (opt.step || 0) - opt.ant}" r="2"/>`;
    s += windows(x, y, w, h, { lit: layer === 'far' ? .16 : .34, ...opt.win });
    return s;
  }

  function build(el) {
    host = el; seed = 7;
    let far = '', near = '', fx = '';
    // ---- stars
    let stars = '';
    for (let i = 0; i < 110; i++) stars += `<circle class="star" cx="${r1(rnd() * 1600)}" cy="${r1(rnd() * 250)}" r="${r1(.4 + rnd() * 1.1)}" style="animation-delay:${r1(rnd() * 4)}s;animation-duration:${r1(2 + rnd() * 3)}s"/>`;
    // ---- far skyline
    for (let x = 470; x < 1130;) { const w = 26 + rnd() * 40, h = 110 + rnd() * 150; far += tower(r1(x), r1(w), r1(h), 'far'); x += w + 2 + rnd() * 10; }
    for (let x = 1380; x < 1600;) { const w = 30 + rnd() * 40, h = 40 + rnd() * 60; far += `<rect class="far" x="${r1(x)}" y="${r1(400 - h)}" width="${r1(w)}" height="${r1(h)}"/>`; x += w + 4; }
    // smokestacks (far right)
    far += `<rect class="far" x="1548" y="268" width="11" height="132"/><rect class="far" x="1570" y="292" width="9" height="108"/>`;
    for (let i = 0; i < 6; i++) fx += `<circle class="smoke" cx="${1553 + (i % 2) * 22}" cy="${i % 2 ? 290 : 266}" r="${7 + i}" style="animation-delay:${i * 1.6}s"/>`;

    // ---- rowhouses (left foreground)
    const rh = [66, 74, 70, 78, 68, 72, 76, 66, 72, 70, 74];
    rh.forEach((h, i) => {
      const x = i * 31, y = 400 - h;
      near += `<rect class="row" x="${x}" y="${y}" width="31" height="${h}"/><rect class="cornice" x="${x - 1}" y="${y - 5}" width="33" height="6"/>`;
      near += windows(x, y, 31, h - 14, { cw: 11, ww: 6, wh: 9, rh: 17, top: 10, pad: 6, lit: .45 });
      near += `<rect class="stoop" x="${x + 12}" y="392" width="8" height="8"/><rect class="door" x="${x + 13}" y="${400 - 22}" width="6" height="14"/>`;
    });
    // ---- Washington Monument (Mount Vernon)
    near += `<g class="near"><rect x="353" y="370" width="54" height="30"/><rect x="361" y="356" width="38" height="15"/><rect x="372" y="212" width="16" height="145"/>
      <rect x="367" y="204" width="26" height="9"/><rect x="371" y="198" width="18" height="7"/><rect x="377" y="181" width="6" height="18"/><circle cx="380" cy="177" r="4"/></g>`;
    // ---- Bromo-Seltzer Tower
    near += `<g class="near"><rect x="438" y="150" width="34" height="250"/><polygon points="434,151 476,151 471,138 439,138"/>
      <rect x="446" y="118" width="18" height="21"/><polygon points="449,119 461,119 455,92"/></g>
      <circle class="clock" cx="455" cy="170" r="9.5"/><path class="hands" d="M455,170 V164 M455,170 L459,172"/>`;
    near += windows(438, 190, 34, 210, { cw: 10, ww: 5, wh: 7, rh: 14, lit: .3 });
    // ---- downtown towers
    [[492, 44, 186, { ant: 0 }], [540, 36, 236, { step: 14 }], [580, 56, 292, { ant: 26 }], [640, 42, 206], [778, 40, 258, { step: 12 }],
     [822, 54, 222], [880, 36, 176, { ant: 14 }], [920, 58, 246], [982, 40, 166]].forEach(([x, w, h, o]) => near += tower(x, w, h, 'near', o || {}));
    // Transamerica (tallest) tower with crown band
    near += `<rect class="near" x="688" y="74" width="80" height="326"/><rect class="near" x="684" y="70" width="88" height="12"/>` + windows(688, 82, 80, 318, { lit: .38 }) + `<circle class="beacon" cx="728" cy="64" r="2.4"/><line class="ant" x1="728" y1="70" x2="728" y2="64"/>`;
    // World Trade Center Baltimore (pentagonal, on the harbor)
    near += `<polygon class="near" points="1032,400 1032,186 1048,172 1076,172 1092,186 1092,400"/>` + windows(1032, 186, 60, 214, { lit: .3 });

    // ---- water
    let water = `<rect x="0" y="400" width="1600" height="100" fill="url(#water)"/>`;
    for (let i = 0; i < 70; i++) { const y = 404 + rnd() * 94, x = rnd() * 1600, w = 8 + rnd() * 40; water += `<line class="shim" x1="${r1(x)}" y1="${r1(y)}" x2="${r1(x + w)}" y2="${r1(y)}" style="animation-delay:${r1(rnd() * 5)}s"/>`; }
    // city light reflections
    for (let i = 0; i < 60; i++) { const x = 480 + rnd() * 620; water += `<rect class="refl" x="${r1(x)}" y="${r1(404 + rnd() * 40)}" width="${r1(2 + rnd() * 3)}" height="${r1(1.2 + rnd() * 2)}" style="animation-delay:${r1(rnd() * 4)}s"/>`; }
    water += `<rect class="moonref" x="1262" y="404" width="36" height="90" fill="url(#moonref)"/>`;

    // ---- USS Constellation
    let ship = `<g class="ship"><path class="hull" d="M1146,398 L1296,398 L1284,416 L1160,416 Z"/><rect class="stripe" x="1156" y="402" width="128" height="3"/>`;
    [[1184, 252], [1222, 236], [1258, 262]].forEach(([x, top]) => {
      ship += `<line class="mast" x1="${x}" y1="398" x2="${x}" y2="${top}"/>`;
      for (let k = 0; k < 4; k++) { const y = top + 18 + k * 32, w = 30 - k * 3 + (x === 1222 ? 6 : 0); ship += `<line class="yard" x1="${x - w / 2}" y1="${y}" x2="${x + w / 2}" y2="${y}"/>`; }
      ship += `<line class="rig" x1="${x}" y1="${top}" x2="${x - 34}" y2="398"/><line class="rig" x1="${x}" y1="${top}" x2="${x + 34}" y2="398"/>`;
    });
    ship += `<line class="mast" x1="1296" y1="400" x2="1330" y2="378"/><line class="rig" x1="1184" y1="252" x2="1330" y2="378"/><path class="flagw" d="M1222,236 l14,4 l-14,4 z"/></g>`;
    // ---- Seven Foot Knoll Lighthouse
    const lh = `<g class="lighthouse"><path class="legs" d="M1346,404 L1352,384 M1376,404 L1370,384 M1361,404 V384"/><rect class="near" x="1340" y="379" width="42" height="5"/>
      <rect class="lhred" x="1346" y="356" width="30" height="24"/><polygon class="lhroof" points="1342,357 1380,357 1361,342"/><rect class="near" x="1356" y="333" width="10" height="10"/>
      <circle class="lamp" cx="1361" cy="338" r="4"/><polygon class="near" points="1353,333 1369,333 1361,325"/>
      <g class="beam"><polygon points="1361,338 1700,300 1700,376" /></g></g>`;
    // ---- port cranes
    let cranes = '';
    [[1430, 1], [1505, .85]].forEach(([x, s]) => {
      cranes += `<g class="crane" transform="translate(${x} 400) scale(${s}) translate(0 -400)"><path d="M0,400 L10,286 M44,400 L34,286 M10,330 H34 M0,400 L34,286 M44,400 L10,286"/>
        <rect x="-36" y="280" width="124" height="7"/><path d="M22,280 V246 M22,246 L-36,280 M22,246 L88,280"/><rect x="-12" y="287" width="10" height="16"/><line x1="-7" y1="303" x2="-7" y2="330"/></g>`;
    });

    // ---- clouds
    let clouds = '';
    [[120, 70, 1, 160], [700, 120, .8, 210], [1180, 60, 1.2, 180], [1500, 150, .7, 240]].forEach(([x, y, s, d], i) => {
      clouds += `<g class="cloud" style="animation-duration:${d}s;animation-delay:-${i * 45}s"><g transform="translate(${x} ${y}) scale(${s})"><ellipse cx="0" cy="0" rx="60" ry="16"/><ellipse cx="-24" cy="-10" rx="30" ry="16"/><ellipse cx="18" cy="-14" rx="34" ry="20"/></g></g>`;
    });

    host.innerHTML = `<svg viewBox="0 0 1600 500" preserveAspectRatio="xMidYMax slice" aria-label="Illustrated Baltimore skyline" role="img" data-tod="night">
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="s1"/><stop offset="1" class="s2"/></linearGradient>
        <linearGradient id="water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="w1"/><stop offset="1" class="w2"/></linearGradient>
        <linearGradient id="haze" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="hz" stop-opacity=".15"/><stop offset=".75" class="hz" stop-opacity="1"/><stop offset="1" class="hz" stop-opacity=".6"/></linearGradient>
        <linearGradient id="moonref" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
        <radialGradient id="glow"><stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset=".35" class="gl" stop-opacity=".35"/><stop offset="1" class="gl" stop-opacity="0"/></radialGradient>
        <filter id="blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.2"/></filter>
      </defs>
      <rect width="1600" height="500" fill="url(#sky)"/>
      <g class="stars">${stars}</g>
      <g class="orb"><circle class="halo" cx="1280" cy="96" r="90" fill="url(#glow)"/><circle class="moon" cx="1280" cy="96" r="24"/><circle class="moonshade" cx="1292" cy="88" r="21"/><circle class="sun" cx="1280" cy="96" r="30"/></g>
      <g class="clouds">${clouds}</g>
      <g class="farl">${far}</g>${fx}
      <g class="nearl">${near}</g>
      ${water}${ship}${lh}${cranes}
      <rect class="hazel" width="1600" height="500" fill="url(#haze)"/>
    </svg>`;
    svg = host.querySelector('svg');
  }

  function set({ aqi = 20, hour = new Date().getHours(), haze = '#9fb4d9' } = {}) {
    if (!svg) return;
    const tod = hour < 5 || hour >= 20 ? 'night' : hour < 8 ? 'dawn' : hour < 17 ? 'day' : 'dusk';
    svg.setAttribute('data-tod', tod);
    const top = { night: ['#01030a', '#030712'], dawn: ['#121a40', '#22306a'], day: ['#1f5fa8', '#2f74c0'], dusk: ['#120e2c', '#251c52'] }[tod];
    if (host.parentElement) host.parentElement.style.background = `linear-gradient(180deg, ${top[0]} 0%, ${top[1]} 60%)`;
    // moon/sun position across the sky
    const p = tod === 'night' ? ((hour + 4) % 24) / 9 : (hour - 5) / 15;
    const cx = 180 + 1240 * Math.max(0, Math.min(1, p)), cy = 150 - Math.sin(Math.PI * Math.max(0, Math.min(1, p))) * 90;
    svg.querySelectorAll('.orb circle').forEach(c => { const dx = c.classList.contains('moonshade') ? 12 : 0, dy = c.classList.contains('moonshade') ? -8 : 0; c.setAttribute('cx', cx + dx); c.setAttribute('cy', cy + dy); });
    const op = aqi == null ? .1 : Math.min(.62, .05 + Math.max(0, aqi - 20) / 260);
    svg.style.setProperty('--hazeOp', op.toFixed(3));
    svg.style.setProperty('--haze', haze);
  }
  return { build, set };
})();
