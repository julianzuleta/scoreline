// Match drawer: opens on top of any view via  ?m=<eventId>.
// Renders instantly from scoreboard data; lineups/referee/extra stats are fetched lazily from `summary`.
import { h, crest, teamLink, fmt, statBars } from '../ui.js';
import { t, tn, stageLabel, positionLabel } from '../i18n.js';
import { S, match, team } from '../state.js';
import { closeMatch } from '../router.js';
import { fetchSummary } from '../api.js';
import { chartCard, baseOption, catAxis, valAxis, tipHtml } from '../charts.js';

let currentId = null;
let keyHandler = null;
let abort = null;

export function syncDrawer(id, { force = false } = {}) {
  const root = document.getElementById('drawer-root');
  if (!id) { teardown(root); return; }
  if (id === currentId && !force) return;
  currentId = id;
  abort?.abort();
  abort = new AbortController();
  const m = match(id);
  const prevScroll = root.querySelector('.drawer')?.scrollTop ?? 0;

  const panel = h('aside', { class: 'drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': m ? t('{home} v {away}', { home: team(m.home.id).name, away: team(m.away.id).name }) : t('Match'), tabindex: '-1' },
    h('div', { class: 'drawer-head' },
      h('div', { class: 'muted', style: { fontSize: '13px', fontWeight: 500 } }, m ? `${m.matchweek ? `${t('Matchweek {n}', { n: m.matchweek })} · ` : m.knockout && m.stageName ? `${stageLabel(m.stageName)} · ` : ''}${fmt.dateLong(m.ts)}` : t('Match')),
      h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center' } },
        m?.link && h('a', { class: 'btn ghost', href: m.link, target: '_blank', rel: 'noopener noreferrer', style: { height: '32px' } }, 'ESPN ↗'),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('Close match details'), onClick: closeMatch },
          // SVG must be parsed from markup: createElement('svg') would make a non-SVG element.
          h('span', { class: 'ico', style: { display: 'grid', placeItems: 'center' }, html: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>' })))),
    m ? body(m) : h('div', { class: 'empty' }, t('That match isn’t in the loaded data.')));

  root.replaceChildren(h('div', { class: 'scrim', onClick: closeMatch }), panel);
  document.body.style.overflow = 'hidden';
  panel.scrollTop = prevScroll;
  panel.focus({ preventScroll: true });
  if (!keyHandler) {
    keyHandler = (e) => { if (e.key === 'Escape') closeMatch(); };
    window.addEventListener('keydown', keyHandler);
  }
  if (m?.completed) loadDetails(m, panel.querySelector('[data-details]'), abort.signal);
}

function teardown(root) {
  abort?.abort();
  currentId = null;
  root.replaceChildren();
  document.body.style.overflow = '';
  if (keyHandler) { window.removeEventListener('keydown', keyHandler); keyHandler = null; }
}

/* ───────── body ───────── */

const goalText = (e) => `${e.playerShort ?? e.player ?? t('Unknown')} ${e.label}${e.kind === 'penGoal' ? ` ${t('(pen)')}` : ''}${e.kind === 'ownGoal' ? ` ${t('(og)')}` : ''}`;

function body(m) {
  const H = team(m.home.id), A = team(m.away.id);
  const scorers = (id) => m.goals.filter((e) => e.teamId === id);
  const yH = m.cards.filter((c) => c.teamId === m.home.id), yA = m.cards.filter((c) => c.teamId === m.away.id);
  const cnt = (list, k) => list.filter((c) => c.kind === k).length;

  const scoreline = h('section', { class: 'card scoreline' },
    h('div', { class: 't' }, crest(H, 's72'), teamLink(H, { size: 's20' }), h('div', { class: 'scorers' }, scorers(m.home.id).map((e) => h('span', null, goalText(e))))),
    h('div', null,
      h('div', { class: 'big' }, m.completed || m.live ? `${m.home.score}–${m.away.score}` : fmt.time(m.ts)),
      h('div', { style: { marginTop: '8px' } }, m.live ? h('span', { class: 'badge live' }, `${t('LIVE')} ${m.clock ?? ''}`) : h('span', { class: 'badge' }, m.completed ? (m.statusDetail && m.statusDetail !== 'FT' ? m.statusDetail : t('FT')) : t('Upcoming')))),
    h('div', { class: 't' }, crest(A, 's72'), teamLink(A, { size: 's20' }), h('div', { class: 'scorers' }, scorers(m.away.id).map((e) => h('span', null, goalText(e))))));

  const facts = h('section', { class: 'card card-body pad' },
    h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: '14px' } },
      fact(t('Kick-off'), `${fmt.date(m.ts)}, ${fmt.time(m.ts)}`),
      fact(t('Venue'), [m.venue, m.city].filter(Boolean).join(', ') || '–'),
      fact(t('Attendance'), m.attendance ? fmt.int(m.attendance) : t('Not reported')),
      fact(t('Cards'), t('{y} yellow · {r} red', { y: cnt(m.cards, 'yellow'), r: cnt(m.cards, 'red') })),
      fact(t('Goals'), m.goals.some((g) => g.kind === 'penGoal') ? t('{n} ({p} pen)', { n: m.goals.length, p: m.goals.filter((g) => g.kind === 'penGoal').length }) : String(m.goals.length))));

  const parts = [scoreline];
  if (m.headline) parts.push(h('section', { class: 'card card-body pad' }, h('div', { class: 'eyebrow' }, t('Match report')), h('p', { style: { fontWeight: 600, marginBottom: '6px' } }, m.headline), m.recap && h('p', { class: 'sec' }, m.recap)));
  parts.push(facts);
  if (m.events.length) parts.push(timelineCard(m, H, A));
  parts.push(statsCard(m, H, A, yH, yA));
  parts.push(h('div', { 'data-details': '' }, m.completed ? h('section', { class: 'card card-body pad muted' }, t('Loading lineups and extra stats…')) : null));
  return h('div', { class: 'drawer-body' }, parts);
}

