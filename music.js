/* 카페 악단: 실제 악기 녹음을 재료로 곡을 그때그때 만들어 연주하는 엔진.
   makeTune(style, seed) 는 한 곡 분량의 음표 목록을 만들고, Band 가 그것을 시간에 맞춰 연주한다. */
const Cafe = (() => {
  const mod = (a, n) => ((a % n) + n) % n;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function rng(seed) {
    let s = seed >>> 0;
    const r = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    r.pick = a => a[Math.floor(r() * a.length)];
    r.range = (a, b) => a + (b - a) * r();
    r.chance = p => r() < p;
    r.near = sd => (r() + r() + r() - 1.5) * sd * 1.15;
    return r;
  }

  /* 화음: tones = 반주에 쓰는 음(근음 제외), scale = 멜로디가 지나가도 되는 음, guide = 멜로디가 머물 음 */
  const Q = {
    M: { tones: [4, 7, 11, 14], scale: [0, 2, 4, 7, 9, 11], guide: [4, 7, 11, 2] },
    6: { tones: [4, 7, 9, 14], scale: [0, 2, 4, 7, 9], guide: [4, 7, 9, 2] },
    m: { tones: [3, 7, 10, 14], scale: [0, 2, 3, 5, 7, 10], guide: [3, 7, 10, 2] },
    p: { tones: [3, 7, 10, 12], scale: [0, 3, 5, 7, 10], guide: [3, 7, 10] },
    d: { tones: [4, 9, 10, 14], scale: [0, 2, 4, 7, 9, 10], guide: [4, 9, 10, 2] },
    b: { tones: [4, 7, 10, 13], scale: [0, 1, 4, 7, 8, 10], guide: [4, 7, 10] },
    h: { tones: [3, 6, 10, 12], scale: [0, 3, 5, 6, 8, 10], guide: [3, 6, 10] },
    n: { tones: [3, 7, 9, 14], scale: [0, 2, 3, 5, 7, 9], guide: [3, 7, 9, 2] },
    s: { tones: [5, 7, 10, 14], scale: [0, 2, 5, 7, 9, 10], guide: [5, 7, 10, 2] },
    a: { tones: [4, 7, 12, 14], scale: [0, 2, 4, 7, 9], guide: [4, 7, 0, 2] },
    c: { tones: [3, 7, 10, 12], scale: [0, 2, 3, 5, 7, 10], guide: [3, 7, 0] },
    t: { tones: [5, 7, 12, 14], scale: [0, 2, 5, 7, 9], guide: [5, 7, 0] }
  };
  /* "2m 7d|0M" → 마디마다 [{root, q, bass, at, len}] */
  function parse(str, key, beats = 4) {
    return str.split('|').map(bar => {
      const c = bar.trim().split(/\s+/), len = beats / c.length;
      return c.map((t, i) => {
        const [, deg, q, bs] = t.match(/^(\d+)([A-Za-z6])(?:\/(\d+))?$/);
        const root = mod(key + +deg, 12);
        return { root, q, bass: bs ? mod(key + +bs, 12) : root, at: i * len, len };
      });
    });
  }
  const chordAt = (bar, beat) => { let c = bar[0]; for (const x of bar) if (x.at <= beat + 1e-6) c = x; return c; };

  /* 앞 화음에서 가장 적게 움직이는 자리바꿈을 고른다 */
  function voice(c, prev, lo, hi, n = 4) {
    const pcs = [...new Set(Q[c.q].tones.map(t => mod(c.root + t, 12)))];
    let best = null, bs = 1e9;
    for (let base = lo; base < lo + 12; base++) {
      const i = pcs.indexOf(mod(base, 12)); if (i < 0) continue;
      const v = pcs.map(p => base + mod(p - mod(base, 12), 12)).sort((a, b) => a - b).slice(0, n);
      if (v[v.length - 1] > hi) continue;
      let s = 0;
      if (prev) v.forEach((x, k) => { s += Math.abs(x - (prev[k] ?? prev[prev.length - 1])); });
      s += Math.abs((v[0] + v[v.length - 1]) / 2 - (lo + hi) / 2) * .5;
      if (v[1] - v[0] < 2) s += v[0] < 56 ? 6 : 2;
      if (v.length > 2 && v[v.length - 1] - v[v.length - 2] < 2) s += 4;
      if (s < bs) { bs = s; best = v; }
    }
    return best || pcs.map(p => lo + mod(p - lo, 12)).sort((a, b) => a - b);
  }
  const nearest = (pc, ref, lo, hi) => {
    let b = null;
    for (let m = lo; m <= hi; m++) if (mod(m, 12) === mod(pc, 12) && (b === null || Math.abs(m - ref) < Math.abs(b - ref))) b = m;
    return b ?? ref;
  };

  /* 멜로디: 두 마디짜리 리듬 꼴을 되풀이하고 조금씩 바꿔 노래처럼 들리게 한다 */
  const CELLS = {
    jazz: [
      [[.5, .5], [1, .5], [1.5, 1.5], [4.5, .5], [5, 1], [6, 1.6]],
      [[0, 1.5], [1.5, .5], [2, 1], [3.5, 2.4]],
      [[1, .5], [1.5, .5], [2, .5], [2.5, 1.5], [5.5, .5], [6, 1.7]],
      [[.5, 1], [1.5, .5], [2, .5], [2.5, .5], [3, .5], [3.5, 2.8]],
      [[0, .9], [1, .9], [2, .5], [2.5, 1.4], [4.5, .5], [5, .5], [5.5, 2]],
      [[2, .5], [2.5, .5], [3, .5], [3.5, 1.5], [5.5, 2]],
      [[0, 2.4], [3, .5], [3.5, 1.4], [5.5, 2]]
    ],
    bossa: [
      [[0, 1.4], [1.5, .5], [2, 1.4], [3.5, 2.4], [6, 1.5]],
      [[1.5, 1], [2.5, 1], [3.5, 2.4], [6.5, 1.3]],
      [[0, 2.4], [3, .5], [3.5, 1.4], [5, .5], [5.5, 2.2]],
      [[.5, .5], [1, .9], [2.5, 1], [3.5, 3.6]],
      [[1.5, .5], [2, .5], [2.5, 1], [3.5, 1.4], [5.5, 2]]
    ],
    lofi: [
      [[1.5, .5], [2, 1], [3.5, 2.5]], [[0, 1], [1.5, .5], [2, 3]], [[2.5, .5], [3, .5], [3.5, 1.5], [6, 1.8]], [[.75, .75], [1.5, 1.5], [5.5, 2.2]]
    ],
    ballad: [
      [[0, 1.9], [2, 1.9], [4, 3.6]], [[1, 1], [2, 1], [3, 1], [4, 3.6]], [[0, 2.9], [3, .9], [4, 1.9], [6, 1.9]], [[2, 1], [3, .9], [4, 3.7]], [[0, 1.4], [1.5, .5], [2, 1.9], [5, 2.7]]
    ]
  };
  function melody(r, bars, kind, o) {
    const out = [], cells = CELLS[kind], A = r.pick(cells), B = r.pick(cells.filter(c => c !== A));
    const shape = c => c.map(() => r.pick([-2, -1, -1, 1, 1, 2, 3, -3]));
    const sA = shape(A), sB = shape(B);
    let p = o.center + Math.round(r.range(-3, 5)), run = 0;
    for (let b = 0; b < bars.length; b += 2) {
      const slot = (b / 2) % 4;
      if (!r.chance(slot === 3 ? o.density * .45 : o.density)) continue;
      const cell = slot === 2 ? B : A, sh = slot === 2 ? sB : sA;
      let list = cell.map((e, i) => ({ at: e[0], d: e[1], st: sh[i] }));
      if (slot === 1 && r.chance(.5)) list = list.slice(0, -1);
      if (slot === 3) list = list.slice(-2);
      p = clamp(p, o.center - 5, o.center + 7);
      list.forEach((e, i) => {
        const bi = b + Math.floor(e.at / 4), beat = e.at % 4; if (!bars[bi]) return;
        const c = chordAt(beat >= 3.5 && bars[bi + 1] ? bars[bi + 1] : bars[bi], beat >= 3.5 ? 0 : beat), q = Q[c.q];
        const strong = e.d >= 1 || i === list.length - 1;
        const set = (strong ? q.guide : q.scale).map(x => mod(c.root + x, 12));
        const pool = []; for (let m = o.lo; m <= o.hi; m++) if (set.includes(mod(m, 12))) pool.push(m);
        let st = e.st; if (p > o.center + 6) st = -Math.abs(st); if (p < o.center - 6) st = Math.abs(st);
        const want = p + st * (strong ? 1.6 : 1.9);
        let m = pool.reduce((a, x) => Math.abs(x - want) < Math.abs(a - want) ? x : a, pool[0]);
        if (m === p && ++run > 1) { const i2 = pool.indexOf(m); m = pool[i2 + (st > 0 ? 1 : -1)] ?? m; run = 0; } else if (m !== p) run = 0;
        p = m;
        out.push({ bar: bi, beat, d: e.d, m, v: .5 + (strong ? .1 : 0) + r.near(.06) + (m - o.center) * .006 });
      });
    }
    return out;
  }

  const KEYNAME = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
  /* 곡을 적어 넣는 악보. 박 단위 위치를 초로 바꾸고 사람 손처럼 조금 흔들어 준다. */
  function score(r, bpm, swing, beats = 4) {
    const ev = [], spb = 60 / bpm, slow = []; // slow: [마디, 배율]
    const warp = b => { const f = Math.floor(b), x = b - f; return f + (x < .5 ? x * 2 * swing : swing + (x - .5) * 2 * (1 - swing)); };
    const barStart = [0];
    const barLen = i => beats * spb * (slow[i] || 1);
    const start = i => { while (barStart.length <= i) barStart.push(barStart[barStart.length - 1] + barLen(barStart.length - 1)); return barStart[i]; };
    return {
      ev, spb, slow,
      add(inst, bar, beat, m, d, v, jit = .007, late = 0) {
        const k = slow[bar] || 1, t = start(bar) + warp(beat) * spb * k + r.near(jit) + late;
        ev.push({ t: Math.max(0, t), i: inst, m, d: d * spb * k, v: clamp(v, .05, 1) });
      },
      end(bar) { return start(bar); }
    };
  }

  /* 걷는 베이스 */
  function walk(r, s, bars, i, next, st, feel, v = .62) {
    const L = 28, H = 47, bar = bars[i], nx = next ? next[0].bass : bar[0].bass;
    if (feel === 'two') {
      bar.forEach(c => {
        const root = nearest(c.bass, st.b, L, H - 4); s.add('bass', i, c.at, root, c.len > 2 ? 1.8 : c.len * .95, v); st.b = root;
        if (c.len > 2) {
          const alt = nearest(c.root + (c.q === 'h' ? 6 : 7), root + r.pick([-5, 7]), L, H), m = r.chance(.75) ? alt : root;
          s.add('bass', i, 2, m, 1.7, v * .92); st.b = m;
          if (r.chance(.28)) { const t = nearest(nx, m, L, H - 4), a = t + r.pick([-1, 1, 2]); s.add('bass', i, 3.5, clamp(a, L, H), .5, v * .7); st.b = a; }
        }
      });
      return;
    }
    if (bar.length > 1) {
      bar.forEach((c, k) => {
        const root = nearest(c.bass, st.b, L, H - 3), tgt = nearest(k + 1 < bar.length ? bar[k + 1].bass : nx, root, L, H - 3);
        s.add('bass', i, c.at, root, .95, v); const a = r.chance(.5) ? tgt + r.pick([-1, 1]) : nearest(c.root + 7, root, L, H);
        s.add('bass', i, c.at + 1, clamp(a, L, H), .92, v * .92); st.b = a;
      });
      return;
    }
    const c = bar[0], q = Q[c.q], root = nearest(c.bass, st.b, L, H - 3), third = q.tones[0] === 5 ? 5 : q.tones[0], fifth = c.q === 'h' ? 6 : 7;
    const tgt = nearest(nx, root, L, H - 3), up = tgt > root || (tgt === root && root < 37);
    const pats = up ? [[third, fifth], [2, third], [fifth, 12], [12, fifth], [third, fifth]] : [[-5, third], [12, fifth], [fifth, third], [-12 + fifth, -12 + 9], [0, -5]];
    const pt = r.pick(pats).map(x => { let m = root + x; if (m < L) m += 12; if (m > H) m -= 12; return m; });
    const ap = clamp(tgt + (pt[1] > tgt ? r.pick([1, 1, 2]) : r.pick([-1, -1, -2, 7])), L, H);
    [root, pt[0], pt[1], ap].forEach((m, b) => s.add('bass', i, b, m, .94, v * (b % 2 ? 1.02 : .94) + r.near(.04)));
    if (r.chance(.12)) s.add('bass', i, 2.5, pt[1], .3, v * .5);
    st.b = ap;
  }

  /* ───────── 다섯 가지 음악 ───────── */
  const STYLES = {
    jazz(r) {
      const key = r.pick([0, 5, 10, 3, 7, 8]), bpm = Math.round(r.range(92, 112)), s = score(r, bpm, .635);
      const A = r.pick(['0M|9b|2m|7d|4p|9b|2m 7d|0M', '0M|0M|5m|10d|4p|9b|2m|7d', '2m|7d|0M|5M|11h|4b|9m|9m', '0M|11h 4b|9m|7m 0d|5M|5n|4p 9b|2m 7d', '0M 9m|2m 7d|4p 9b|2m 7d|0M 0d|5M 5n|4p 9b|2m 7d']);
      const B = r.pick(['5M|5M|4p|9b|2m|2m|7s|7b', '7m|0d|5M|5M|9m|2d|2m|7d', '5m|10d|3M|3M|2h|7b|0M|7s']);
      const pa = x => parse(x, key), sec = [pa(A).slice(4), pa(A), pa(A), pa(B), pa(A), pa(A), pa(B), pa(A)];
      const bars = sec.flat(), T = bars.length, end = pa('0M|0M'); bars.push(...end);
      const secOf = []; sec.forEach((x, k) => x.forEach(() => secOf.push(k)));
      s.slow[T - 1] = 1.06; s.slow[T] = 1.25; s.slow[T + 1] = 1.4;
      const st = { b: 36 }; let v = null, base = 0;
      sec.forEach((x, k) => {
        const mel = k === 0 ? [] : melody(r, x, 'jazz', { center: k > 4 ? 75 : 72, lo: 62, hi: 86, density: k === 1 || k === 4 ? .8 : .88 });
        mel.forEach(n => s.add('piano', base + n.bar, n.beat, n.m, n.d * 1.05, n.v + .06, .009, .012)); base += x.length;
      });
      const COMP = [[[0, 1.4], [1.5, .45]], [[1.5, 1.2]], [[0, 2.6]], [[.5, .4], [2.5, 1]], [[1, .4], [2.5, .4]], [[0, 1], [2.5, 1]], [[3.5, .4]]];
      for (let i = 0; i < T; i++) {
        const k = secOf[i], full = k >= 5, bar = bars[i];
        const comp = bar.length > 1 ? r.pick([[[0, 1.5], [2, 1.5]], [[0, .5], [1.5, 1.6]], [[0, 1], [2.5, 1]]]) : r.pick(COMP);
        comp.forEach(([b, d]) => { const c = b >= 3.5 ? bars[i + 1][0] : chordAt(bar, Math.ceil(b - .01)); v = voice(c, v, 50, 68); const g = .33 + r.near(.05); v.forEach((m, j) => s.add('piano', i, b, m, d, g - (j === 1 ? .04 : 0), .004, j * .004)); });
        if (k > 0) walk(r, s, bars, i, bars[i + 1], st, full ? 'walk' : 'two');
        if (k > 0) {
          const ride = k === 6;
          for (let b = 0; b < 4; b++) {
            if (!ride) { s.add('stir', i, b, 0, 1.25, b % 2 ? .5 : .36, 0); s.add('tap', i, b, 0, .4, b % 2 ? .34 : .2, .005); if (b % 2 && r.chance(.7)) s.add('tap', i, b + .5, 0, .3, .17, .005); }
            else { s.add('ride', i, b, 0, 2, b % 2 ? .46 : .36, .005); if (b % 2) s.add('ride', i, b + .5, 0, 1.5, .26, .005); if (b % 2 === 0) s.add('stir', i, b, 0, 1.4, .24, 0); }
            if (b % 2) s.add('foot', i, b, 0, .3, .3, .004);
          }
          if (full && r.chance(.6)) s.add('kick', i, 0, 0, .4, .2);
          if (r.chance(.1)) s.add('kick', i, r.pick([1.5, 2.5, 3.5]), 0, .4, .3);
        }
      }
      v = voice(end[0][0], v, 50, 68); v.forEach((m, j) => s.add('piano', T, 0, m, 7, .36, 0, j * .035)); s.add('piano', T, 0, nearest(key + 7, 79, 70, 86), 7, .4, 0, .17);
      s.add('bass', T, 0, nearest(key, 33, 28, 40), 6, .6); s.add('ride', T, 0, 0, 4, .3); s.add('stir', T, 0, 0, 3, .3);
      return { ev: s.ev, len: s.end(T + 2) + .5, key: KEYNAME[key] + ' major', bpm };
    },

    bossa(r) {
      const minor = r.chance(.35), key = r.pick(minor ? [9, 2, 4, 7] : [0, 5, 7, 2, 10]), bpm = Math.round(r.range(118, 134)), s = score(r, bpm, .5);
      const A = minor ? r.pick(['0n|0n|2h|7b|0n|0n|5m|10d', '0n|0n|5m|5m|2h|7b|0n|0n', '0m|0m|8M|8M|2h|7b|0n|7b']) : r.pick(['0M|0M|2d|2d|2m|1d|0M|7s', '0M|0M|9b|9b|2m|7d|4p|9b', '5M|5n|4p|9b|2m|7d|0M|0M']);
      const B = minor ? r.pick(['5m|10d|3M|8M|2h|7b|0n|0n', '8M|8M|7b|7b|5m|5m|2h|7b']) : r.pick(['3M|3M|2h|7b|0m|5d|2m|7d', '5M|5M|5n|10d|4p|9b|2m|7s', '9m|9m|2d|2d|2m|2m|7s|7b']);
      const pa = x => parse(x, key), sec = [pa(A).slice(0, 4), pa(A), pa(A), pa(B), pa(A), pa(A), pa(B), pa(A), pa(A)];
      const bars = sec.flat(), T = bars.length, fin = pa(minor ? '0n|0n' : '06|06'); bars.push(...fin);
      const secOf = []; sec.forEach((x, k) => x.forEach(() => secOf.push(k))); s.slow[T] = 1.15; s.slow[T + 1] = 1.3;
      let base = 0; const lead = r.pick(['piano', 'piano', 'rhodes']);
      sec.forEach((x, k) => {
        const mel = k === 0 || k === 5 && r.chance(.5) ? [] : melody(r, x, 'bossa', { center: 73, lo: 64, hi: 86, density: .85 });
        mel.forEach(n => { s.add(lead, base + n.bar, n.beat, n.m, n.d * 1.05, n.v + .02, .01, .01); }); base += x.length;
      });
      /* 두 마디 기타 꼴(8분음표 16칸): 손가락은 엇박, 엄지는 정박 */
      const G = r.pick([[0, 3, 6, 10, 13], [0, 3, 5, 8, 11, 14], [2, 5, 8, 11, 14], [0, 3, 6, 9, 12, 14]]), CL = [0, 3, 6, 10, 13];
      let v = null; const st = { b: 38 };
      for (let i = 0; i < T; i++) {
        const k = secOf[i], bar = bars[i], half = i % 2;
        G.filter(x => (x >> 3) === half).forEach(x => {
          const b = (x % 8) / 2, c = b >= 3.5 ? bars[i + 1][0] : chordAt(bar, b); v = voice(c, v, 52, 69);
          const g = .42 + (x % 2 ? .05 : 0) + r.near(.05), d = r.pick([.6, .9, 1.1]); v.forEach((m, j) => s.add('guitar', i, b, m, d, g, .003, j * .006));
        });
        const c = bar[0], L = k === 0 ? 40 : 28, root = nearest(c.bass, st.b, L, 45), fifth = nearest(c.root + (c.q === 'h' ? 6 : 7), root + 1, L, 47); st.b = root;
        const inst = k === 0 ? 'guitar' : 'bass', bv = k === 0 ? .4 : .58;
        s.add(inst, i, 0, root, 1.4, bv); if (k && r.chance(.75)) s.add(inst, i, 1.5, root, .45, bv * .7); s.add(inst, i, 2, fifth, 1.4, bv * .92);
        if (k && r.chance(.6)) s.add(inst, i, 3.5, nearest(bars[i + 1][0].bass, root, L, 45), .45, bv * .66);
        if (k > 0) {
          for (let e = 0; e < 8; e++) s.add(e % 2 ? 'shu' : 'shd', i, e / 2, 0, .3, (e % 4 === 2 ? .34 : e % 2 ? .17 : .23) + r.near(.03), .004);
          s.add('kick', i, 0, 0, .4, .3); s.add('kick', i, 1.5, 0, .4, .17); s.add('kick', i, 2, 0, .4, .27); s.add('foot', i, 1, 0, .3, .16); s.add('foot', i, 3, 0, .3, .16);
        }
        if (k > 1) CL.filter(x => (x >> 3) === half).forEach(x => s.add('xstick', i, (x % 8) / 2, 0, .3, .3 + r.near(.04), .004));
      }
      v = voice(fin[0][0], v, 52, 69); v.forEach((m, j) => s.add('guitar', T, 0, m, 6, .45, 0, j * .04)); s.add('bass', T, 0, nearest(key, 36, 28, 43), 5, .55); s.add(lead, T, 0, nearest(key + 14, 76, 70, 84), 6, .4, 0, .2);
      return { ev: s.ev, len: s.end(T + 2) + .5, key: KEYNAME[key] + (minor ? ' minor' : ' major'), bpm };
    },

    lofi(r) {
      const key = r.pick([0, 3, 5, 8, 10, 1]), bpm = Math.round(r.range(70, 80)), s = score(r, bpm, .56);
      const LO = ['5M|4p|2m|0M', '2m|7d|0M|9m', '5M|7d|4p|9m', '0M|9m|2m|7s', '5M|5n|0M|9b', '8M|7m|0M|0M', '2m|4p|5M|7s'];
      const a = r.pick(LO), b = r.pick(LO.filter(x => x !== a)), pa = x => parse(x, key), plan = [a, a, a, b, a, a, b, a, a, a], bars = plan.flatMap(pa), T = bars.length; bars.push(...pa('0M|0M'));
      s.slow[T] = 1.1;
      const st = { b: 36 }; let v = null;
      const stabs = r.pick([[[0, 3.6]], [[0, 1.4], [2.5, 1.4]], [[0, 2.4], [3.5, .5]], [[0, 1.7], [1.75, 2]]]), kicks = r.pick([[0, 2.5], [0, 1.75, 2.5], [0, .75, 2.5], [0, 2.25, 2.5]]);
      for (let p = 1; p < plan.length; p++) {
        if (p % 2 === 0 && r.chance(.2)) continue;
        melody(r, bars.slice(p * 4, p * 4 + 4), 'lofi', { center: 74, lo: 64, hi: 84, density: .72 }).forEach(n => s.add('piano', p * 4 + n.bar, n.beat, n.m, n.d * 1.3, n.v - .02, .014, .022));
      }
      for (let i = 0; i < T; i++) {
        const p = i >> 2, bar = bars[i], c = bar[0], drums = p > 0 && p !== 6, brk = p === plan.length - 1;
        v = voice(c, v, 52, 70); stabs.forEach(([bt, d], q) => v.forEach((m, j) => s.add('rhodes', i, bt, m, d, .4 - q * .07 + r.near(.04), .006, j * .011)));
        if (p > 0) {
          const root = nearest(c.bass, st.b, 28, 43); st.b = root; s.add('bass', i, 0, root, 1.6, .6); s.add('bass', i, 2.5, r.chance(.6) ? root : nearest(c.root + 7, root, 28, 46), 1.1, .5);
          if (r.chance(.3)) s.add('bass', i, 3.5, nearest(bars[i + 1][0].bass, root, 28, 43) + r.pick([-1, 2]), .4, .4);
        }
        if (drums && !brk) {
          kicks.forEach((k, q) => s.add('kick', i, k, 0, .4, q ? .55 : .66, .005)); if (r.chance(.15)) s.add('kick', i, 3.75, 0, .3, .3);
          [1, 3].forEach(b2 => { s.add('snare', i, b2, 0, .4, .42, .004, .014); s.add('xstick', i, b2, 0, .3, .22, .004, .01); });
          for (let e = 0; e < 8; e++) if (!r.chance(.06)) s.add('hat', i, e / 2, 0, .25, (e % 2 ? .2 : .32) + r.near(.04), .005);
          if (r.chance(.2)) s.add('hat', i, r.pick([1.75, 3.75]), 0, .2, .17);
        }
      }
      v = voice(bars[T][0], v, 52, 70); v.forEach((m, j) => s.add('rhodes', T, 0, m, 7, .4, 0, j * .03)); s.add('bass', T, 0, nearest(key, 36, 28, 43), 5, .55);
      return { ev: s.ev, len: s.end(T + 2) - .5, key: KEYNAME[key] + ' major', bpm };
    },

    acoustic(r) {
      const key = r.pick([0, 7, 2, 9, 4, 5]), bpm = Math.round(r.range(82, 96)), s = score(r, bpm, .515);
      const PR = ['0a|7a/11|9c|5a', '0a|4c|5a|7t', '9c|5a|0a|7a', '0a|9c|5a|7a', '5a|0a/4|2c|7t', '2c|7a|0a|9c', '0a|0a/4|5a|7t'];
      const a = r.pick(PR), b = r.pick(PR.filter(x => x !== a)), pa = x => parse(x, key), plan = [a, a, a, b, b, a, a, b, a], bars = plan.flatMap(pa), T = bars.length; bars.push(...pa('0a|0a')); s.slow[T - 1] = 1.08; s.slow[T] = 1.2;
      const P = r.pick([[0, 2, 1, 3, 2, 1, 3, 1], [0, 1, 2, 3, 1, 2, 3, 2], [0, 2, 3, 1, 2, 3, 1, 2], [0, 3, 2, 1, 3, 2, 1, 2]]); let v = null; const st = { b: 43 }, bs = { b: 38 };
      for (let p = 1; p < plan.length; p++) if (p !== 4) melody(r, bars.slice(p * 4, p * 4 + 4), 'ballad', { center: 72, lo: 64, hi: 81, density: .78 }).forEach(n => s.add('guitar', p * 4 + n.bar, n.beat, n.m, n.d * 1.4, n.v + .1, .008, .006));
      for (let i = 0; i < T; i++) {
        const c = bars[i][0], p = i >> 2; v = voice(c, v, 52, 69); const root = nearest(c.bass, st.b, 40, 52), alt = nearest(c.root + 7, root + 4, 40, 55); st.b = root;
        s.add('guitar', i, 0, root, 2.2, .52); s.add('guitar', i, 2, r.chance(.7) ? alt : root, 1.9, .42);
        P.forEach((k, e) => { if (e === 0 || r.chance(.12)) return; s.add('guitar', i, e / 2, v[k % v.length], 1.6, .3 + (e % 2 ? 0 : .05) + r.near(.05), .008); });
        if (p > 1 && p !== plan.length - 1) { const b0 = nearest(c.bass, bs.b, 28, 43); bs.b = b0; s.add('bass', i, 0, b0, 1.9, .42); if (p > 2) s.add('bass', i, 2, r.chance(.6) ? b0 : nearest(c.root + 7, b0, 28, 45), 1.6, .36); }
        if (p > 2 && p !== plan.length - 1) for (let e = 0; e < 8; e++) s.add(e % 2 ? 'shu' : 'shd', i, e / 2, 0, .3, (e % 4 === 2 ? .2 : .1) + r.near(.02), .004);
      }
      v = voice(bars[T][0], v, 52, 69);[nearest(key, 43, 40, 52), ...v].forEach((m, j) => s.add('guitar', T, 0, m, 6, .42, 0, j * .055));
      return { ev: s.ev, len: s.end(T + 2) + .3, key: KEYNAME[key] + ' major', bpm };
    },

    piano(r) {
      const key = r.pick([0, 5, 3, 8, 10, 2, 7]), bpm = Math.round(r.range(58, 68)), s = score(r, bpm, .5);
      const PR = ['0M|5M|9m|7s', '5M|4p|2m|0M', '0M|7s|5M|5n', '9m|4p|5M|0M', '0M|4p|5M|7s', '5M|7s|4p|9m', '2m|7s|0M|5M'];
      const a = r.pick(PR), b = r.pick(PR.filter(x => x !== a)), pa = x => parse(x, key), plan = [a, a, a, b, a, b, a], bars = plan.flatMap(pa), T = bars.length; bars.push(...pa('0M|0M'));
      bars.forEach((_, i) => { s.slow[i] = 1 + r.near(.02) + (i % 4 === 3 ? .045 : 0); }); s.slow[T - 1] = 1.14; s.slow[T] = 1.25;
      let v = null; const st = { b: 41 }, P = r.pick([[[1, 0], [1.5, 1], [2, 2], [3, 1]], [[.5, 0], [1, 1], [1.5, 2], [2, 3], [3, 1]], [[1, 0], [1, 2], [2, 1], [3, 0], [3, 2]]]);
      for (let p = 1; p < plan.length; p++) melody(r, bars.slice(p * 4, p * 4 + 4), 'ballad', { center: p > 3 ? 77 : 74, lo: 66, hi: 88, density: .84 }).forEach(n => s.add('piano', p * 4 + n.bar, n.beat, n.m, n.d * 1.6, n.v + .02, .014, .01));
      for (let i = 0; i < T; i++) {
        const c = bars[i][0]; v = voice(c, v, 53, 70); const root = nearest(c.bass, st.b, 34, 46); st.b = root;
        s.add('piano', i, 0, root, 4.2, .42, .01); if (r.chance(.6)) s.add('piano', i, .5, root + (c.q === 'h' ? 6 : 7), 3.6, .27, .01);
        P.forEach(([b2, k]) => { if (!r.chance(.08)) s.add('piano', i, b2, v[k % v.length], 4 - b2 + .5, .26 + r.near(.05), .012); });
      }
      v = voice(bars[T][0], v, 53, 70);[nearest(key, 38, 34, 46), ...v, nearest(key + 14, 79, 74, 86)].forEach((m, j) => s.add('piano', T, 0, m, 8, .34, 0, j * .07));
      return { ev: s.ev, len: s.end(T + 2) + 1, key: KEYNAME[key] + ' major', bpm };
    }
  };
  /* 악기별 크기, 울림, 좌우 자리 */
  const MIX = {
    jazz: { gain: 1.0, piano: [1.05, .16, -.12], bass: [.62, .05, .1], stir: [.85, .1, .25], tap: [1.7, .12, .22], ride: [1.5, .14, .35], foot: [1.5, .1, .3], kick: [.5, .05, 0] },
    bossa: { gain: 1.0, guitar: [.85, .14, .25], piano: [1.2, .2, -.22], rhodes: [1.0, .16, -.22], bass: [.6, .04, 0], shd: [1.5, .1, -.35], shu: [1.9, .1, -.35], xstick: [1.5, .14, .3], kick: [.5, .04, 0], foot: [1.3, .1, .2] },
    lofi: { gain: 1.05, lp: 4600, wow: 1, rhodes: [1.0, .18, -.1], piano: [1.1, .3, .2], bass: [.7, .02, 0], kick: [.52, .03, 0], snare: [1.3, .14, .05], xstick: [1.2, .16, .05], hat: [2.6, .06, .25] },
    acoustic: { gain: 1.15, guitar: [.95, .17, -.05], bass: [.62, .04, .1], shd: [1.3, .1, .35], shu: [1.5, .1, .35] },
    piano: { gain: 1.45, piano: [1, .28, 0] }
  };
  const NEEDS = { jazz: ['piano', 'bass', 'drums'], bossa: ['guitar', 'piano', 'rhodes', 'bass', 'drums'], lofi: ['rhodes', 'piano', 'bass', 'drums'], acoustic: ['guitar', 'bass', 'drums'], piano: ['piano'] };
  const PITCHED = { piano: 1, rhodes: 1, guitar: 1, bass: 1 };

  const makeTune = (style, seed) => { const t = STYLES[style](rng(seed)); t.ev.sort((a, b) => a.t - b.t); t.style = style; return t; };

  /* 녹음 묶음: 맨 앞의 신호음 위치로 MP3 디코더마다 다른 앞쪽 여백을 맞춘다 */
  function bank(name, buf, idx) {
    const d = buf.getChannelData(0), n = Math.floor(buf.sampleRate * .25); let k = 0; for (let i = 0; i < n; i++) if (Math.abs(d[i]) > Math.abs(d[k])) k = i;
    const off = k / buf.sampleRate - .1, map = {};
    if (PITCHED[name]) { map.list = idx.map(([m, o, l]) => ({ m, o: o + off, l })); return { buf, map }; }
    for (const [key, o, l, a] of idx) (map[key] ||= []).push({ o: o + off, l, a });
    return { buf, map };
  }
  function impulse(ctx, sec = 1.7) {
    const n = Math.floor(ctx.sampleRate * sec), b = ctx.createBuffer(2, n, ctx.sampleRate), r = rng(7);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c); let y = 0;
      for (let i = 0; i < n; i++) { const t = i / ctx.sampleRate, k = Math.min(.75, .25 + t * .5); y = y * k + (r() * 2 - 1) * (1 - k); d[i] = y * Math.exp(-t * 4.2) * (t < .012 ? t / .012 * .4 : 1); }
      for (let e = 0; e < 7; e++) { const i = Math.floor(ctx.sampleRate * (.011 + r() * .045)); d[i] += (r() * 2 - 1) * .5; }
    }
    return b;
  }

  /* 한 스타일의 연주 자리(악기별 채널). 스타일을 바꾸면 통째로 줄이고 버린다. */
  class Stage {
    constructor(ctx, out, ir, style, banks) {
      this.ctx = ctx; this.style = style; this.banks = banks; this.live = new Set(); this.ch = {}; this.rr = {};
      const mx = this.mx = MIX[style], bus = this.bus = ctx.createGain(); bus.gain.value = mx.gain;
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 38;
      const sh = ctx.createBiquadFilter(); sh.type = 'highshelf'; sh.frequency.value = 5200; sh.gain.value = -3.5;
      let tail = bus; const chain = [hp, sh]; if (mx.lp) { const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = mx.lp; lp.Q.value = .4; chain.push(lp); }
      for (const n of chain) { tail.connect(n); tail = n; } tail.connect(out); this.tail = tail;
      this.rev = ctx.createConvolver(); this.rev.normalize = true; this.rev.buffer = ir; const rg = ctx.createGain(); rg.gain.value = 2.2; this.rev.connect(rg); rg.connect(bus);
      if (mx.wow) { this.wow = ctx.createOscillator(); this.wow.frequency.value = .45; this.wowG = ctx.createGain(); this.wowG.gain.value = 5; this.wow.connect(this.wowG); this.wow.start(); }
    }
    channel(inst) {
      if (this.ch[inst]) return this.ch[inst];
      const [g, s, p] = this.mx[inst] || [.5, .1, 0], c = this.ctx, G = c.createGain(), P = c.createStereoPanner(), S = c.createGain(); G.gain.value = g; P.pan.value = p; S.gain.value = s;
      G.connect(P); P.connect(this.bus); P.connect(S); S.connect(this.rev); return this.ch[inst] = G;
    }
    play(e, t) {
      const c = this.ctx, src = c.createBufferSource(), g = c.createGain(), pitched = PITCHED[e.i], bk = this.banks[pitched ? e.i : 'drums']; if (!bk) return;
      let z, len, off, when = t; src.buffer = bk.buf;
      if (pitched) {
        const L = bk.map.list, pool = L.filter(x => x.m === L.reduce((a, y) => Math.abs(y.m - e.m) < Math.abs(a - e.m) ? y.m : a, L[0].m));
        const k = this.rr[e.i + e.m] = (this.rr[e.i + e.m] || 0) + 1; z = pool[k % pool.length]; src.playbackRate.value = Math.pow(2, (e.m - z.m) / 12);
        if (this.wow && e.i !== 'bass') this.wowG.connect(src.detune);
        const amp = Math.pow(e.v, 1.35) * 1.15, rel = e.i === 'piano' ? .22 : e.i === 'bass' ? .09 : .16; len = Math.min(z.l / src.playbackRate.value, e.d + rel * 4); off = z.o;
        const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = .2; f.frequency.value = clamp((e.i === 'bass' ? 1400 : 1500) + e.v * e.v * 11000 + (e.m - 48) * 40, 700, 14000);
        g.gain.setValueAtTime(amp, when); g.gain.setTargetAtTime(0, when + Math.max(.05, e.d), rel); src.connect(f); f.connect(g);
      } else {
        const pool = bk.map[e.i]; let k = Math.floor(Math.random() * pool.length); if (pool.length > 1 && k === this.rr[e.i]) k = (k + 1) % pool.length; this.rr[e.i] = k; z = pool[k];
        if (e.i === 'stir') { // 브러시로 북면을 쓰는 소리: 박마다 부풀렸다 줄인다
          when = t - .13; len = e.d + .1; off = z.o + Math.random() * Math.max(0, z.l - len - .1);
          g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(e.v, t + .03); g.gain.setTargetAtTime(0, t + .06, e.d * .33);
        } else { when = t - z.a; len = z.l; off = z.o; g.gain.setValueAtTime(Math.pow(e.v, 1.15) * 1.1, when); if (e.i === 'tap' || e.i === 'shd' || e.i === 'shu') src.playbackRate.value = 1 + (Math.random() - .5) * .05; }
        src.connect(g);
      }
      if (when < c.currentTime) { if (when + len < c.currentTime) return; when = c.currentTime; }
      g.connect(this.channel(e.i)); src.start(when, Math.max(0, off), len * (src.playbackRate.value || 1)); this.live.add(src);
      src.onended = () => { this.live.delete(src); if (this.wow) try { this.wowG.disconnect(src.detune); } catch { } g.disconnect(); };
    }
    leave(sec = 1.4) {
      const t = this.ctx.currentTime; this.bus.gain.cancelScheduledValues(t); this.bus.gain.setValueAtTime(this.bus.gain.value, t); this.bus.gain.linearRampToValueAtTime(0, t + sec);
      for (const s of this.live) try { s.stop(t + sec); } catch { } setTimeout(() => { this.tail.disconnect(); this.wow?.stop(); }, sec * 1000 + 2500);
    }
  }

  class Band {
    constructor(ctx, out, load, onTune) { Object.assign(this, { ctx, out, load, onTune, banks: {}, ir: impulse(ctx), stage: null, tok: 0 }); this.timer = setInterval(() => this.tick(), 400); }
    async set(style) {
      const tok = ++this.tok; if (!style) { this.stage?.leave(); this.stage = null; this.onTune(null); return; }
      const need = NEEDS[style]; await Promise.all(need.map(async n => { this.banks[n] ||= await this.load(n, bank); })); if (tok !== this.tok) return;
      this.stage?.leave(); this.stage = new Stage(this.ctx, this.out, this.ir, style, this.banks); this.begin(this.ctx.currentTime + .25);
    }
    begin(at) { this.tune = makeTune(this.stage.style, (Math.random() * 4294967296) >>> 0); this.t0 = at; this.k = 0; this.onTune(this.tune); this.tick(); }
    next() { if (this.stage) { const s = this.stage.style; this.stage.leave(.8); this.stage = new Stage(this.ctx, this.out, this.ir, s, this.banks); this.begin(this.ctx.currentTime + .7); } }
    tick() {
      if (!this.stage || !this.tune || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime, ahead = now + 4;
      while (this.k < this.tune.ev.length && this.t0 + this.tune.ev[this.k].t < ahead) { const e = this.tune.ev[this.k++], t = this.t0 + e.t; if (t > now - .05) this.stage.play(e, Math.max(t, now)); }
      if (this.k >= this.tune.ev.length && now > this.t0 + this.tune.len + 1.5) this.begin(now + .4);
    }
    get pos() { return this.tune ? clamp((this.ctx.currentTime - this.t0) / this.tune.len, 0, 1) : 0; }
  }

  /* 반복 재생할 녹음: 끝부분을 처음과 겹쳐 이음매를 없앤다 */
  function loopable(ctx, buf, x = 2.5) {
    const sr = buf.sampleRate, skip = Math.floor(sr * .08), n = buf.length - skip * 2, f = Math.floor(sr * x), m = n - f, out = ctx.createBuffer(buf.numberOfChannels, m, sr);
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const a = buf.getChannelData(c).subarray(skip, skip + n), o = out.getChannelData(c); o.set(a.subarray(0, m));
      for (let i = 0; i < f; i++) { const k = i / f * Math.PI / 2; o[i] = a[i] * Math.sin(k) + a[m + i] * Math.cos(k); }
    }
    return out;
  }
  function noise(ctx, kind, sec = 14) {
    const sr = ctx.sampleRate, n = Math.floor(sr * sec), b = ctx.createBuffer(2, n, sr);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c); let b0 = 0, b1 = 0, b2 = 0, br = 0;
      for (let i = 0; i < n; i++) {
        const w = Math.random() * 2 - 1;
        if (kind === 'white') d[i] = w * .075;
        else if (kind === 'pink') { b0 = .99765 * b0 + w * .099046; b1 = .963 * b1 + w * .2965164; b2 = .57 * b2 + w * 1.0526913; d[i] = (b0 + b1 + b2 + w * .1848) * .045; }
        else { br = (br + .02 * w) / 1.02; d[i] = br * .55; }
      }
    }
    return loopable(ctx, b, 1);
  }
  return { Band, Stage, makeTune, bank, impulse, loopable, noise, NEEDS, STYLES };
})();
