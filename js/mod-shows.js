// ============================================================
//  MÓDULO: ESPECTÁCULOS
//  🎰 Tragaperras al terminar cada duelo: un modificador aleatorio
//     (el mismo en todos los móviles: sale del id del duelo).
//  🎬 Animaciones de los eventos: sorteo de la lotería, expropiación
//     comunista y revelación del cronómetro global.
// ============================================================
(window.MNModules = window.MNModules || []).push((function () {
  'use strict';
  let MN;
  // Solo los duelos a partir de que existe la tragaperras (no cambia los antiguos)
  const SLOTS_SINCE = new Date('2026-10-27T09:00').getTime();
  // Mesas y salas: desde que tienen tragaperras (las anteriores no cambian)
  const TABLE_SLOTS_SINCE = 1793964984354;
  const FILLER = ['🍒', '🍋', '🔔', '⭐', '🍀', '💎', '🍇', '🎲'];

  // ---------------------------------------------------------- modificadores
  const OUTCOMES = [
    { id: 'nothing', w: 40, sym: null, title: 'Nada…', text: () => 'La casa no paga. Otra vez será.' },
    { id: 'double', w: 15, sym: '💰', title: '¡DOBLE!', text: (d) => `${name(d.winner)} cobra el doble: +${d.amount} extra de la Banca` },
    { id: 'consolation', w: 15, sym: '🩹', title: 'Consuelo', text: (d) => `${name(d.loser)} recupera la mitad: +${Math.floor(d.amount / 2)}` },
    { id: 'spectators', w: 12, sym: '👀', title: 'Ronda para el público', text: () => 'Todos los demás jugadores reciben +1 ficha' },
    { id: 'tax', w: 12, sym: '🦹', title: 'Comisión de la Banca', text: (d) => `${name(d.winner)} paga ${tax(d)} fichas de comisión` },
    { id: 'jackpot', w: 6, sym: '7️⃣', title: '¡¡JACKPOT!!', text: (d) => `${name(d.winner)} cobra el TRIPLE: +${d.amount * 2} extra` },
  ];
  const name = (id) => `${MN.player(id).emoji} ${MN.player(id).name}`;
  const tax = (d) => Math.max(1, Math.floor(d.amount * 0.25));

  function outcomeOf(duel) {
    let r = Math.abs(MN.hash('slot' + duel.id)) % 100;
    for (const o of OUTCOMES) { if (r < o.w) return o; r -= o.w; }
    return OUTCOMES[0];
  }
  const eligible = (t) => t.type === 'duel' && t.ts >= SLOTS_SINCE && MN.S.settings.slotsEnabled !== false;
  const isTable = (t) => t.type === 'payout' && t.kind === 'table';
  const eligibleTable = (t) => isTable(t) && t.ts >= TABLE_SLOTS_SINCE && MN.S.settings.slotsEnabled !== false;
  const eligibleAny = (t) => eligible(t) || eligibleTable(t);
  const involved = (t, pid) => (isTable(t) ? pid in (t.payouts || {}) : t.winner === pid || t.loser === pid);

  // En una mesa los modificadores se aplican a cada uno: ganancias de los ganadores, pérdidas de los demás
  function tablePayouts(t, o) {
    const ent = Object.entries(t.payouts || {});
    const gain = ent.filter(([, v]) => v > 0); const lost = ent.filter(([, v]) => v < 0);
    const out = {};
    if (o.id === 'double') gain.forEach(([id, v]) => { out[id] = v; });
    if (o.id === 'jackpot') gain.forEach(([id, v]) => { out[id] = v * 2; });
    if (o.id === 'consolation') lost.forEach(([id, v]) => { const h = Math.floor(-v / 2); if (h) out[id] = h; });
    if (o.id === 'tax') gain.forEach(([id, v]) => { out[id] = -Math.min(Math.max(1, Math.floor(v * 0.25)), v); });
    if (o.id === 'spectators') MN.S.players.filter((p) => !(p.id in t.payouts) && p.createdAt <= t.ts).forEach((p) => { out[p.id] = 1; });
    return Object.keys(out).length ? out : null;
  }
  const TABLE_TEXT = { double: 'La Banca dobla las ganancias', jackpot: 'La Banca triplica las ganancias', consolation: 'Los que perdieron recuperan la mitad', tax: 'Comisión de la Banca' };
  function textOf(o, d) {
    if (!isTable(d) || o.id === 'nothing') return o.text(d);
    if (o.id === 'spectators') return 'Todos los que no jugaban reciben +1 ficha';
    const p = payoutsFor(d, o);
    return p ? `${TABLE_TEXT[o.id]}: ${Object.entries(p).map(([id, v]) => `${name(id)} ${v > 0 ? '+' : ''}${v}`).join(' · ')}` : `${TABLE_TEXT[o.id]}… pero no había nada que tocar`;
  }

  function payoutsFor(duel, o) {
    if (isTable(duel)) return tablePayouts(duel, o);
    switch (o.id) {
      case 'double': return { [duel.winner]: duel.amount };
      case 'jackpot': return { [duel.winner]: duel.amount * 2 };
      case 'consolation': return Math.floor(duel.amount / 2) ? { [duel.loser]: Math.floor(duel.amount / 2) } : null;
      case 'tax': return { [duel.winner]: -Math.min(tax(duel), duel.amount) };
      case 'spectators': {
        const out = {};
        MN.S.players.filter((p) => p.id !== duel.winner && p.id !== duel.loser && p.createdAt <= duel.ts).forEach((p) => { out[p.id] = 1; });
        return Object.keys(out).length ? out : null;
      }
      default: return null;
    }
  }

  async function sweep() {
    const byId = {}; MN.S.txs.forEach((t) => { byId[t.id] = t; });
    const writes = [];
    MN.S.txs.filter(eligibleAny).forEach((d) => {
      const o = outcomeOf(d); const payouts = payoutsFor(d, o);
      const id = 'slot_' + d.id; const cur = byId[id];
      if (!payouts) return;
      if (!cur && !d.voided) writes.push({ id, type: 'payout', kind: 'slot', ts: d.ts + 5, srcId: d.id, outcome: o.id, payouts });
      else if (cur && !!cur.voided !== !!d.voided) writes.push(Object.assign({}, cur, { voided: !!d.voided }));
    });
    if (writes.length) await Store.putMany({ txs: writes });
  }

  // ---------------------------------------------------------- escenario (cola de animaciones)
  const queue = []; let playing = false;
  function enqueue(fn) { queue.push(fn); if (!playing) next(); }
  // Mientras alguien está jugando (cronómetro o juego de la app), las animaciones esperan
  const gameOpen = () => ['#app-game', '#sw-game'].some((s) => { const el = MN.$(s); return el && !el.hidden; });
  async function next() {
    if (!queue.length) { playing = false; return; }
    playing = true;
    while (gameOpen()) await sleep(600);
    const fn = queue.shift();
    const box = MN.$('#show');
    box.hidden = false; document.body.classList.add('no-scroll');
    try { await fn(box); } catch (e) { console.error(e); }
    await waitClose(box);
    box.hidden = true; box.innerHTML = ''; document.body.classList.remove('no-scroll');
    next();
  }
  function waitClose(box) {
    return new Promise((resolve) => {
      const btn = box.querySelector('[data-show-close]');
      if (!btn) return resolve();
      btn.hidden = false;
      const done = () => { clearTimeout(t); resolve(); };
      btn.onclick = done;
      const t = setTimeout(done, 12000); // se cierra sola
    });
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const sfx = (k) => MN.fx && MN.fx.play(k);
  const boom = (opts) => MN.fx && MN.fx.confetti(opts);
  const closeBtn = '<button type="button" class="btn primary show-close" data-show-close hidden>¡Vamos!</button>';

  // ---------------------------------------------------------- ⏱️ resultado del duelo de cronómetro
  async function swDuelStage(box, duel, withSlot) {
    const fmt = (ms) => (ms / 1000).toFixed(2).replace('.', ',');
    const target = (Number(MN.S.settings.stopwatchTarget) || 10) * 1000;
    const mine = MN.me(); const iWon = mine && duel.winner === mine.id; const iLost = mine && duel.loser === mine.id;
    box.innerHTML = `<div class="show-inner stopwatch-show">
      <div class="show-title">⏱️ DUELO DE CRONÓMETRO</div>
      <div class="show-kicker">Cuenta atrás desde ${fmt(target)}: gana quien pare más cerca de 0,00 · ${duel.amount} fichas</div>
      <ol class="sw-reveal" id="sw-reveal"></ol>
      <div class="show-big" id="sw-duel-out"></div>
      ${withSlot ? '<button type="button" class="btn primary show-close" id="sw-duel-next" hidden>🎰 Seguir</button>' : closeBtn}</div>`;
    sfx('drum'); await sleep(700);
    [duel.loser, duel.winner].forEach((id, k) => setTimeout(() => {
      const won = id === duel.winner; const ms = duel.sw[id];
      MN.$('#sw-reveal').insertAdjacentHTML('afterbegin', `<li class="${won ? 'winner' : ''}"><span>${won ? '🏆' : '😵'}</span>
        <span>${MN.esc(name(id))}</span><b>${MN.swSecs(ms)} s</b><span class="muted small">±${fmt(Math.abs(ms - target))}</span></li>`);
      sfx(won ? 'win' : 'tick');
    }, k * 1100));
    await sleep(1500);
    const out = MN.$('#sw-duel-out');
    out.textContent = iWon ? '¡HAS GANADO!' : iLost ? 'HAS PERDIDO' : `GANA ${name(duel.winner)}`;
    if (iWon || iLost) out.classList.add(iWon ? 'win' : 'lose');
    if (iLost) sfx('lose'); else boom({ count: 160 });
    if (!withSlot) return;
    const next = MN.$('#sw-duel-next'); next.hidden = false;
    await new Promise((resolve) => { const t = setTimeout(resolve, 12000); next.onclick = () => { clearTimeout(t); resolve(); }; });
  }

  // ---------------------------------------------------------- 🃏 resultado de una mesa o sala
  async function tableStage(box, t, withSlot) {
    const mine = MN.me(); const mineIn = mine && involved(t, mine.id);
    const iWon = mineIn && t.winners.includes(mine.id); const tie = t.mode !== 'teams' && t.winners.length > 1;
    const list = MN.tableRanking ? MN.tableRanking(t) : [];
    box.innerHTML = `<div class="show-inner table-show">
      <div class="show-title">🃏 ${MN.esc(t.game)}</div>
      <div class="show-kicker">Bote: ${t.pot} fichas · ${list.length} jugadores</div>
      <ol class="fr-rank" id="tb-rank"></ol>
      <div class="show-big" id="tb-out"></div>
      ${withSlot ? '<button type="button" class="btn primary show-close" id="tb-next" hidden>🎰 Seguir</button>' : closeBtn}</div>`;
    sfx('drum'); await sleep(700);
    // De último a primero, como en un podio
    for (let k = list.length - 1; k >= 0; k--) {
      const html = MN.tableRankingHtml(t, list).split('</li>')[k] + '</li>';
      MN.$('#tb-rank').insertAdjacentHTML('afterbegin', html);
      sfx(list[k].win ? 'win' : 'tick'); await sleep(list[k].win ? 700 : 380);
    }
    const out = MN.$('#tb-out');
    const winners = t.mode === 'teams' ? `EL EQUIPO ${t.pick}` : t.winners.map((id) => MN.player(id).name).join(' Y ');
    out.textContent = !mineIn ? `GANA ${winners}` : iWon ? (tie ? '¡EMPATE! OS REPARTÍS EL BOTE' : '¡HAS GANADO!') : 'HAS PERDIDO';
    if (mineIn) out.classList.add(iWon ? 'win' : 'lose');
    if (mineIn && !iWon) sfx('lose'); else boom({ count: 180 });
    if (!withSlot) return;
    const next = MN.$('#tb-next'); next.hidden = false;
    await new Promise((resolve) => { const tm = setTimeout(resolve, 12000); next.onclick = () => { clearTimeout(tm); resolve(); }; });
  }

  // ---------------------------------------------------------- 🏆 golpe de efecto antes de la tragaperras (duelos míos)
  async function duelStinger(box, d) {
    // Redoble, sale tu marca, luego la suya… y al final victoria o derrota
    const mine = MN.me(); const won = d.winner === mine.id; const rival = won ? d.loser : d.winner;
    const side = (id, me) => `<div class="st-side" id="st-${me ? 'me' : 'rv'}"><span class="st-face">${MN.face(MN.player(id))}</span>
      <b class="st-name">${me ? 'Tú' : MN.esc(MN.player(id).name)}</b>${d.ag ? '<div class="st-mark">· · ·</div>' : ''}</div>`;
    box.innerHTML = `<div class="show-inner stinger">
      <div class="show-kicker">${MN.esc(d.game)} · ${d.amount} fichas en juego</div>
      <div class="st-duel">${side(mine.id, true)}<span class="st-vs">VS</span>${side(rival, false)}</div>
      <div class="st-title" id="st-title"></div><div class="st-amount" id="st-amount"></div></div>`;
    const reveal = (which, id) => { const m = MN.$(`#st-${which} .st-mark`); if (m) { m.textContent = (d.ag && d.ag[id]) || '—'; m.classList.add('shown'); } sfx('stop'); };
    sfx('drum');
    if (d.ag) { await sleep(900); reveal('me', mine.id); await sleep(1000); reveal('rv', rival); await sleep(800); } else await sleep(1000);
    box.querySelector('.stinger').classList.add(won ? 'win' : 'lose');
    MN.$(won ? '#st-me' : '#st-rv').classList.add('top'); MN.$(won ? '#st-rv' : '#st-me').classList.add('down');
    MN.$('#st-title').textContent = won ? '🏆 ¡VICTORIA!' : '😵 DERROTA';
    MN.$('#st-amount').innerHTML = `${won ? '+' : '−'}${d.amount} <span>fichas</span>`;
    if (won) { sfx('win'); boom({ count: 140 }); } else sfx('lose');
    await sleep(won ? 2400 : 2200);
  }

  // ---------------------------------------------------------- 📺 en la TV: quién ha ganado el duelo, en grande
  async function tvDuelStage(box, d) {
    const a = d.challenger && (d.challenger === d.winner || d.challenger === d.loser) ? d.challenger : d.winner;
    const b = a === d.winner ? d.loser : d.winner;
    const side = (id, k) => `<div class="tvf-side" id="tvf-${k}"><div class="tvf-face">${MN.face(MN.player(id))}</div>
      <div class="tvf-name">${MN.esc(MN.player(id).name)}</div><div class="tvf-tag"></div></div>`;
    box.innerHTML = `<div class="show-inner tvf-box">
      <div class="tvf-kicker">⚔️ Duelo terminado${d.game ? ` · ${MN.esc(d.game)}` : ''}</div>
      <div class="tvf-duel">${side(a, 'a')}<div class="tvf-vs">VS</div>${side(b, 'b')}</div>
      <div class="tvf-amount" id="tvf-amt">${d.amount} fichas en juego</div></div>`;
    sfx('drum'); await sleep(1400);
    [['a', a], ['b', b]].forEach(([k, id]) => {
      const el = MN.$('#tvf-' + k); const won = id === d.winner;
      el.classList.add(won ? 'win' : 'lose'); el.querySelector('.tvf-tag').textContent = won ? '🏆 GANA' : 'PIERDE';
    });
    MN.$('#tvf-amt').textContent = `+${d.amount} fichas`;
    sfx('win'); boom({ count: 200 });
    await sleep(3800);
  }

  // ---------------------------------------------------------- 🎰 tragaperras
  // Tiras tú de la palanca (en la TV y para los que apostaron, gira sola). Tocar la máquina mientras
  // gira para el siguiente rodillo. Si los dos primeros coinciden, el tercero tarda más (suspense), y
  // cuando no toca nada a veces se queda a un símbolo del premio.
  const PRIZE_SYMS = OUTCOMES.filter((o) => o.sym).map((o) => o.sym);
  async function slotShow(box, duel) {
    if (duel.sw) await swDuelStage(box, duel, true);
    if (isTable(duel)) await tableStage(box, duel, true);
    const mine = MN.me(); const mineIn = !isTV() && mine && involved(duel, mine.id);
    if (mineIn && !duel.sw && !isTable(duel) && duel.type === 'duel') await duelStinger(box, duel);
    if (isTV() && !duel.sw && !isTable(duel) && duel.type === 'duel') await tvDuelStage(box, duel);
    const o = outcomeOf(duel);
    const h = Math.abs(MN.hash('near' + duel.id));
    const near = o.id === 'nothing' && h % 100 < 65;
    const tease = PRIZE_SYMS[h % PRIZE_SYMS.length];
    const fill = MN.shuffle(FILLER.slice());
    const syms = o.sym ? [o.sym, o.sym, o.sym] : near ? [tease, tease, fill[0]] : [fill[0], fill[1], fill[2]];
    const anticipate = syms[0] === syms[1];
    const N = 24;
    const strip = (target, i) => {
      const s = Array.from({ length: N }, () => FILLER[Math.floor(Math.random() * FILLER.length)]).concat([target]);
      if (near && i === 2) s[N - 1] = tease; // el premio pasa justo antes de pararse
      return s;
    };
    const manual = mineIn;
    box.innerHTML = `<div class="show-inner slot-show">
      <div class="show-kicker">${isTable(duel) ? `Mesa de ${MN.esc(duel.game)} · bote ${duel.pot}` : `${MN.esc(duel.game)} · ${MN.esc(name(duel.winner))} gana ${duel.amount}`}</div>
      <div class="slot-title">🎰 ¿Modificador?</div>
      <div class="slot-row"><div class="slot-machine" id="slot-machine"><div class="slot-lights"></div>
        ${syms.map((s, i) => `<div class="reel" id="reelw${i}"><div class="reel-strip" id="reel${i}">${strip(s, i).map((x) => `<div class="sym">${x}</div>`).join('')}</div></div>`).join('')}
      </div><button type="button" class="slot-lever" id="slot-lever" aria-label="Tirar de la palanca"><i></i></button></div>
      <div class="slot-hint" id="slot-hint">${manual ? '👆 ¡Tira de la palanca!' : ''}</div>
      <div class="slot-result" id="slot-result"></div>
      ${closeBtn}</div>`;
    const lever = MN.$('#slot-lever'); const machine = MN.$('#slot-machine'); const hint = MN.$('#slot-hint');
    // Esperar a que tire (o que gire sola a los 10 s, para no atascar la cola de animaciones)
    await new Promise((resolve) => {
      if (!manual) return setTimeout(resolve, 500);
      const t = setTimeout(resolve, 10000);
      const go = () => { clearTimeout(t); resolve(); };
      lever.onclick = go; machine.onclick = go;
    });
    lever.onclick = null; machine.onclick = null;
    lever.classList.add('pulled'); sfx('lever');
    hint.textContent = manual ? '👆 Toca la máquina para parar' : '';
    const final = `translateY(calc(-${N} * var(--sym-h)))`;
    const dur = [1.5, 2.2, anticipate ? 4.2 : 2.9];
    const stopped = [false, false, false];
    const timers = [];
    const tickTimer = setInterval(() => sfx('tick'), 90);
    let done;
    const allDone = new Promise((r) => { done = r; });
    const stopReel = (i) => {
      if (stopped[i]) return;
      stopped[i] = true; clearTimeout(timers[i]);
      sfx('stop');
      MN.$('#reelw' + i).classList.add('stopped');
      if (i === 1 && anticipate) { MN.$('#reelw2').classList.add('anticipation'); machine.classList.add('anticipation'); sfx('swell'); }
      if (stopped.every(Boolean)) done();
    };
    syms.forEach((_, i) => {
      const el = MN.$('#reel' + i);
      el.style.transition = `transform ${dur[i]}s cubic-bezier(.15,.85,.25,1)`;
      el.style.transform = final;
      timers[i] = setTimeout(() => stopReel(i), dur[i] * 1000);
    });
    // Parar antes de tiempo: el siguiente rodillo que aún gira frena en seco
    if (manual) machine.onclick = () => {
      const i = stopped.indexOf(false); if (i < 0) return;
      const el = MN.$('#reel' + i);
      const y = new DOMMatrix(getComputedStyle(el).transform).m42;
      el.style.transition = 'none'; el.style.transform = `translateY(${y}px)`;
      void el.offsetHeight; // fija la posición actual antes de la frenada
      el.style.transition = 'transform .45s cubic-bezier(.2,.9,.3,1)'; el.style.transform = final;
      clearTimeout(timers[i]); timers[i] = setTimeout(() => stopReel(i), 450);
    };
    await allDone;
    machine.onclick = null; clearInterval(tickTimer); hint.textContent = '';
    await sleep(120);
    machine.classList.remove('anticipation');
    // Por si la animación va con retraso (móvil lento), los rodillos quedan siempre en su símbolo final
    syms.forEach((_, i) => { const el = MN.$('#reel' + i); el.style.transition = 'none'; el.style.transform = final; });
    if (o.sym) machine.classList.add('win-' + o.id);
    const res = MN.$('#slot-result');
    res.innerHTML = `<div class="slot-out ${o.id}">${near ? '¡Por un pelo! 😱' : o.title}</div><div class="slot-text">${MN.esc(textOf(o, duel))}</div>`;
    res.classList.add('shown');
    if (o.id === 'jackpot') { boom({ count: 320 }); sfx('jackpot'); }
    else if (o.id === 'double') { boom({ count: 160 }); sfx('win'); }
    else if (o.id === 'tax') sfx('lose');
    else if (near) sfx('trombone');
    else if (o.id !== 'nothing') sfx('event');
  }

  // ---------------------------------------------------------- 🎟️ lotería
  async function lotteryShow(box, ev) {
    const r = ev.result || {};
    const tickets = (MN.S.entries || []).filter((x) => x.eventId === ev.id && x.kind === 'ticket').map((x) => x.player);
    if (!r.winner || !tickets.length) return;
    box.innerHTML = `<div class="show-inner lottery-show">
      <div class="show-kicker">🎟️ Sorteo de la lotería</div>
      <div class="lot-pot">Bote: <b>${r.pot}</b> fichas · ${r.tickets} boletos</div>
      <div class="lot-drum"><div class="lot-balls">${Array.from({ length: 10 }, (_, i) => `<span style="--i:${i}"></span>`).join('')}</div>
        <div class="lot-name" id="lot-name">…</div></div>
      <div class="show-result" id="lot-result"></div>${closeBtn}</div>`;
    sfx('drum');
    // Va pasando nombres (según los boletos de cada uno), cada vez más despacio
    let delay = 60; let i = 0;
    while (delay < 520) {
      const id = tickets[i++ % tickets.length];
      MN.$('#lot-name').textContent = name(id);
      sfx('tick');
      await sleep(delay);
      delay *= 1.12;
    }
    MN.$('#lot-name').textContent = name(r.winner);
    MN.$('#lot-name').classList.add('winner');
    MN.$('.lot-drum').classList.add('stopped');
    MN.$('#lot-result').innerHTML = `<div class="show-big">🎉 ¡${MN.esc(MN.player(r.winner).name)} se lleva ${r.pot} fichas!</div>`;
    MN.$('#lot-result').classList.add('shown');
    boom({ count: 240 }); sfx('win');
  }

  // ---------------------------------------------------------- ☭ comunista
  async function communistShow(box, ev) {
    const r = ev.result || {};
    if (!r.from) return;
    const bal = MN.balancesAt(ev.at);
    const top = MN.sortedPlayers(bal).slice(0, 3).map((p) => p.id);
    box.innerHTML = `<div class="show-inner communist-show">
      <div class="com-star">★</div>
      <div class="show-title">☭ EVENTO COMUNISTA</div>
      <div class="show-kicker">La Banca va a expropiar al más rico…</div>
      <div class="com-spot" id="com-spot">?</div>
      <div class="com-take" id="com-take"></div>
      <div class="com-to" id="com-to"></div>${closeBtn}</div>`;
    sfx('drum');
    await sleep(1200);
    // El foco duda entre los de arriba antes de señalar
    for (let k = 0; k < 9; k++) { MN.$('#com-spot').textContent = name(top[k % top.length]); sfx('tick'); await sleep(140 + k * 40); }
    MN.$('#com-spot').textContent = name(r.from); MN.$('#com-spot').classList.add('hit'); sfx('stop');
    await sleep(700);
    MN.$('#com-take').innerHTML = `−${r.amount} fichas`; MN.$('#com-take').classList.add('shown');
    await sleep(900);
    for (const id of r.to) {
      MN.$('#com-to').insertAdjacentHTML('beforeend', `<div class="com-get"><span class="coin">🪙</span> ${MN.esc(name(id))} <b>+${r.share}</b></div>`);
      sfx('event'); await sleep(600);
    }
    boom({ colors: ['#ff4d4d', '#ffd400', '#ffffff'], count: 150 });
  }

  // ---------------------------------------------------------- 🦅 evento fascista (plebiscito)
  async function plebisciteShow(box, ev) {
    const r = ev.result || {};
    if (!r.winner) return;
    const rows = Object.entries(r.votes || {}).sort((a, b) => a[1] - b[1]); // de menos a más votos
    const max = Math.max(...rows.map(([, n]) => n));
    box.innerHTML = `<div class="show-inner plebiscite-show">
      <div class="show-title">🦅 EVENTO FASCISTA</div>
      <div class="show-kicker">Plebiscito amañado · escrutinio oficial (100% limpio, palabra de la Banca)…</div>
      <ul class="pv-bars" id="pv-bars">${rows.map(([id]) => `<li data-id="${MN.esc(id)}"><span class="pv-name">${MN.esc(name(id))}</span><span class="pv-bar"><i style="width:0"></i></span><b>0</b></li>`).join('')}</ul>
      <div class="pv-winner" id="pv-winner"></div>${closeBtn}</div>`;
    sfx('drum'); await sleep(1000);
    // Las barras suben voto a voto
    for (let v = 1; v <= max; v++) {
      rows.forEach(([id, n]) => {
        if (n < v) return;
        const li = box.querySelector(`li[data-id="${CSS.escape(id)}"]`);
        li.querySelector('i').style.width = `${(v / max) * 100}%`; li.querySelector('b').textContent = v;
      });
      sfx('tick'); await sleep(Math.max(120, 600 - v * 40));
    }
    await sleep(600); sfx('drum'); await sleep(900);
    box.querySelector(`li[data-id="${CSS.escape(r.winner)}"]`).classList.add('win');
    MN.$('#pv-winner').innerHTML = `<div class="pv-medal">🎖️</div><div class="pv-who">${MN.esc(name(r.winner))}</div>
      <div>es el nuevo <b>Dictador</b>${r.pot ? ` y cobra <b>${r.pot}</b> fichas de tributo` : ''}</div>`;
    MN.$('#pv-winner').classList.add('shown');
    sfx('win'); boom({ colors: ['#c9a227', '#ffffff', '#4a4f5c'], count: 160 });

    // Segunda parte, distinta para cada uno: cobrar el tributo o que te lo requisen
    const tx = MN.S.txs.find((t) => t.id === 'ev_' + ev.id && !t.voided);
    const mine = MN.me(); if (!tx || !mine) return;
    await sleep(1800);
    if (mine.id === r.winner) await tributeIn(box, tx);
    else if ((tx.payouts[mine.id] || 0) < 0) await tributeOut(box, r.winner, -tx.payouts[mine.id]);
  }

  // 🎖️ Eres el Dictador: cada súbdito te lanza sus monedas
  async function tributeIn(box, tx) {
    const payers = Object.entries(tx.payouts).filter(([, v]) => v < 0);
    const scene = document.createElement('div'); scene.className = 'trib trib-in';
    scene.innerHTML = `<div class="trib-title">💰 Tus súbditos pagan el tributo</div>
      <div class="trib-lane" id="trib-lane"></div>
      <div class="trib-throne"><span class="trib-crown">🎖️</span><span>Tu tesoro</span><b id="trib-total">0</b></div>`;
    { const inner = box.querySelector('.show-inner'); inner.insertBefore(scene, inner.querySelector('[data-show-close]')); }
    scene.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const lane = scene.querySelector('#trib-lane'); let total = 0;
    const lines = ['con lágrimas', 'a regañadientes', 'sonriendo por miedo', 'jurando venganza', 'con el carnet del partido', 'de mala gana', 'haciendo la reverencia'];
    for (const [id, v] of payers) {
      const row = document.createElement('div'); row.className = 'trib-row';
      row.innerHTML = `<span class="trib-payer">${MN.esc(name(id))}</span><span class="muted small">paga ${lines[Math.abs(MN.hash(id + tx.id)) % lines.length]}</span>`;
      lane.appendChild(row);
      for (let k = 0; k < -v; k++) {
        const coin = document.createElement('span'); coin.className = 'trib-coin'; coin.textContent = '🪙';
        coin.style.animationDelay = `${k * 0.12}s`; row.appendChild(coin);
      }
      await sleep(450);
      total += -v; sfx('coin');
      const t = scene.querySelector('#trib-total'); t.textContent = total; t.classList.remove('bump'); void t.offsetWidth; t.classList.add('bump');
      await sleep(250);
    }
    await sleep(300);
    scene.querySelector('.trib-throne').classList.add('rich');
    sfx('win'); boom({ colors: ['#f5c542', '#ffe08a', '#c9a227'], count: 200 });
  }

  // 🥾 Te toca pagar: la Guardia del Dictador te requisa las fichas
  async function tributeOut(box, winner, amount) {
    const jokes = [
      'Donación voluntaria obligatoria',
      'Impuesto revolucionario… pero al revés',
      'Gracias por tu contribución a la Patria (del Dictador)',
      'Tu cartera ha sido nacionalizada',
      'Por el bien común (el suyo)',
      'Quejas, al buzón de sugerencias 🗑️',
    ];
    const scene = document.createElement('div'); scene.className = 'trib trib-out';
    scene.innerHTML = `<div class="trib-title">🪖 Llega la Guardia del Dictador…</div>
      <div class="trib-stage"><span class="trib-boot">🥾</span><span class="trib-wallet">👛</span><span class="trib-loot" id="trib-loot"></span></div>
      <div class="trib-fine" id="trib-fine"></div>`;
    { const inner = box.querySelector('.show-inner'); inner.insertBefore(scene, inner.querySelector('[data-show-close]')); }
    scene.scrollIntoView({ behavior: 'smooth', block: 'center' });
    await sleep(700);
    scene.querySelector('.trib-boot').classList.add('stomp'); await sleep(380); sfx('stomp');
    scene.querySelector('.trib-wallet').classList.add('squash');
    if (navigator.vibrate) try { navigator.vibrate([60, 40, 120]); } catch (e) { /* nada */ }
    await sleep(500);
    const loot = scene.querySelector('#trib-loot');
    for (let k = 0; k < amount; k++) { loot.insertAdjacentHTML('beforeend', `<span class="trib-fly" style="animation-delay:${k * 0.18}s">🪙</span>`); }
    await sleep(900 + amount * 180);
    scene.querySelector('.trib-wallet').textContent = '🦋';
    scene.querySelector('#trib-fine').innerHTML = `<div class="trib-minus">−${amount} fichas</div>
      <div>para ${MN.esc(name(winner))}</div><div class="muted small">${jokes[Math.floor(Math.random() * jokes.length)]}</div>`;
    scene.querySelector('#trib-fine').classList.add('shown');
    sfx('trombone');
  }

  // ---------------------------------------------------------- 👑 rey de la colina
  async function kingShow(box, ev) {
    const r = ev.result || {};
    if (!r.top) return;
    const mine = MN.me();
    const rows = Object.entries(r.reigns).sort((a, b) => b[1] - a[1]);
    const paid = mine ? MN.S.txs.filter((t) => t.kind === 'king' && t.eventId === ev.id && !t.voided).reduce((a, t) => a + Math.min(0, t.payouts[mine.id] || 0), 0) : 0;
    box.innerHTML = `<div class="show-inner king-show">
      <div class="show-title">👑 REY DE LA COLINA</div>
      <div class="show-kicker">¿Quién aguantó más tiempo en la cima?</div>
      <ul class="pv-bars" id="kg-bars">${rows.map(([id]) => `<li data-id="${MN.esc(id)}"><span class="pv-name">${MN.esc(name(id))}</span><span class="kg-crowns"></span><b>0</b></li>`).join('')}</ul>
      <div class="pv-winner" id="kg-win"></div>${closeBtn}</div>`;
    sfx('drum'); await sleep(900);
    const max = rows[0][1];
    for (let v = 1; v <= max; v++) {
      rows.forEach(([id, n]) => {
        if (n < v) return;
        const li = box.querySelector(`li[data-id="${CSS.escape(id)}"]`);
        li.querySelector('.kg-crowns').insertAdjacentHTML('beforeend', '<i>👑</i>'); li.querySelector('b').textContent = v;
      });
      sfx('tick'); await sleep(Math.max(150, 520 - v * 30));
    }
    await sleep(500);
    box.querySelector(`li[data-id="${CSS.escape(r.top)}"]`).classList.add('win');
    MN.$('#kg-win').innerHTML = `<div class="pv-medal">👑</div><div class="pv-who">${MN.esc(name(r.top))}</div>
      <div>reinó <b>${r.reigns[r.top]}</b> ${r.reigns[r.top] === 1 ? 'ronda' : 'rondas'} y cobró <b>${r.earned[r.top]}</b> fichas</div>
      ${mine && r.earned[mine.id] ? `<div class="kg-me up">Tú cobraste <b>+${r.earned[mine.id]}</b>${paid ? ` y pagaste ${-paid}` : ''}</div>` : mine && paid ? `<div class="kg-me down">Tú pagaste <b>${-paid}</b> fichas de tributo 🫠</div>` : ''}`;
    MN.$('#kg-win').classList.add('shown');
    sfx('win'); boom({ colors: ['#f5c542', '#5cc8ff', '#ffffff'], count: 160 });
  }

  // ---------------------------------------------------------- 🤝 dilema del prisionero
  async function dilemmaShow(box, ev) {
    const r = ev.result || {};
    if (!r.pairs || !r.pairs.length) return;
    const mine = MN.me(); const BANK = '__banca';
    const nm = (id) => (id === BANK ? '🎩 La Banca' : name(id));
    // Mi pareja, la última (la más emocionante)
    const pairs = r.pairs.slice().sort((a, b) => (mine && (a.a.id === mine.id || a.b.id === mine.id) ? 1 : 0) - (mine && (b.a.id === mine.id || b.b.id === mine.id) ? 1 : 0));
    box.innerHTML = `<div class="show-inner dilemma-show">
      <div class="show-title">🤝 DILEMA DEL PRISIONERO</div>
      <div class="show-kicker">¿Quién cooperó y quién traicionó?</div>
      <div class="dl-list" id="dl-list"></div>${closeBtn}</div>`;
    sfx('drum'); await sleep(900);
    const icon = (c) => (c === 'coop' ? '🤝' : '🔪');
    const verdict = (p) => (p.a.c === 'coop' && p.b.c === 'coop' ? '💚 ¡Confianza ciega! Ganan los dos'
      : p.a.c === 'betray' && p.b.c === 'betray' ? '💀 Traición mutua: pierden los dos'
        : `🗡️ ¡Puñalada de ${MN.esc(nm(p.a.c === 'betray' ? p.a.id : p.b.id))}!`);
    for (const p of pairs) {
      const isMe = mine && (p.a.id === mine.id || p.b.id === mine.id);
      const el = document.createElement('div'); el.className = `dl-pair ${isMe ? 'me' : ''}`;
      const side = (x) => `<div class="dl-side"><div class="dl-name">${MN.esc(nm(x.id))}</div><div class="dl-card"><span class="dl-back">❓</span><span class="dl-front ${x.c}">${icon(x.c)}</span></div><b class="${x.g >= 0 ? 'up' : 'down'}">${x.id === BANK ? '' : `${x.g > 0 ? '+' : ''}${x.g}`}</b></div>`;
      el.innerHTML = `${isMe ? '<div class="dl-tag">TU PAREJA</div>' : ''}<div class="dl-row">${side(p.a)}<span class="dl-vs">VS</span>${side(p.b)}</div><div class="dl-verdict"></div>`;
      MN.$('#dl-list').appendChild(el); el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      await sleep(isMe ? 1400 : 700);
      if (isMe) { sfx('drum'); await sleep(900); }
      el.querySelectorAll('.dl-card').forEach((c) => c.classList.add('flip'));
      await sleep(450);
      el.querySelector('.dl-verdict').innerHTML = verdict(p);
      el.classList.add('done', p.a.c === 'coop' && p.b.c === 'coop' ? 'good' : p.a.c === 'betray' && p.b.c === 'betray' ? 'bad' : 'mixed');
      sfx(p.a.c === 'coop' && p.b.c === 'coop' ? 'event' : 'stop');
      await sleep(isMe ? 1200 : 700);
    }
    boom({ colors: ['#39ff88', '#ff4d6d', '#ffffff'], count: 120 });
  }

  // ---------------------------------------------------------- 🎱 bingo (resumen para quien no lo vio en directo)
  async function bingoShow(box, ev) {
    const r = ev.result || {};
    const line = r.line || []; if (!r.bingo && !line.length) return;
    const mine = MN.me(); const names = (l) => l.map((id) => MN.esc(name(id))).join(', ');
    box.innerHTML = `<div class="show-inner"><div class="show-title">🎱 BINGO</div>
      <div class="bg-call" id="bs-line" style="opacity:0">${line.length ? `📣 LÍNEA en la bola ${r.lineBall}: ${names(line)} <b>+${Math.floor(r.linePrize / line.length)}</b>` : '📣 Nadie cantó línea'}</div>
      <div class="bg-call big" id="bs-bingo" style="opacity:0">${r.bingo ? `🎉 ¡BINGO! en la bola ${r.bingoBall}: ${names(r.bingo)} <b>+${Math.floor(r.bingoPrize / r.bingo.length)}</b>` : '😶 Nadie cantó bingo: se lo queda la Banca'}</div>
      ${mine && (line.includes(mine.id) || (r.bingo || []).includes(mine.id)) ? '<div class="pv-who">🏆 ¡Has cantado!</div>' : ''}${closeBtn}</div>`;
    sfx('drum'); await sleep(1000); MN.$('#bs-line').style.opacity = 1; sfx('event'); await sleep(1500);
    sfx('drum'); await sleep(900); MN.$('#bs-bingo').style.opacity = 1; if (!r.bingo) return sfx('trombone'); sfx('win'); boom({ count: 200 });
  }

  // ---------------------------------------------------------- ⏱️ cronómetro
  async function stopwatchShow(box, ev) {
    const r = ev.result || {};
    if (!r.ranking || !r.ranking.length) return;
    const list = r.ranking.slice().reverse(); // del peor al mejor
    box.innerHTML = `<div class="show-inner stopwatch-show">
      <div class="show-title">⏱️ CRONÓMETRO GLOBAL</div>
      <div class="show-kicker">Cuenta atrás desde ${MN.S.settings.stopwatchTarget},00: gana quien pare más cerca de 0,00 · bote ${r.pot} fichas</div>
      <ol class="sw-reveal" id="sw-reveal"></ol>${closeBtn}</div>`;
    sfx('drum'); await sleep(900);
    for (let k = 0; k < list.length; k++) {
      const x = list[k]; const last = k === list.length - 1;
      if (last) { await sleep(900); sfx('drum'); await sleep(900); }
      MN.$('#sw-reveal').insertAdjacentHTML('afterbegin', `<li class="${last ? 'winner' : ''}"><span>${last ? '🏆' : list.length - k}</span>
        <span>${MN.esc(name(x.player))}</span><b>${MN.swSecs(x.ms)} s</b><span class="muted small">±${(x.diff / 1000).toFixed(2).replace('.', ',')}</span></li>`);
      sfx(last ? 'win' : 'tick'); await sleep(650);
    }
    boom({ count: 220 });
  }

  // ---------------------------------------------------------- 🎰 resultado de mi apuesta
  async function betShow(box, pay, bet) {
    const c = MN.S.challenges.find((x) => x.id === pay.challengeId);
    const extraT = MN.S.txs.find((t) => t.id === 'betbonus_' + pay.challengeId);
    const got = ((pay.payouts || {})[bet.player] || 0) + ((extraT && !extraT.voided && (extraT.payouts || {})[bet.player]) || 0);
    box.innerHTML = `<div class="show-inner bet-show">
      <div class="show-title">🎰 TU APUESTA</div>
      <div class="show-kicker">${c ? `${MN.esc(name(c.from))} vs ${MN.esc(name(c.to))} · ${MN.esc(c.game)}` : ''}</div>
      <div class="bet-ticket">Apostaste <b>${bet.amount}</b> fichas por<div class="bet-pick">${MN.esc(name(bet.on))}</div></div>
      <div class="com-spot" id="bet-spot">¿Quién ganó?</div>
      <div class="show-result" id="bet-result"></div>${closeBtn}</div>`;
    sfx('drum'); await sleep(1300);
    if (pay.refund) {
      MN.$('#bet-spot').textContent = 'Duelo anulado';
      MN.$('#bet-result').innerHTML = `<div class="show-big">↩️ Te devolvemos tus ${bet.amount} fichas</div>`;
      MN.$('#bet-result').classList.add('shown'); sfx('event'); return;
    }
    const winner = c && c.winner;
    for (let k = 0; k < 7 && c; k++) { MN.$('#bet-spot').textContent = name(k % 2 ? c.from : c.to); sfx('tick'); await sleep(150 + k * 45); }
    MN.$('#bet-spot').textContent = winner ? `🏆 ${name(winner)}` : '¿?';
    MN.$('#bet-spot').classList.add('hit'); sfx('stop');
    await sleep(600);
    const res = MN.$('#bet-result');
    if (got > bet.amount) {
      res.innerHTML = `<div class="show-big win">¡ACERTASTE! +${got - bet.amount} fichas</div><div class="muted">Cobras ${got} (tu apuesta + tu parte del bote${extraT && (extraT.payouts || {})[bet.player] ? ' + el extra de la Banca' : ''})</div>`;
      boom({ count: 200 }); sfx('win');
    } else if (got > 0) {
      res.innerHTML = `<div class="show-big win">¡Acertaste!</div><div class="muted">Pero nadie apostó en contra: recuperas tus ${got} fichas</div>`;
      sfx('event');
    } else {
      res.innerHTML = `<div class="show-big lose">Fallaste… −${bet.amount} fichas</div><div class="muted">Otra vez será</div>`;
      sfx('lose');
    }
    res.classList.add('shown');
  }

  const EVENT_SHOWS = { lottery: lotteryShow, communist: communistShow, stopwatch: stopwatchShow, plebiscite: plebisciteShow, king: kingShow, dilemma: dilemmaShow, bingo: bingoShow };

  // ---------------------------------------------------------- qué enseñar a quién
  // "Ya visto" se guarda por jugador (no por móvil): si en un mismo móvil se
  // juega con varios jugadores, cada uno tiene sus propias animaciones pendientes
  const seenKey = 'mn_shows_seen';
  const seenMap = () => { try { return JSON.parse(localStorage.getItem(seenKey) || '{}'); } catch (e) { return {}; } };
  const hasSeen = (k) => !!seenMap()[k];
  function markSeen(k) { try { const s = seenMap(); s[k] = 1; localStorage.setItem(seenKey, JSON.stringify(s)); } catch (e) { /* nada */ } }
  function seen(k) { if (hasSeen(k)) return true; markSeen(k); return false; }
  const isTV = () => location.hash === '#tv';
  const slotKey = (d, pid) => `slot:${d.id}:${pid}`;
  const slotSeen = (d, pid) => hasSeen(slotKey(d, pid)) || hasSeen('slot:' + d.id); // la clave antigua era por móvil

  // Duelos míos cuya tragaperras aún no he visto: quedan pendientes hasta que toque "Girar"
  function pendingSlots() {
    const mine = MN.me(); if (!mine || isTV()) return [];
    return MN.S.txs.filter((t) => eligibleAny(t) && !t.voided && involved(t, mine.id) && !slotSeen(t, mine.id)).reverse();
  }

  function pendingBets() {
    const mine = MN.me(); if (!mine || isTV()) return [];
    return MN.S.txs.filter((t) => t.kind === 'bets' && !t.voided).map((t) => {
      const bet = (MN.S.bets || []).find((b) => b.challengeId === t.challengeId && b.player === mine.id && !b.cancelled);
      return bet && !hasSeen(`bet:${t.id}:${mine.id}`) ? { pay: t, bet } : null;
    }).filter(Boolean).reverse();
  }
  function playBet(x) {
    const mine = MN.me();
    if (mine) markSeen(`bet:${x.pay.id}:${mine.id}`);
    enqueue((box) => betShow(box, x.pay, x.bet));
    MN.renderAll();
  }

  function playSlot(d) {
    const mine = MN.me();
    if (mine) markSeen(slotKey(d, mine.id));
    enqueue((box) => slotShow(box, d));
    MN.renderAll();
  }

  function renderPending() {
    const list = pendingSlots(); const betsList = pendingBets();
    const total = list.length + betsList.length;
    const wrap = MN.$('#slot-pending-wrap'); const el = MN.$('#slot-pending');
    if (wrap) {
      wrap.hidden = !total;
      const MAXV = 5; let shown = 0;
      el.innerHTML = betsList.filter(() => shown++ < MAXV).map((x) => {
        const c = MN.S.challenges.find((y) => y.id === x.pay.challengeId);
        return `<li class="challenge status-reported needs-me slot-pending">
          <div class="ch-head">🎰 Tu apuesta<span class="ch-amount">${x.bet.amount}</span></div>
          <div class="ch-sub">${c ? `${MN.esc(name(c.from))} vs ${MN.esc(name(c.to))} · ${MN.esc(c.game)}` : ''}</div>
          <div class="ch-status">Apostaste por ${MN.who(x.bet.on)}. ¿Acertaste?</div>
          <div class="ch-actions"><button type="button" class="btn primary" data-bet-play="${MN.esc(x.pay.id)}">🎰 Ver resultado</button></div></li>`;
      }).join('') + list.filter(() => shown++ < MAXV).map((d) => {
        const mine = MN.me();
        if (isTable(d)) {
          return `<li class="challenge status-reported needs-me slot-pending">
          <div class="ch-head">🃏 Mesa de ${MN.esc(d.game)}<span class="ch-amount">${d.pot}</span></div>
          <div class="ch-sub">${Object.keys(d.payouts).length} jugadores · ${MN.ago(d.ts)}</div>
          <div class="ch-status">${d.winners.includes(mine.id) ? '🏆 ¡Ganaste!' : '😵 Perdiste…'} Falta ver qué dice la tragaperras.</div>
          <div class="ch-actions"><button type="button" class="btn primary" data-slot-play="${MN.esc(d.id)}">🎰 Ver resultado</button></div></li>`;
        }
        const won = d.winner === mine.id;
        return `<li class="challenge status-reported needs-me slot-pending">
          <div class="ch-head">${MN.who(d.winner)}<span class="ch-vs">VS</span>${MN.who(d.loser)}<span class="ch-amount">${d.amount}</span></div>
          <div class="ch-sub">${MN.esc(d.game)} · ${MN.ago(d.ts)}</div>
          <div class="ch-status">${won ? '🏆 ¡Ganaste!' : '😵 Perdiste…'} ${d.sw ? `⏱️ Tú ${(d.sw[mine.id] / 1000).toFixed(2).replace('.', ',')} s, rival ${(d.sw[won ? d.loser : d.winner] / 1000).toFixed(2).replace('.', ',')} s. ` : ''}Falta ver qué dice la tragaperras.</div>
          <div class="ch-actions"><button type="button" class="btn primary" data-slot-play="${MN.esc(d.id)}">🎰 Girar</button></div></li>`;
      }).join('') + (total > 3 ? `<li class="pending-more">${total > MAXV ? `…y ${total - MAXV} más · ` : ''}<button type="button" class="link" data-seen-all>Marcar todas como vistas</button></li>` : '');
    }
    const banner = MN.$('#slot-pending-banner');
    if (banner) {
      banner.hidden = !total;
      const first = betsList[0] ? `data-bet-play="${MN.esc(betsList[0].pay.id)}"` : list[0] ? `data-slot-play="${MN.esc(list[0].id)}"` : '';
      banner.innerHTML = total ? `<button type="button" class="slot-banner" ${first}>🎰 Tienes ${total === 1 ? 'un resultado' : total + ' resultados'} por revelar · <b>Ver</b></button>` : '';
    }
  }

  let known = null;
  function onState() {
    const mine = MN.me(); const now = Date.now();
    const ids = new Set(MN.S.txs.map((t) => t.id));
    if (known) {
      // En directo: si estoy conectado cuando se resuelve mi duelo (o he apostado, o es la TV), sale sola
      MN.S.txs.filter((t) => eligibleAny(t) && !t.voided && !known.has(t.id) && now - t.ts < 5 * 60000).forEach((d) => {
        const bet = mine && !isTable(d) && (MN.S.bets || []).some((b) => b.challengeId === d.challengeId && b.player === mine.id);
        const mineDuel = mine && involved(d, mine.id);
        if (isTV()) { if (!seen('slot:' + d.id + ':tv')) enqueue((box) => slotShow(box, d)); }
        else if (mineDuel) { if (!slotSeen(d, mine.id)) playSlot(d); }
        else if (bet && !seen(slotKey(d, mine.id))) enqueue((box) => slotShow(box, d));
      });
      // Sin tragaperras, el resultado del cronómetro sale igual
      MN.S.txs.filter((t) => t.type === 'duel' && t.sw && !eligible(t) && !t.voided && !known.has(t.id) && now - t.ts < 5 * 60000 && mine && (t.winner === mine.id || t.loser === mine.id))
        .forEach((d) => enqueue((box) => swDuelStage(box, d, false)));
      // Mesas sin tragaperras (desactivada): la clasificación sale igual
      MN.S.txs.filter((t) => isTable(t) && !eligibleTable(t) && !t.voided && !known.has(t.id) && now - t.ts < 5 * 60000 && mine && involved(t, mine.id))
        .forEach((d) => enqueue((box) => tableStage(box, d, false)));
    }
    if (known) pendingBets().filter((x) => !known.has(x.pay.id)).forEach(playBet);
    known = ids;
    // Eventos resueltos: salen solos a todos (una vez por móvil y resultado; si
    // ensayas otra vez, el evento tiene un resultado nuevo y vuelve a salir).
    // Si no tenías la app abierta, sale al abrirla durante las 6 horas siguientes.
    queueEventShows();
  }

  // Con la app en segundo plano no se gasta la animación: espera a que entres
  function queueEventShows() {
    if (!MN.S || document.visibilityState !== 'visible') return;
    const now = Date.now();
    (MN.S.events || []).filter((e) => e.status === 'done' && EVENT_SHOWS[e.type] && e.result && now - (e.result.at || e.at) < 6 * 3600000).forEach((e) => {
      // La clave usa la hora del evento (fija). La hora del resultado puede cambiar si varios móviles
      // lo calculan a la vez, y eso hacía que la animación se repitiera. Se respeta la clave antigua.
      const k = `ev:${e.id}:${e.at}`;
      if (hasSeen(`ev:${e.id}:${e.result.at}`)) { markSeen(k); return; }
      if (!seen(k)) enqueue((box) => EVENT_SHOWS[e.type](box, e));
    });
  }

  return {
    init(api) {
      MN = api;
      document.addEventListener('visibilitychange', queueEventShows);
      MN.shows = {
        replay: (ev) => EVENT_SHOWS[ev.type] && enqueue((box) => EVENT_SHOWS[ev.type](box, ev)),
        // ¿Este resultado lo va a enseñar una animación en mi móvil? (entonces el confeti lo pone ella)
        presents: (t) => {
          const mine = MN.me();
          if (!mine || isTV() || t.voided || Date.now() - t.ts >= 5 * 60000 || !(t.type === 'duel' || isTable(t)) || !involved(t, mine.id)) return false;
          return eligibleAny(t) || (t.type === 'duel' && !!t.sw) || isTable(t);
        },
      };
      MN.registerTx('slot', {
        line: (t) => {
          const o = OUTCOMES.find((x) => x.id === t.outcome) || OUTCOMES[0];
          const who = Object.keys(t.payouts);
          return { icon: '🎰', text: `Tragaperras: <b>${o.title}</b> ${o.id === 'spectators' ? `(${who.length} jugadores +1)` : Object.entries(t.payouts).map(([id, v]) => `${MN.who(id)} ${v > 0 ? '+' : ''}${v}`).join(', ')}`, sub: 'Modificador del duelo' };
        },
      });
      document.addEventListener('click', (e) => {
        const sp = e.target.closest('[data-slot-play]');
        if (sp) { const d = MN.S.txs.find((t) => t.id === sp.dataset.slotPlay); if (d) playSlot(d); return; }
        if (e.target.closest('[data-seen-all]')) {
          const mine = MN.me(); if (!mine) return;
          pendingSlots().forEach((d) => markSeen(slotKey(d, mine.id)));
          pendingBets().forEach((x) => markSeen(`bet:${x.pay.id}:${mine.id}`));
          MN.renderAll(); return;
        }
        const bp = e.target.closest('[data-bet-play]');
        if (bp) { const x = pendingBets().find((y) => y.pay.id === bp.dataset.betPlay); if (x) playBet(x); return; }
        const b = e.target.closest('[data-replay]'); if (!b) return;
        const ev = (MN.S.events || []).find((x) => x.id === b.dataset.replay); if (ev) MN.shows.replay(ev);
      });
    },
    onState,
    sweep,
    render: renderPending,
    duelBadge: () => pendingSlots().length + pendingBets().length,
    rules(section) {
      return section('🎰', 'Tragaperras', `
        <p>Al terminar cada duelo, mesa o sala gira una tragaperras con un modificador aleatorio:</p>
        <ul>${OUTCOMES.map((o) => `<li><b>${o.sym ? o.sym.repeat(3) : '🍒🍋🔔'} ${o.title}</b> (${o.w}%): ${
          { nothing: 'no pasa nada', double: 'el ganador cobra el doble', consolation: 'el perdedor recupera la mitad de lo perdido', spectators: 'todos los demás jugadores reciben 1 ficha', tax: 'el ganador paga a la Banca el 25% de lo ganado', jackpot: 'el ganador cobra el triple' }[o.id]}.</li>`).join('')}</ul>
        <p class="hint">En las mesas, el doble, el jackpot y la comisión se aplican a lo que gana cada ganador, y el consuelo a lo que pierde cada uno. Los premios los pone la Banca. Si se anula el duelo o la mesa, también se anula el modificador.</p>`);
    },
  };
})());