const fact = (k, v) => h('div', null, h('div', { class: 'muted', style: { fontSize: '12px' } }, k), h('div', { style: { fontWeight: 600, marginTop: '2px' } }, v));

function timelineCard(m, H, A) {
  const labelOf = (e) => ({ goal: t('Goal'), penGoal: t('Penalty'), ownGoal: t('Own goal'), yellow: t('Yellow card'), red: t('Red card') }[e.kind] ?? e.typeText ?? t('Event'));
  const events = m.events.filter((e) => ['goal', 'penGoal', 'ownGoal', 'yellow', 'red'].includes(e.kind));
  const row = (e) => {
    const mark = e.kind === 'yellow' ? h('i', { class: 'card-ico yellow' }) : e.kind === 'red' ? h('i', { class: 'card-ico red' }) : h('span', { class: 'ico', html: '⚽' });
    const txt = h('span', null, h('b', null, e.player ?? t('Unknown')), e.kind === 'ownGoal' ? h('small', null, ` (${t('own goal')})`) : e.kind === 'penGoal' ? h('small', null, ` (${t('penalty')})`) : e.header ? h('small', null, ` (${t('header')})`) : null);
    const side = e.side === 'home';
    return h('div', { class: 'tl-row' },
      h('div', { class: 'ev l' }, side ? [txt, mark] : null),
      h('div', { class: 'min' }, e.label),
      h('div', { class: 'ev r' }, side ? null : [mark, txt]));
  };
  return chartCard({
    title: t('Match timeline'), subtitle: t('Goals and cards by minute. Home on top, away below.'), height: 150, span: '',
    option: (th) => {
      const rows = [t('Away'), t('Home')];
      const pt = (e) => ({ value: [e.minute + e.added / 10, e.side === 'home' ? 1 : 0], e });
      const goals = events.filter((e) => e.kind.endsWith('oal'));
      const cards = events.filter((e) => e.kind === 'yellow' || e.kind === 'red');
      return baseOption(th, {
        grid: { left: 6, right: 22, top: 10, bottom: 4, containLabel: true },
        tooltip: {
          trigger: 'item',
          formatter: (p) => tipHtml(th, `${p.data.e.label} · ${p.data.e.player ?? t('Unknown')}`, [{ label: labelOf(p.data.e), value: p.data.e.side === 'home' ? H.short : A.short }]),
        },
        xAxis: valAxis(th, { min: 0, max: 96, interval: 15, axisLabel: { color: th.text3, showMaxLabel: false, formatter: (v) => `${v}'` }, splitLine: { show: true, lineStyle: { color: th.grid } } }),
        yAxis: catAxis(th, rows, { axisLine: { show: false }, axisLabel: { color: th.text2, fontSize: 12 }, splitLine: { show: false } }),
        series: [
          {
            type: 'scatter', symbolSize: 18, z: 3,
            data: goals.map((e) => ({ ...pt(e), itemStyle: { color: e.side === 'home' ? th.series[0] : th.series[1], borderColor: th.surface, borderWidth: 2 } })),
            markLine: { silent: true, symbol: 'none', label: { show: true, formatter: t('HT'), color: th.text3, position: 'insideEndTop', fontSize: 11 }, lineStyle: { color: th.axis, width: 1, type: 'solid' }, data: [{ xAxis: 45 }] },
          },
          {
            type: 'scatter', symbol: 'roundRect', symbolSize: [10, 14], z: 2,
            data: cards.map((e) => ({ ...pt(e), itemStyle: { color: e.kind === 'red' ? th.critical : th.warning, borderColor: th.surface, borderWidth: 2 } })),
          },
        ],
      });
    },
    table: () => ({
      columns: [{ key: 'min', label: t('Min'), sort: false }, { key: 'team', label: t('Team'), sort: false }, { key: 'player', label: t('Player'), sort: false }, { key: 'what', label: t('Event'), sort: false }],
      rows: events.map((e) => ({ min: e.label, team: (e.side === 'home' ? H : A).short, player: e.player ?? '–', what: labelOf(e) })),
    }),
    foot: h('div', { class: 'timeline', style: { marginTop: '4px' } }, events.map(row)),
  });
}

