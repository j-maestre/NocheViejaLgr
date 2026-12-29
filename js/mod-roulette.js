// ============================================================
//  MÓDULO: RULETA DE LA BANCA (en ⚔️ Duelo → Ruleta; icono .rl-icon dibujado con CSS)
//  Ruleta europea (37 casillas, en su orden real) contra la Banca.
//  Tablero real: números sueltos (35 a 1), docenas y columnas (2 a 1),
//  rojo/negro, par/impar y 1-18/19-36 (1 a 1). Sin límite de apuesta:
//  puedes jugarte todo lo que tengas.
//  Cada tirada es una tx `payout` de tipo `roulette` con el neto del jugador.
//  También en mesa (🃏 Mesas → Ruleta): varios a la vez en el mismo tablero.
// ============================================================
(window.MNModules = window.MNModules || []).push((function () {
  'use strict';
  let MN;
  const WHEEL = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
  const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
  const color = (n) => (n === 0 ? 'green' : RED.has(n) ? 'red' : 'black');
  const CHIPS = [1, 5, 10, 25, 100, 500];

  // Apuestas: clave → { label, pays (x a 1), wins(n) }
  const BETS = {};
  for (let n = 0; n <= 36; n++) BETS['n' + n] = { label: String(n), pays: 35, wins: (x) => x === n };
  [1, 2, 3].forEach((d) => { BETS['d' + d] = { label: `${d}.ª docena`, pays: 2, wins: (x) => x >= (d - 1) * 12 + 1 && x <= d * 12 }; });
  [1, 2, 3].forEach((c) => { BETS['c' + c] = { label: `${c}.ª columna`, pays: 2, wins: (x) => x > 0 && (x - c) % 3 === 0 }; });
  Object.assign(BETS, {
    low: { label: '1-18', pays: 1, wins: (x) => x >= 1 && x <= 18 }, high: { label: '19-36', pays: 1, wins: (x) => x >= 19 },
    even: { label: 'Par', pays: 1, wins: (x) => x > 0 && x % 2 === 0 }, odd: { label: 'Impar', pays: 1, wins: (x) => x % 2 === 1 },
    red: { label: 'Rojo', pays: 1, wins: (x) => RED.has(x) }, black: { label: 'Negro', pays: 1, wins: (x) => x > 0 && !RED.has(x) },
  });

  let bets = {}; let history = []; let lastBets = null; let chip = 5; let spinning = false;
  const total = () => Object.values(bets).reduce((a, v) => a + v, 0);
  const sum = (b) => Object.values(b).reduce((a, v) => a + v, 0);
  const winOf = (b, result) => Object.entries(b).reduce((a, [k, v]) => a + (BETS[k].wins(result) ? v * (BETS[k].pays + 1) : 0), 0);
  const roll = () => crypto.getRandomValues(new Uint32Array(1))[0] % 37;
  // En una mesa, lo de una tirada que aún está girando no cuenta (si no, el saldo la destriparía)
  const unseen = () => (room ? MN.S.txs.filter((t) => t.rlTable === room.id && t.rlN > room.shown && !t.voided) : []);
  const balance = () => { const m = MN.me(); return m ? unseen().reduce((a, t) => a - ((t.payouts || {})[m.id] || 0), MN.balances()[m.id] || 0) : 0; };

  // ---------------------------------------------------------- cilindro (SVG)
  function wheelSvg() {
    const R = 140; const step = 360 / 37; const rad = (a) => (a - 90) * Math.PI / 180;
    const pt = (a, r) => `${(150 + r * Math.cos(rad(a))).toFixed(2)},${(150 + r * Math.sin(rad(a))).toFixed(2)}`;
    const slices = WHEEL.map((n, i) => {
      const a0 = i * step - step / 2; const a1 = a0 + step;
      const fill = n === 0 ? '#1f8a4c' : RED.has(n) ? '#c0182f' : '#151515';
      return `<path d="M150,150 L${pt(a0, R)} A${R},${R} 0 0,1 ${pt(a1, R)} Z" fill="${fill}" stroke="#c8961c" stroke-width=".8"/>
        <text x="${pt(i * step, R - 14).split(',')[0]}" y="${pt(i * step, R - 14).split(',')[1]}" fill="#fff" font-size="11" font-weight="700" text-anchor="middle" dominant-baseline="middle" transform="rotate(${i * step} ${pt(i * step, R - 14).replace(',', ' ')})">${n}</text>`;
    }).join('');
    const spokes = Array.from({ length: 8 }, (_, k) => `<line x1="150" y1="150" x2="${pt(k * 45, 70).split(',')[0]}" y2="${pt(k * 45, 70).split(',')[1]}" stroke="#e8c65a" stroke-width="5" stroke-linecap="round"/>`).join('');
    return `<svg viewBox="0 0 300 300" class="rl-svg">
      <circle cx="150" cy="150" r="149" fill="#4a2a10" stroke="#c8961c" stroke-width="2"/>
      <g id="rl-wheel">${slices}<circle cx="150" cy="150" r="104" fill="#3a2410" stroke="#c8961c" stroke-width="2"/>
        <circle cx="150" cy="150" r="78" fill="#2a180a"/>${spokes}<circle cx="150" cy="150" r="18" fill="#e8c65a" stroke="#8a6a10" stroke-width="2"/></g>
      <circle id="rl-ball" cx="150" cy="18" r="6.5" fill="#fff" stroke="#999" stroke-width=".8"/>
      <polygon points="150,2 144,-8 156,-8" fill="#f5c542"/></svg>`;
  }

  // Animación: el cilindro gira en un sentido y la bola en el contrario, cae y se queda en la casilla
  function animate(result) {
    return new Promise((res) => {
      const wheel = MN.$('#rl-wheel'); const ball = MN.$('#rl-ball'); if (!wheel || !ball) return res();
      const step = 360 / 37; const idx = WHEEL.indexOf(result);
      const w0 = Number(wheel.dataset.a || 0); const w1 = w0 + 720 + Math.random() * 360;   // vueltas del cilindro
      const pocket = w1 + idx * step;                                                      // dónde queda la casilla
      const b1 = pocket - 360 * 4;                                                         // la bola da 4 vueltas al revés
      const b0 = b1 + 360 * 4 + 200;
      const D = 6500; const t0 = performance.now(); let lastTick = 0;
      const ease = (k) => 1 - Math.pow(1 - k, 3);
      const frame = (t) => {
        const k = Math.min(1, (t - t0) / D); const e = ease(k);
        const wa = w0 + (w1 - w0) * e; const ba = b0 + (b1 - b0) * e;
        const r = k < 0.65 ? 133 : 133 - (133 - 116) * Math.min(1, (k - 0.65) / 0.25); // cae hacia las casillas
        const bounce = k > 0.65 && k < 0.92 ? Math.sin(k * 90) * 3 * (1 - k) : 0;
        wheel.setAttribute('transform', `rotate(${wa} 150 150)`);
        const rr = (ba - 90) * Math.PI / 180;
        ball.setAttribute('cx', 150 + (r + bounce) * Math.cos(rr)); ball.setAttribute('cy', 150 + (r + bounce) * Math.sin(rr));
        if (k > 0.6 && t - lastTick > 70 + k * 220 && k < 0.95) { lastTick = t; if (MN.fx) MN.fx.play('tick'); }
        if (k < 1) requestAnimationFrame(frame); else { wheel.dataset.a = w1 % 360; res(); }
      };
      requestAnimationFrame(frame);
    });
  }

  // ---------------------------------------------------------- tablero (vertical, para el móvil)
  function boardHtml() {
    const cell = (key, html, cls = '', style = '') => `<button type="button" class="rl-cell ${cls}" data-rbet="${key}" style="${style}">${html}<span class="rl-chip" data-for="${key}"></span><span class="rl-oth" data-oth="${key}"></span></button>`;
    let h = cell('n0', '0', 'green', 'grid-column:2/5;grid-row:1');
    for (let n = 1; n <= 36; n++) { const row = Math.ceil(n / 3) + 1; const col = ((n - 1) % 3) + 2; h += cell('n' + n, n, color(n), `grid-column:${col};grid-row:${row}`); }
    [1, 2, 3].forEach((d) => { h += cell('d' + d, `${d}.ª<br>12`, 'out', `grid-column:1;grid-row:${(d - 1) * 4 + 2}/span 4`); });
    const sides = [['low', '1-18'], ['even', 'PAR'], ['red', '<i class="rl-dot red"></i>'], ['black', '<i class="rl-dot black"></i>'], ['odd', 'IMPAR'], ['high', '19-36']];
    sides.forEach(([k, l], i) => { h += cell(k, l, 'out', `grid-column:5;grid-row:${i * 2 + 2}/span 2`); });
    [1, 2, 3].forEach((c) => { h += cell('c' + c, '2:1', 'out', `grid-column:${c + 1};grid-row:14`); });
    return `<div class="rl-board">${h}</div>`;
  }
  function paintBets() {
    MN.$$('.rl-chip').forEach((el) => { const v = bets[el.dataset.for] || 0; el.textContent = v || ''; el.classList.toggle('on', !!v); });
    const t = total(); const bal = balance();
    MN.$('#rl-total').innerHTML = `Apuesta: <b>${t}</b> · Tienes <b>${bal}</b>`;
    if (room) return paintRoom();
    MN.$('#rl-spin').disabled = spinning || !t || t > bal;
  }

  // ---------------------------------------------------------- mesa de ruleta: varios a la vez
  //  Todos ponen fichas en el mismo tablero y sale el mismo número para todos. La cuenta atrás
  //  empieza con la primera ficha; si todos están listos, se gira antes. Mientras se apuesta, las
  //  fichas de cada uno van por flappy/{mesa}/live/{jugador}. La tirada y lo que gana o pierde cada
  //  uno se guardan de una vez (transacción): sale un único número aunque lo pidan dos móviles.
  //  La mesa se queda siempre en `open`: se puede entrar y salir cuando se quiera.
  const WAIT = 30000;   // desde la primera ficha hasta «¡No va más!»
  const GRACE = 1200;   // margen para que lleguen las últimas fichas
  const STALE = 75000;  // fichas de alguien que se fue sin que nadie girara: no cuentan
  const IDLE = 45000;   // quien lleva este rato sin tocar nada no frena el «todos listos»
  let room = null;
  const tableOf = (id) => (MN.S.tables || []).find((t) => t.id === id);
  const roundOf = (t) => ((t.rl && t.rl.n) || 0) + 1;
  const readBets = (s) => {
    let o = {}; try { o = JSON.parse(s) || {}; } catch (e) { /* nada */ }
    return Object.fromEntries(Object.entries(o).filter(([k, v]) => BETS[k] && Number.isInteger(v) && v > 0));
  };

  // Qué fichas hay en la ronda `n`, cuándo se cierra y si ya toca girar
  function plan(live, n, now) {
    const here = Object.entries(live).filter(([, d]) => d && d.here);
    const list = here.filter(([, d]) => d.r === n && d.since && now - d.since < STALE).map(([id, d]) => [id, readBets(d.bets)]).filter(([, b]) => sum(b) > 0);
    const closeAt = list.length ? Math.min(...list.map(([id]) => live[id].since)) + WAIT : 0;
    const ready = list.length > 0 && list.every(([id]) => live[id].ready) && here.every(([, d]) => now - (d.act || 0) > IDLE || (d.r === n && d.ready));
    return { list, closeAt, due: !!closeAt && (ready || now >= closeAt + GRACE) };
  }

  // La tirada: a partir de lo guardado en ese momento, qué hay que escribir (null = aún no toca)
  function settle(t, live) {
    if (!t || t.status !== 'open' || MN.ended()) return null;
    const now = Date.now(); const n = roundOf(t); const p = plan(live, n, now); if (!p.due) return null;
    const bal = MN.balances(); const result = roll(); const res = {}; const txs = [];
    p.list.forEach(([pid, b]) => {
      const bet = sum(b); if (bet > (bal[pid] || 0)) return; // ya no tiene esas fichas: su apuesta no entra
      const won = winOf(b, result); const net = won - bet;
      res[pid] = { bet, won, bets: JSON.stringify(b) };
      txs.push({ id: `rl_${t.id}_${n}_${pid}`, type: 'payout', kind: 'roulette', ts: now, player: pid, result, bet, won, payouts: net ? { [pid]: net } : {}, rlTable: t.id, rlN: n });
    });
    return { patch: { rl: { n, result, at: now, res }, rlHist: [result, ...(t.rlHist || [])].slice(0, 12) }, txs };
  }
  async function commitSpin(id, live) {
    if (Store.mode !== 'firebase') {
      const t = tableOf(id); const s = settle(t, live);
      return s && Store.putMany({ tables: [Object.assign({}, t, s.patch)], txs: s.txs });
    }
    const db = firebase.firestore(); const g = db.collection('games').doc(window.MN_CONFIG.gameId);
    const ref = g.collection('tables').doc(id); const pids = Object.keys(live);
    return db.runTransaction(async (tx) => {
      const [snap, ...ds] = await Promise.all([ref, ...pids.map((pid) => g.collection('flappy').doc(id).collection('live').doc(pid))].map((r) => tx.get(r)));
      const cur = {}; ds.forEach((d, i) => { if (d.exists) cur[pids[i]] = d.data(); });
      const s = settle(snap.exists ? Object.assign({}, snap.data(), { id }) : null, cur); if (!s) return;
      tx.update(ref, s.patch);
      s.txs.forEach((x) => tx.set(g.collection('txs').doc(x.id), x));
    });
  }
  async function trySpin() {
    const r = room; if (r.trying) return;
    r.trying = true;
    try { await commitSpin(r.id, r.live); } catch (e) { console.warn('ruleta', e); await new Promise((ok) => setTimeout(ok, 1500)); }
    r.trying = false;
  }

  // Mis fichas para los demás (los toques seguidos van en un solo envío)
  function send(now) {
    const r = room; clearTimeout(r.sendT);
    const go = () => { r.sendT = null; r.beat = Date.now(); r.api.setLive(r.id, r.me, { r: r.shown + 1, bets: JSON.stringify(bets), since: r.since, ready: r.ready, here: true, act: r.act, at: r.beat }).catch(() => {}); };
    if (now) go(); else r.sendT = setTimeout(go, 400);
  }
  function touched(ready = false) {
    const r = room; if (!r) return;
    r.act = Date.now(); r.since = total() ? r.since || r.act : 0; r.ready = ready; send(ready);
  }
  const roomClosed = () => !!room && !!room.closeAt && Date.now() >= room.closeAt;

  function paintRoom() {
    const r = room; const now = Date.now(); const t = total(); const n = r.shown + 1;
    const res = spinning && r.now ? r.now.res : null;
    const betsOf = (id) => { if (id === r.me) return bets; if (res) return res[id] ? readBets(res[id].bets) : {}; const d = r.live[id]; return d && d.here && d.r === n && now - d.since < STALE ? readBets(d.bets) : {}; };
    const ids = [...new Set([r.me, ...Object.entries(r.live).filter(([id, d]) => d.here && now - (d.at || 0) < 150000 && MN.S.players.some((p) => p.id === id)).map(([id]) => id), ...Object.keys(res || {})])];
    // Fichas de los demás en cada casilla
    const oth = {}; ids.filter((id) => id !== r.me).forEach((id) => Object.entries(betsOf(id)).forEach(([k, v]) => { oth[k] = (oth[k] || 0) + v; }));
    MN.$$('.rl-oth').forEach((el) => { const v = oth[el.dataset.oth] || ''; if (el.textContent !== String(v)) el.textContent = v; });
    // Quién está en la mesa: lo que apuesta, si está listo o lo que sacó en la última
    const html = ids.map((id) => {
      const b = sum(betsOf(id)); const last = !spinning && !b && r.last && r.last.res[id]; const net = last ? last.won - last.bet : 0;
      const ok = !spinning && (id === r.me ? r.ready : r.live[id] && r.live[id].r === n && r.live[id].ready);
      return `<span class="rl-seat ${ok ? 'ok' : ''}">${MN.face(MN.player(id), 'mini')} ${id === r.me ? 'Tú' : MN.esc(MN.player(id).name)} ${b ? `<b>${b}</b>` : last ? `<b class="${net >= 0 ? 'up' : 'down'}">${net > 0 ? '+' : net === 0 ? '±' : ''}${net}</b>` : ''}${ok ? ' ✅' : ''}</span>`;
    }).join('');
    const box = MN.$('#rl-seats'); if (r.html !== html) { r.html = html; box.innerHTML = html; }
    const left = Math.ceil((r.closeAt - now) / 1000);
    MN.$('#rl-wait').textContent = spinning || roomClosed() ? '¡No va más!' : r.closeAt ? `⏳ Gira en ${left} s` : 'Pon fichas y empieza la cuenta atrás';
    MN.$('#rl-wait').classList.toggle('hot', !!r.closeAt && left <= 5);
    const go = MN.$('#rl-spin');
    go.disabled = spinning || roomClosed() || (!t && !r.closeAt) || t > balance();
    go.textContent = r.ready ? '✅ Esperando al resto…' : t || !r.closeAt ? '✅ ¡Listo!' : 'Esta la paso';
  }

  // Ha salido un número en mi mesa: la bola gira a la vez para todos
  async function reveal(rl) {
    const r = room; const mine = rl.res[r.me]; const had = total();
    spinning = true; r.now = rl; clearTimeout(r.sendT); r.sendT = null;
    bets = mine ? readBets(mine.bets) : {}; if (mine) lastBets = Object.assign({}, bets);
    MN.$('#rl-result').innerHTML = ''; MN.$$('.rl-cell.win').forEach((x) => x.classList.remove('win'));
    paintBets(); MN.$('#roulette').scrollTo({ top: 0, behavior: 'smooth' });
    await animate(rl.result);
    const net = mine ? mine.won - mine.bet : 0;
    MN.$('#rl-result').innerHTML = `<div class="rl-num ${color(rl.result)}">${rl.result}</div>${mine ? `<div class="rl-net ${net >= 0 ? 'up' : 'down'}">${net > 0 ? `+${net}` : net === 0 ? '±0' : net}</div>` : ''}`;
    MN.$$('.rl-cell').forEach((c) => c.classList.toggle('win', c.dataset.rbet === 'n' + rl.result || (!!bets[c.dataset.rbet] && BETS[c.dataset.rbet].wins(rl.result))));
    r.shown = rl.n; r.last = rl; r.now = null; r.since = 0; r.ready = false; r.closeAt = 0;
    const t = tableOf(r.id); paintHist((t && t.rlHist) || [rl.result]);
    if (MN.fx && mine) { MN.fx.play(net > 0 ? 'win' : net < 0 ? 'lose' : 'tick'); if (net >= mine.bet * 5) MN.fx.confetti({ count: 220 }); }
    if (!mine && had) MN.toast('Tu apuesta no ha entrado en esta tirada: conservas tus fichas', 'bad');
    bets = {}; stack.length = 0; spinning = false;
    MN.$('[data-rl="repeat"]').disabled = !lastBets;
    paintBets(); MN.renderAll();
  }

  // Cada cuarto de segundo y con cada cambio: cuenta atrás, tirada nueva o mesa cerrada
  function checkRoom() {
    const r = room; if (!r || spinning) return;
    const t = tableOf(r.id); const now = Date.now();
    if (!t || t.status !== 'open' || MN.ended()) { closeTable(); return MN.toast('La mesa de ruleta se ha cerrado', 'bad'); }
    if (t.rl && t.rl.n > r.shown) return reveal(t.rl);
    if (total() && now - r.since > WAIT + 12000) { r.since = now; send(true); } // no se pudo girar (sin cobertura, móvil bloqueado…): vuelve a contar
    if (now - r.beat > 60000 && document.visibilityState === 'visible') send(true);
    const p = plan(r.live, r.shown + 1, now); r.closeAt = p.closeAt;
    if (roomClosed() && r.sendT) send(true);
    // Gira un móvil cualquiera de los que están; los demás esperan su turno por si ese falla
    if (p.due) { r.dueAt = r.dueAt || now; const i = p.list.map(([id]) => id).sort().indexOf(r.me); if (now >= r.dueAt + (i < 0 ? p.list.length : i) * 800) trySpin(); } else r.dueAt = 0;
    paintBets();
  }

  function openRoom(id) {
    const t = tableOf(id); const api = MN.liveApi && MN.liveApi(); if (!t || t.status !== 'open' || !api) return;
    open(t, api);
  }

  // ---------------------------------------------------------- abrir la mesa
  function open(t, api) {
    const mine = MN.me(); if (!mine) return MN.toast('Siéntate primero a la mesa', 'bad');
    if (!MN.started() || MN.ended()) return MN.toast('La ruleta solo gira durante la partida', 'bad');
    if (balance() < 1) return MN.needChips(1, 'Apuesta mínima en la ruleta');
    const box = MN.$('#roulette'); box.hidden = false; document.body.classList.add('no-scroll');
    bets = {}; stack.length = 0;
    box.innerHTML = `<div class="rl-inner">
      <div class="rl-top"><div class="ag-title"><span class="rl-icon"></span> ${t ? 'Mesa de ruleta' : 'Ruleta de la Banca'}</div><button type="button" class="tv-exit" data-rl="close">✕</button></div>
      <div class="rl-wheel-wrap">${wheelSvg()}<div class="rl-result" id="rl-result"></div></div>
      <div class="rl-hist" id="rl-hist"></div>
      ${t ? '<div class="rl-seats" id="rl-seats"></div><div class="rl-wait" id="rl-wait"></div>' : ''}
      <div class="rl-chips">${CHIPS.map((c) => `<button type="button" class="rl-chipsel ${c === chip ? 'on' : ''}" data-chip="${c}">${c}</button>`).join('')}<button type="button" class="rl-chipsel all" data-chip="all">TODO</button></div>
      ${boardHtml()}
      <div class="rl-total" id="rl-total"></div>
      <div class="rl-actions"><button type="button" class="btn ghost" data-rl="undo">↶ Deshacer</button><button type="button" class="btn ghost" data-rl="clear">Borrar</button>
        <button type="button" class="btn ghost" data-rl="repeat" ${lastBets ? '' : 'disabled'}>🔁 Repetir</button></div>
      <button type="button" class="btn primary rl-go" id="rl-spin" data-rl="${t ? 'ready' : 'spin'}"><span class="rl-icon"></span> ¡Girar!</button></div>`;
    paintHist(t ? t.rlHist || [] : history);
    if (t) {
      const r = room = { id: t.id, me: mine.id, api, live: {}, shown: roundOf(t) - 1, since: 0, ready: false, closeAt: 0, act: Date.now(), beat: 0 };
      send(true);
      r.unwatch = api.watchLive(t.id, (o) => { r.live = o; if (room === r && !spinning) paintBets(); });
      r.timer = setInterval(checkRoom, 250);
    }
    paintBets();
  }
  const paintHist = (list) => { MN.$('#rl-hist').innerHTML = list.map((n) => `<span class="${color(n)}">${n}</span>`).join(''); };
  // Al salir de una mesa se retiran las fichas que aún no han girado
  function leaveRoom() {
    const r = room; if (!r) return;
    clearInterval(r.timer); clearTimeout(r.sendT); r.unwatch(); room = null; bets = {};
    r.api.setLive(r.id, r.me, { here: false, bets: '{}', since: 0, ready: false, at: Date.now() }).catch(() => {});
  }
  function closeTable() { if (spinning) return; leaveRoom(); const box = MN.$('#roulette'); box.hidden = true; box.innerHTML = ''; document.body.classList.remove('no-scroll'); }

  const stack = [];
  async function spin() {
    const mine = MN.me(); const t = total();
    if (!mine || spinning || !t) return;
    if (t > balance()) return MN.toast('No tienes tantas fichas', 'bad');
    spinning = true; paintBets(); MN.$('#rl-result').innerHTML = '';
    const result = roll();
    lastBets = Object.assign({}, bets);
    await animate(result);
    let won = 0; const winners = [];
    Object.entries(bets).forEach(([k, v]) => { if (BETS[k].wins(result)) { won += v * (BETS[k].pays + 1); winners.push(k); } });
    const net = won - t;
    MN.$('#rl-result').innerHTML = `<div class="rl-num ${color(result)}">${result}</div><div class="rl-net ${net >= 0 ? 'up' : 'down'}">${net > 0 ? `+${net}` : net === 0 ? '±0' : net}</div>`;
    MN.$$('.rl-cell').forEach((c) => c.classList.toggle('win', winners.includes(c.dataset.rbet) || c.dataset.rbet === 'n' + result));
    history = [result, ...history].slice(0, 12);
    paintHist(history);
    if (MN.fx) { MN.fx.play(net > 0 ? 'win' : net < 0 ? 'lose' : 'tick'); if (net >= t * 5) MN.fx.confetti({ count: 220 }); }
    await MN.act(() => Store.put('txs', { id: 'rl_' + Store.uid(), type: 'payout', kind: 'roulette', ts: Date.now(), player: mine.id, result, bet: t, won, payouts: net ? { [mine.id]: net } : {} }));
    bets = {}; stack.length = 0; spinning = false;
    MN.$('[data-rl="repeat"]').disabled = false;
    paintBets();
  }

  function onClick(e) {
    if (e.target.closest('[data-roulette-open]')) return open();
    const box = MN.$('#roulette'); if (!box || box.hidden || !box.contains(e.target)) return;
    const c = e.target.closest('[data-chip]');
    if (c) { chip = c.dataset.chip === 'all' ? 'all' : Number(c.dataset.chip); MN.$$('[data-chip]').forEach((b) => b.classList.toggle('on', b === c)); return; }
    const cell = e.target.closest('[data-rbet]');
    if (cell && !spinning && roomClosed()) return MN.toast('¡No va más!', 'bad');
    if (cell && !spinning) {
      const free = balance() - total(); if (free <= 0) return MN.toast('No te quedan fichas para apostar', 'bad');
      const v = chip === 'all' ? free : Math.min(chip, free);
      bets[cell.dataset.rbet] = (bets[cell.dataset.rbet] || 0) + v; stack.push([cell.dataset.rbet, v]);
      MN.$$('.rl-cell.win').forEach((x) => x.classList.remove('win'));
      if (MN.fx) MN.fx.play('tick');
      touched();
      return paintBets();
    }
    const a = e.target.closest('[data-rl]'); if (!a) return;
    const act = a.dataset.rl;
    if (act === 'close') return closeTable();
    if (spinning || roomClosed()) return;
    if (act === 'ready') { touched(!room.ready); return paintBets(); }
    if (act === 'undo') { const last = stack.pop(); if (last) { bets[last[0]] -= last[1]; if (bets[last[0]] <= 0) delete bets[last[0]]; } }
    if (act === 'clear') { bets = {}; stack.length = 0; }
    if (act === 'repeat' && lastBets) { if (Object.values(lastBets).reduce((x, y) => x + y, 0) > balance()) return MN.toast('No te llega para repetir la apuesta', 'bad'); bets = Object.assign({}, lastBets); }
    if (act === 'spin') return spin();
    touched();
    paintBets();
  }

  return {
    init(api) {
      MN = api;
      MN.registerTx('roulette', {
        line: (t) => ({ icon: '<span class="rl-icon"></span>', text: `${MN.who(t.player)} ${t.won > t.bet ? `gana <b>${t.won - t.bet}</b>` : t.won === t.bet ? 'recupera lo apostado' : `pierde <b>${t.bet - t.won}</b>`} en la ruleta`, sub: `Sale el ${t.result} ${t.result === 0 ? '(verde)' : RED.has(t.result) ? '(rojo)' : '(negro)'} · apostó ${t.bet}` }),
      });
      document.addEventListener('click', onClick);
      MN.rouletteRoom = openRoom;
    },
    onState() { checkRoom(); },
    holdsRank: () => unseen().length > 0,
    render() {
      const el = MN.$('#roulette-card'); if (!el || !MN.S) return;
      const why = !MN.me() ? 'Siéntate a la mesa para jugar.' : !MN.started() ? 'Abre cuando empiece la partida.' : MN.ended() ? 'La mesa está cerrada.' : '';
      const broke = !why && balance() < 1;
      el.classList.toggle('off', !!why || broke);
      el.querySelector('[data-roulette-open]').disabled = !!why || broke;
      MN.$('#rl-card-sub').textContent = why || (broke ? 'No te quedan fichas para apostar.' : 'Pleno, rojo o negro, docenas… Contra la Banca y sin límite de apuesta. Apuesta mínima: 1 ficha.');
      const nc = MN.$('#rl-nochips'); if (nc) nc.innerHTML = broke ? MN.noChips(1, 'Apuesta mínima en la ruleta') : '';
      // Últimas tiradas de todos y cómo le va a la Banca
      const spins = MN.S.txs.filter((t) => t.kind === 'roulette' && !t.voided);
      const bank = spins.reduce((a, t) => a + (t.bet || 0) - (t.won || 0), 0);
      MN.foldCount('du-rl', spins.length);
      const info = MN.$('#rl-bank'); info.hidden = !spins.length;
      info.innerHTML = bank > 0 ? `🏦 La Banca va ganando <b>${bank}</b> fichas en la ruleta.` : bank < 0 ? `🏦 La Banca va perdiendo <b>${-bank}</b> fichas en la ruleta. ¡Aprovechad!` : '🏦 La Banca va empatada en la ruleta.';
      MN.$('#rl-feed').innerHTML = spins.length ? spins.slice(-20).reverse().map((t) => MN.txItem(t, false)).join('')
        : '<li class="empty">Nadie ha girado todavía. ¿Quién se atreve?</li>';
    },
    rules(section) {
      return section('<span class="rl-icon"></span>', 'Ruleta de la Banca', `<ul>
        <li>Ruleta europea (0 al 36) contra la Banca, en <b>⚔️ Duelo → <span class="rl-icon"></span> Ruleta</b>. Sin límite de apuesta: hasta todo lo que tengas.</li>
        <li>Número suelto paga <b>35 a 1</b>; docena y columna, <b>2 a 1</b>; rojo/negro, par/impar, 1-18/19-36, <b>1 a 1</b>. Con el 0 pierden las apuestas sencillas.</li>
        <li><b>Varios a la vez</b>: abrid una mesa de Ruleta en <b>⚔️ Duelo → 🃏 Mesas</b>. Cada uno pone sus fichas en el mismo tablero y sale el mismo número para todos. Con la primera ficha empiezan <b>${WAIT / 1000} segundos</b> de cuenta atrás; si todos estáis listos, se gira antes.</li></ul>`);
    },
  };
})());