function statsCard(m, H, A, yH, yA) {
  const S = (side, k) => m[side].stats[k];
  const rows = [
    { name: t('Possession'), a: S('home', 'possession'), b: S('away', 'possession'), fmt: (v) => fmt.pctRaw(v, 1) },
    { name: t('Shots'), a: S('home', 'shots'), b: S('away', 'shots'), fmt: fmt.int },
    { name: t('Shots on target'), a: S('home', 'shotsOnTarget'), b: S('away', 'shotsOnTarget'), fmt: fmt.int },
    { name: t('Corners'), a: S('home', 'corners'), b: S('away', 'corners'), fmt: fmt.int },
    { name: t('Fouls'), a: S('home', 'fouls'), b: S('away', 'fouls'), fmt: fmt.int },
    { name: t('Shot assists'), a: S('home', 'shotAssists'), b: S('away', 'shotAssists'), fmt: fmt.int },
    { name: t('Yellow cards'), a: yH.filter((c) => c.kind === 'yellow').length, b: yA.filter((c) => c.kind === 'yellow').length, fmt: fmt.int },
    { name: t('Red cards'), a: yH.filter((c) => c.kind === 'red').length, b: yA.filter((c) => c.kind === 'red').length, fmt: fmt.int },
  ].filter((r) => r.a != null || r.b != null);
  return h('section', { class: 'card card-body pad' },
    h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' } },
      h('span', { class: 'team' }, h('i', { style: { width: '10px', height: '10px', borderRadius: '50%', background: 'var(--s1)', display: 'inline-block' } }), H.short),
      h('h3', { style: { fontSize: '15px' } }, t('Team stats')),
      h('span', { class: 'team' }, A.short, h('i', { style: { width: '10px', height: '10px', borderRadius: '50%', background: 'var(--s2)', display: 'inline-block' } }))),
    rows.length ? statBars(rows) : h('div', { class: 'empty' }, t('No team stats reported for this match.')));
}

/* ───────── lazy details from the per-match summary ───────── */

const NICE = { totalPasses: 'Passes', accuratePasses: 'Accurate passes', passPct: 'Pass accuracy', totalTackles: 'Tackles', effectiveTackles: 'Tackles won', interceptions: 'Interceptions', saves: 'Saves', offsides: 'Offsides', blockedShots: 'Blocked shots', totalClearance: 'Clearances', crosses: 'Crosses', totalCrosses: 'Crosses', accurateCrosses: 'Accurate crosses', longBalls: 'Long balls', totalLongBalls: 'Long balls', accurateLongBalls: 'Accurate long balls', penaltyKickGoals: 'Penalties scored' };
const SKIP = new Set(['possessionPct', 'totalShots', 'shotsOnTarget', 'wonCorners', 'foulsCommitted', 'yellowCards', 'redCards', 'totalGoals', 'goalAssists', 'shotAssists', 'appearances', 'shotPct']);
const human = (s) => s.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()).trim();

async function loadDetails(m, slot, signal) {
  if (!slot) return;
  try {
    const s = await fetchSummary(S.league.slug, m.id, { signal });
    if (signal.aborted || !slot.isConnected) return;
    const view = renderDetails(m, s);
    slot.replaceChildren(...view);
  } catch (err) {
    if (signal.aborted) return;
    console.warn('[summary]', err);
    slot.replaceChildren(h('section', { class: 'card card-body pad muted' }, t('Lineups and extra stats aren’t available for this match right now.')));
  }
}

function renderDetails(m, s) {
  const out = [];
  const idToSide = { [m.home.id]: 'home', [m.away.id]: 'away' };
  const sideOf = (x) => x?.homeAway ?? idToSide[String(x?.team?.id)];

  // referee + venue facts
  const ref = s.gameInfo?.officials?.[0];
  const refName = ref?.displayName ?? ref?.fullName;
  if (refName) out.push(h('section', { class: 'card card-body pad' }, h('div', { style: { display: 'flex', gap: '24px', flexWrap: 'wrap' } }, fact(t('Referee'), refName), s.gameInfo?.venue?.capacity ? fact(t('Capacity'), fmt.int(s.gameInfo.venue.capacity)) : null)));

  // extra stat bars present on both sides
  const bx = {};
  for (const bt of s.boxscore?.teams ?? []) {
    const side = sideOf(bt);
    if (!side) continue;
    bx[side] = Object.fromEntries((bt.statistics ?? []).map((x) => [x.name, { v: parseFloat(String(x.displayValue).replace('%', '')), label: x.label }]));
  }
  if (bx.home && bx.away) {
    const rows = Object.keys(bx.home).filter((k) => !SKIP.has(k) && k in bx.away && Number.isFinite(bx.home[k].v) && Number.isFinite(bx.away[k].v))
      .slice(0, 14).map((k) => ({ name: NICE[k] ? t(NICE[k]) : (bx.home[k].label ?? human(k)), a: bx.home[k].v, b: bx.away[k].v, fmt: (v) => (Number.isInteger(v) ? fmt.int(v) : fmt.n1(v)) }));
    if (rows.length) out.push(h('section', { class: 'card card-body pad' }, h('h3', { style: { fontSize: '15px', marginBottom: '14px' } }, t('More stats')), statBars(rows)));
  }

  // lineups
  const rosters = (s.rosters ?? []).map((r) => ({ side: sideOf(r), formation: r.formation, players: (r.roster ?? []).map((p) => ({ name: p.athlete?.displayName ?? p.athlete?.fullName, jersey: p.jersey, pos: p.position?.abbreviation, starter: !!p.starter, off: p.subbedOut, on: p.subbedIn })).filter((p) => p.name) }));
  const home = rosters.find((r) => r.side === 'home'), away = rosters.find((r) => r.side === 'away');
  if ((home?.players.length ?? 0) + (away?.players.length ?? 0) > 0) {
    const col = (r, club) => !r ? h('div') : h('div', null,
      h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px', fontWeight: 650 } }, crest(club, 's20'), club.short, r.formation && h('span', { class: 'badge' }, r.formation)),
      h('ul', null,
        r.players.filter((p) => p.starter).map((p) => h('li', null, h('span', { class: 'jersey' }, p.jersey ?? ''), p.name, p.off && h('span', { class: 'muted', title: t('Substituted off') }, ' ↓'), h('span', { class: 'pos' }, positionLabel(p.pos)))),
        r.players.some((p) => !p.starter) && h('li', { style: { color: 'var(--text-3)', fontSize: '12px', borderBottom: 0, paddingTop: '10px' } }, t('Substitutes')),
        r.players.filter((p) => !p.starter).map((p) => h('li', null, h('span', { class: 'jersey' }, p.jersey ?? ''), p.name, p.on && h('span', { class: 'muted', title: t('Came on') }, ' ↑'), h('span', { class: 'pos' }, positionLabel(p.pos))))));
    out.push(h('section', { class: 'card card-body pad' }, h('h3', { style: { fontSize: '15px', marginBottom: '14px' } }, t('Lineups')), h('div', { class: 'lineup' }, col(home, team(m.home.id)), col(away, team(m.away.id)))));
  }
  if (!out.length) out.push(h('section', { class: 'card card-body pad muted' }, t('No lineups or extra stats were published for this match.')));
  return out;
}
