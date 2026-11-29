// Pure aggregation helpers: game logs, standings, form, splits, streaks, goal timing,
// game-state, players, records. No DOM; unit-tested in Node.

import { BUCKETS } from './model.js';
import { zoneFor } from './leagues.js';
import { t, fmtNum } from './i18n.js';

export { BUCKETS };
export const pointsFor = (gf, ga) => (gf > ga ? 3 : gf === ga ? 1 : 0);
export const resultOf = (gf, ga) => (gf > ga ? 'W' : gf === ga ? 'D' : 'L');
const sum = (a, f = (x) => x) => a.reduce((s, x) => s + (f(x) ?? 0), 0);
const avg = (a, f = (x) => x) => {
  const v = a.map(f).filter((x) => x !== null && x !== undefined && Number.isFinite(x));
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
};
const ratio = (a, b) => (b ? a / b : null);

export const completed = (matches) => matches.filter((m) => m.completed);

/* ───────────────────────── per-team game logs ───────────────────────── */

/** @returns {Map<string, Game[]>} completed games per team, in kickoff order */
export function buildGames(matches) {
  const map = new Map();
  const done = completed(matches).slice().sort((a, b) => a.ts - b.ts || a.id.localeCompare(b.id));
  for (const m of done) {
    for (const side of ['home', 'away']) {
      const me = m[side];
      const opp = m[side === 'home' ? 'away' : 'home'];
      const gf = me.score ?? 0;
      const ga = opp.score ?? 0;
      const goalsFor = m.goals.filter((e) => e.teamId === me.id);
      const goalsAgainst = m.goals.filter((e) => e.teamId === opp.id);
      const myCards = m.cards.filter((e) => e.teamId === me.id);
      const oppCards = m.cards.filter((e) => e.teamId === opp.id);

      // running lead/trail from timed goals
      let diff = 0, led = false, trailed = false;
      for (const e of m.goals) {
        diff += e.teamId === me.id ? 1 : -1;
        if (diff > 0) led = true;
        if (diff < 0) trailed = true;
      }
      const first = m.goals[0];
      const htFor = goalsFor.filter((e) => e.half === 1).length;
      const htAgainst = goalsAgainst.filter((e) => e.half === 1).length;

      const g = {
        matchId: m.id,
        ts: m.ts,
        date: m.date,
        venue: side === 'home' ? 'H' : 'A',
        oppId: opp.id,
        gf,
        ga,
        pts: pointsFor(gf, ga),
        result: resultOf(gf, ga),
        matchweek: m.matchweek ?? null,
        stats: me.stats,
        oppStats: opp.stats,
        goalsFor,
        goalsAgainst,
        cards: myCards,
        oppCards,
        yellow: myCards.filter((e) => e.kind === 'yellow').length,
        red: myCards.filter((e) => e.kind === 'red').length,
        oppYellow: oppCards.filter((e) => e.kind === 'yellow').length,
        oppRed: oppCards.filter((e) => e.kind === 'red').length,
        attendance: side === 'home' ? m.attendance : null,
        stadium: m.venue,
        firstGoal: first ? (first.teamId === me.id ? 'for' : 'against') : null,
        htFor,
        htAgainst,
        htResult: resultOf(htFor, htAgainst),
        led,
        trailed,
        lateFor: goalsFor.filter((e) => e.bucket === 5).length,
        lateAgainst: goalsAgainst.filter((e) => e.bucket === 5).length,
      };
      if (!map.has(me.id)) map.set(me.id, []);
      map.get(me.id).push(g);
    }
  }
  for (const list of map.values()) {
    list.forEach((g, i) => {
      g.gameNo = i + 1;
      g.restDays = i ? (g.ts - list[i - 1].ts) / 864e5 : null;
    });
  }
  return map;
}

/* ───────────────────────── tallies & standings ───────────────────────── */

export function tally(games) {
  const P = games.length;
  const W = games.filter((g) => g.result === 'W').length;
  const D = games.filter((g) => g.result === 'D').length;
  const L = P - W - D;
  const GF = sum(games, (g) => g.gf);
  const GA = sum(games, (g) => g.ga);
  const Pts = W * 3 + D;
  return {
    P, W, D, L, GF, GA, GD: GF - GA, Pts,
    PPG: P ? Pts / P : 0,
    CS: games.filter((g) => g.ga === 0).length,
    FTS: games.filter((g) => g.gf === 0).length,
    BTTS: games.filter((g) => g.gf > 0 && g.ga > 0).length,
    O15: games.filter((g) => g.gf + g.ga > 1).length,
    O25: games.filter((g) => g.gf + g.ga > 2).length,
    O35: games.filter((g) => g.gf + g.ga > 3).length,
    WTN: games.filter((g) => g.result === 'W' && g.ga === 0).length,
    form: games.slice(-5).map((g) => g.result),
  };
}

const byTable = (a, b) => b.Pts - a.Pts || b.GD - a.GD || b.GF - a.GF || a.name.localeCompare(b.name);

/**
 * @param opts.venue 'all' | 'H' | 'A'
 * @param opts.last  only each team's last N games
 * @param opts.upTo  only each team's first N games (position history)
 * @param opts.zones table bands for this league (see leagues.js); defaults to the Premier League's
 * @param opts.groups zones/groups [{name, teamIds}]: each club is ranked within its own group and `zones` applies per group
 */
export function standings(gamesMap, teams, { venue = 'all', last = null, upTo = null, zones, groups } = {}) {
  const rows = [];
  for (const [id, all] of gamesMap) {
    let gs = upTo ? all.slice(0, upTo) : all;
    if (venue !== 'all') gs = gs.filter((g) => g.venue === venue);
    if (last) gs = gs.slice(-last);
    const t = teams.get(id);
    rows.push({ teamId: id, name: t?.name ?? id, ...tally(gs) });
  }
  rows.sort(byTable);
  if (groups?.length > 1) return rankWithinGroups(rows, groups, zones);
  const n = rows.length;
  rows.forEach((r, i) => {
    r.rank = i + 1;
    r.zone = zoneFor(i + 1, n, zones);
  });
  return rows;
}

/**
 * Rank each club inside its own group (rows must already be sorted). Clubs missing from every group are kept, in an "Other" group.
 * The result is ordered by rank within group, then by group, so every group's leader comes first.
 */
function rankWithinGroups(rows, groups, zones) {
  const where = new Map();
  groups.forEach((g, gi) => g.teamIds.forEach((id) => where.set(id, gi)));
  const names = groups.map((g) => g.name);
  const buckets = groups.map(() => []);
  const loose = [];
  for (const r of rows) { const gi = where.get(r.teamId); (gi == null ? loose : buckets[gi]).push(r); }
  if (loose.length) { buckets.push(loose); names.push('Other'); }
  buckets.forEach((b, gi) => b.forEach((r, i) => { r.group = names[gi]; r.groupIndex = gi; r.rank = i + 1; r.zone = zoneFor(i + 1, b.length, zones); }));
  return buckets.flat().sort((a, b) => a.rank - b.rank || a.groupIndex - b.groupIndex);
}

/** Split standings() output into one table per group, in group order: [{name, rows}] (a single entry when there are no groups). */
export function splitByGroup(rows) {
  if (!rows.some((r) => r.group)) return [{ name: null, rows }];
  const out = new Map();
  for (const r of rows) { if (!out.has(r.groupIndex)) out.set(r.groupIndex, { name: r.group, rows: [] }); out.get(r.groupIndex).rows.push(r); }
  return [...out.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => ({ ...v, rows: v.rows.sort((a, b) => a.rank - b.rank) }));
}

/** Table after each team's N-th game, for N = 1..max. `opts` is passed to standings() (zones, groups). */
export function positionHistory(gamesMap, teams, opts = {}) {
  const maxN = Math.max(0, ...[...gamesMap.values()].map((g) => g.length));
  const byTeam = new Map([...gamesMap.keys()].map((id) => [id, { rank: [], points: [] }]));
  for (let n = 1; n <= maxN; n++) {
    for (const r of standings(gamesMap, teams, { ...opts, upTo: n })) {
      const h = byTeam.get(r.teamId);
      h.rank.push(r.rank);
      h.points.push(r.Pts);
    }
  }
  return { rounds: maxN, byTeam };
}

export const cumulative = (games, f) => {
  let s = 0;
  return games.map((g) => (s += f(g)));
};

export function rolling(values, n) {
  return values.map((_, i) => {
    const w = values.slice(Math.max(0, i - n + 1), i + 1);
    return sum(w) / w.length;
  });
}

/* ───────────────────────── streaks ───────────────────────── */

export const STREAKS = {
  win: { label: 'Winning run', test: (g) => g.result === 'W' },
  unbeaten: { label: 'Unbeaten run', test: (g) => g.result !== 'L' },
  loss: { label: 'Losing run', test: (g) => g.result === 'L' },
  winless: { label: 'Winless run', test: (g) => g.result !== 'W' },
  cleanSheet: { label: 'Clean sheets', test: (g) => g.ga === 0 },
  scoring: { label: 'Games scoring', test: (g) => g.gf > 0 },
};

export function streak(games, test) {
  let cur = 0, best = 0, bestEnd = -1;
  games.forEach((g, i) => {
    cur = test(g) ? cur + 1 : 0;
    if (cur > best) { best = cur; bestEnd = i; }
  });
  return { current: cur, longest: best, from: best ? bestEnd - best + 2 : null, to: best ? bestEnd + 1 : null };
}

/* ───────────────────────── team profile ───────────────────────── */

export function teamProfile(games) {
  const t = tally(games);
  const S = (f) => sum(games, (g) => f(g) ?? 0);
  const shots = S((g) => g.stats.shots), sot = S((g) => g.stats.shotsOnTarget);
  const shotsA = S((g) => g.oppStats.shots), sotA = S((g) => g.oppStats.shotsOnTarget);
  const gaOpen = sum(games, (g) => g.goalsAgainst.filter((e) => e.kind !== 'ownGoal').length);
  const n = games.length || 1;
  return {
    ...t,
    gfPg: t.GF / n,
    gaPg: t.GA / n,
    possession: avg(games, (g) => g.stats.possession),
    shotsPg: shots / n,
    sotPg: sot / n,
    shotsAgainstPg: shotsA / n,
    sotAgainstPg: sotA / n,
    shotAccuracy: ratio(sot, shots),
    conversion: ratio(S((g) => g.gf), shots),
    savePct: ratio(sotA - gaOpen, sotA),
    cornersPg: S((g) => g.stats.corners) / n,
    cornersAgainstPg: S((g) => g.oppStats.corners) / n,
    foulsPg: S((g) => g.stats.fouls) / n,
    foulsAgainstPg: S((g) => g.oppStats.fouls) / n,
    yellow: S((g) => g.yellow),
    red: S((g) => g.red),
    cardsPg: S((g) => g.yellow + g.red) / n,
    assistsPg: S((g) => g.stats.assists) / n,
    shotAssistsPg: S((g) => g.stats.shotAssists) / n,
    shots, sot, shotsA, sotA,
    avgRest: avg(games, (g) => g.restDays),
    lateFor: S((g) => g.lateFor),
    lateAgainst: S((g) => g.lateAgainst),
  };
}

/** Game-state splits: scored first, conceded first, HT position, comebacks, dropped leads. */
export function gameState(games) {
  const bucket = (arr) => ({ games: arr.length, ...(() => { const t = tally(arr); return { W: t.W, D: t.D, L: t.L, Pts: t.Pts }; })() });
  const sf = games.filter((g) => g.firstGoal === 'for');
  const cf = games.filter((g) => g.firstGoal === 'against');
  const comebackGames = games.filter((g) => g.trailed && g.result !== 'L');
  const droppedGames = games.filter((g) => g.led && g.result !== 'W');
  return {
    scoredFirst: bucket(sf),
    concededFirst: bucket(cf),
    goalless: games.filter((g) => g.firstGoal === null).length,
    leadingHT: bucket(games.filter((g) => g.htFor > g.htAgainst)),
    drawingHT: bucket(games.filter((g) => g.htFor === g.htAgainst)),
    trailingHT: bucket(games.filter((g) => g.htFor < g.htAgainst)),
    pointsFromTrailing: sum(comebackGames, (g) => g.pts),
    comebackGames: comebackGames.length,
    pointsDroppedFromLead: sum(droppedGames, (g) => 3 - g.pts),
    droppedGames: droppedGames.length,
  };
}

export function goalBuckets(games) {
  const f = Array(6).fill(0), a = Array(6).fill(0);
  for (const g of games) {
    for (const e of g.goalsFor) f[e.bucket]++;
    for (const e of g.goalsAgainst) a[e.bucket]++;
  }
  return { for: f, against: a };
}

/* ───────────────────────── radar / percentiles ───────────────────────── */

export const RADAR_METRICS = [
  { key: 'gfPg', label: 'Goals scored', invert: false, fmt: (v) => fmtNum(v, 2) },
  { key: 'gaPg', label: 'Goals conceded', invert: true, fmt: (v) => fmtNum(v, 2) },
  { key: 'shotsPg', label: 'Shots', invert: false, fmt: (v) => fmtNum(v, 1) },
  { key: 'sotPg', label: 'Shots on target', invert: false, fmt: (v) => fmtNum(v, 1) },
  { key: 'possession', label: 'Possession', invert: false, fmt: (v) => `${fmtNum(v, 1)}%` },
  { key: 'conversion', label: 'Conversion', invert: false, fmt: (v) => `${fmtNum(v * 100, 1)}%` },
  { key: 'shotsAgainstPg', label: 'Shots faced', invert: true, fmt: (v) => fmtNum(v, 1) },
  { key: 'cornersPg', label: 'Corners', invert: false, fmt: (v) => fmtNum(v, 1) },
  { key: 'cardsPg', label: 'Discipline', invert: true, fmt: (v) => t('{v} cards/g', { v: fmtNum(v, 2) }) },
];

function pctRank(values, v) {
  if (values.length < 2) return 50;
  const below = values.filter((x) => x < v).length;
  const equal = values.filter((x) => x === v).length;
  return (100 * (below + (equal - 1) / 2)) / (values.length - 1);
}

/** @returns {Map<teamId, {metric, value, pct, leagueAvg}[]>} */
export function radarProfiles(gamesMap) {
  const profiles = new Map([...gamesMap].map(([id, g]) => [id, teamProfile(g)]));
  const out = new Map();
  for (const [id, p] of profiles) {
    out.set(id, RADAR_METRICS.map((m) => {
      const vals = [...profiles.values()].map((q) => q[m.key]).filter((x) => x !== null && Number.isFinite(x));
      const v = p[m.key];
      if (v === null || !Number.isFinite(v)) return { ...m, value: null, pct: null, leagueAvg: avg(vals) };
      const raw = pctRank(vals, v);
      return { ...m, value: v, pct: m.invert ? 100 - raw : raw, leagueAvg: avg(vals) };
    }));
  }
  return { profiles, radar: out };
}

/** Strength of schedule = average PPG of the opponents faced (over their whole season). */
export function strengthOfSchedule(gamesMap) {
  const ppg = new Map([...gamesMap].map(([id, g]) => [id, tally(g).PPG]));
  return new Map([...gamesMap].map(([id, g]) => [id, avg(g, (x) => ppg.get(x.oppId))]));
}

/* ───────────────────────── league level ───────────────────────── */

export function leagueSummary(matches) {
  const ms = completed(matches);
  const n = ms.length || 1;
  const goals = sum(ms, (m) => (m.home.score ?? 0) + (m.away.score ?? 0));
  const events = ms.flatMap((m) => m.events);
  const att = ms.map((m) => m.attendance).filter(Boolean);
  const st = (f) => sum(ms, (m) => (f(m.home.stats) ?? 0) + (f(m.away.stats) ?? 0));
  const homeWins = ms.filter((m) => m.home.score > m.away.score).length;
  const awayWins = ms.filter((m) => m.home.score < m.away.score).length;
  return {
    played: ms.length,
    goals,
    goalsPg: goals / n,
    homeGoals: sum(ms, (m) => m.home.score ?? 0),
    awayGoals: sum(ms, (m) => m.away.score ?? 0),
    homeWins,
    awayWins,
    draws: ms.length - homeWins - awayWins,
    yellow: events.filter((e) => e.kind === 'yellow').length,
    red: events.filter((e) => e.kind === 'red').length,
    penalties: events.filter((e) => e.kind === 'penGoal').length,
    ownGoals: events.filter((e) => e.kind === 'ownGoal').length,
    headers: events.filter((e) => e.header && e.kind !== 'other').length,
    cleanSheets: sum(ms, (m) => (m.home.score === 0 ? 1 : 0) + (m.away.score === 0 ? 1 : 0)),
    btts: ms.filter((m) => m.home.score > 0 && m.away.score > 0).length,
    o25: ms.filter((m) => m.home.score + m.away.score > 2).length,
    nilNil: ms.filter((m) => m.home.score === 0 && m.away.score === 0).length,
    shots: st((s) => s.shots),
    shotsOnTarget: st((s) => s.shotsOnTarget),
    corners: st((s) => s.corners),
    fouls: st((s) => s.fouls),
    firstHalfGoals: events.filter((e) => e.half === 1 && (e.kind === 'goal' || e.kind === 'penGoal' || e.kind === 'ownGoal')).length,
    attendanceAvg: att.length ? sum(att) / att.length : null,
    attendanceTotal: sum(att),
    attendanceKnown: att.length,
    matchweeks: Math.max(0, ...ms.map((m) => m.matchweek ?? 0)),
  };
}

/** counts[h][a] with scores capped at `cap` (the last bucket means cap+). */
export function scorelineMatrix(matches, cap = 5) {
  const counts = Array.from({ length: cap + 1 }, () => Array(cap + 1).fill(0));
  for (const m of completed(matches)) counts[Math.min(m.home.score, cap)][Math.min(m.away.score, cap)]++;
  return counts;
}

export function goalsPerMatchHistogram(matches, cap = 7) {
  const h = Array(cap + 1).fill(0);
  for (const m of completed(matches)) h[Math.min(m.home.score + m.away.score, cap)]++;
  return h;
}

export function leagueGoalBuckets(matches) {
  const home = Array(6).fill(0), away = Array(6).fill(0);
  for (const m of completed(matches)) {
    for (const e of m.goals) (e.teamId === m.home.id ? home : away)[e.bucket]++;
  }
  return { home, away };
}

export function byMatchweek(matches) {
  const map = new Map();
  for (const m of completed(matches)) {
    if (!map.has(m.matchweek)) map.set(m.matchweek, []);
    map.get(m.matchweek).push(m);
  }
  return new Map([...map].sort((a, b) => a[0] - b[0]));
}

export function matchweekTrend(matches) {
  return [...byMatchweek(matches)].map(([mw, ms]) => {
    const s = leagueSummary(ms);
    return {
      mw, matches: ms.length, goalsPg: s.goalsPg,
      homeWinPct: s.homeWins / ms.length, drawPct: s.draws / ms.length, awayWinPct: s.awayWins / ms.length,
      cards: s.yellow + s.red,
    };
  });
}

/* ───────────────────────── players ───────────────────────── */

export function playerStats(matches) {
  const map = new Map();
  const get = (e, teamId) => {
    const key = e.playerId ?? e.player;
    if (!key) return null;
    if (!map.has(key)) {
      map.set(key, { key, id: e.playerId, name: e.player, short: e.playerShort, teamId, goals: 0, penalties: 0, headers: 0, ownGoals: 0, yellow: 0, red: 0, goalMinutes: [], matches: new Set() });
    }
    return map.get(key);
  };
  const other = (m, id) => (id === m.home.id ? m.away.id : m.home.id);
  for (const m of completed(matches)) {
    for (const e of m.events) {
      if (e.kind === 'goal' || e.kind === 'penGoal') {
        const p = get(e, e.teamId); if (!p) continue;
        p.goals++; if (e.kind === 'penGoal') p.penalties++; if (e.header) p.headers++;
        p.goalMinutes.push(e.minute); p.matches.add(m.id);
      } else if (e.kind === 'ownGoal') {
        const p = get(e, other(m, e.teamId)); if (!p) continue;
        p.ownGoals++; p.matches.add(m.id);
      } else if (e.kind === 'yellow') {
        const p = get(e, e.teamId); if (!p) continue;
        p.yellow++; p.matches.add(m.id);
      } else if (e.kind === 'red') {
        const p = get(e, e.teamId); if (!p) continue;
        p.red++; p.matches.add(m.id);
      }
    }
  }
  return [...map.values()].map((p) => ({ ...p, matches: p.matches.size }));
}

/** Cumulative goals by matchweek for the top-N scorers. */
export function scorerRace(matches, topN = 8) {
  const players = playerStats(matches).filter((p) => p.goals > 0).sort((a, b) => b.goals - a.goals || a.name.localeCompare(b.name)).slice(0, topN);
  const maxMw = Math.max(0, ...completed(matches).map((m) => m.matchweek ?? 0));
  const keys = new Set(players.map((p) => p.key));
  const perMw = new Map();
  for (const m of completed(matches)) {
    for (const e of m.goals) {
      if (e.kind === 'ownGoal') continue;
      const k = e.playerId ?? e.player;
      if (!keys.has(k)) continue;
      const row = perMw.get(k) ?? new Map();
      const mw = m.matchweek;
      row.set(mw, (row.get(mw) ?? 0) + 1);
      perMw.set(k, row);
    }
  }
  return {
    rounds: maxMw,
    series: players.map((p) => {
      let s = 0;
      const data = Array.from({ length: maxMw }, (_, i) => (s += perMw.get(p.key)?.get(i + 1) ?? 0));
      return { ...p, data };
    }),
  };
}

/* ───────────────────────── head to head / compare ───────────────────────── */

export function headToHead(matches, a, b) {
  return completed(matches).filter((m) => (m.home.id === a && m.away.id === b) || (m.home.id === b && m.away.id === a));
}

export function commonOpponents(gamesMap, a, b) {
  const ga = gamesMap.get(a) ?? [], gb = gamesMap.get(b) ?? [];
  const opps = new Set(ga.map((g) => g.oppId));
  return [...new Set(gb.map((g) => g.oppId))].filter((o) => opps.has(o) && o !== a && o !== b).map((o) => ({
    oppId: o,
    a: ga.filter((g) => g.oppId === o),
    b: gb.filter((g) => g.oppId === o),
  }));
}

/* ───────────────────────── records ───────────────────────── */

export function records(matches, gamesMap) {
  const ms = completed(matches);
  const total = (m) => m.home.score + m.away.score;
  const margin = (m) => Math.abs(m.home.score - m.away.score);
  const top = (arr, cmp, n = 5) => arr.slice().sort(cmp).slice(0, n);
  const goalEvents = ms.flatMap((m) => m.goals.map((e) => ({ m, e })));
  const winnerPoss = ms
    .filter((m) => m.home.score !== m.away.score && m.home.stats.possession != null)
    .map((m) => {
      const w = m.home.score > m.away.score ? m.home : m.away;
      return { m, w, poss: w.stats.possession };
    });
  const comebacks = ms.filter((m) => {
    if (m.home.score === m.away.score) return false;
    const winner = m.home.score > m.away.score ? m.home.id : m.away.id;
    let d = 0, trailed = false;
    for (const e of m.goals) { d += e.teamId === winner ? 1 : -1; if (d < 0) trailed = true; }
    return trailed;
  });
  const streakBoard = {};
  for (const [key, def] of Object.entries(STREAKS)) {
    streakBoard[key] = [...gamesMap].map(([id, g]) => ({ teamId: id, ...streak(g, def.test) }))
      .sort((a, b) => b.longest - a.longest || b.current - a.current).slice(0, 5);
  }
  return {
    biggestWins: top(ms.filter((m) => margin(m) > 0), (a, b) => margin(b) - margin(a) || total(b) - total(a)),
    highestScoring: top(ms, (a, b) => total(b) - total(a) || margin(a) - margin(b)),
    latestGoals: top(goalEvents.filter((x) => x.e.kind !== 'other'), (a, b) => b.e.key - a.e.key),
    earliestGoals: top(goalEvents, (a, b) => a.e.key - b.e.key),
    mostCards: top(ms.filter((m) => m.cards.length), (a, b) => b.cards.length - a.cards.length),
    biggestCrowds: top(ms.filter((m) => m.attendance), (a, b) => b.attendance - a.attendance),
    smallestCrowds: top(ms.filter((m) => m.attendance), (a, b) => a.attendance - b.attendance),
    winsWithLowPossession: top(winnerPoss, (a, b) => a.poss - b.poss),
    mostShots: top(ms.filter((m) => m.home.stats.shots != null), (a, b) => (b.home.stats.shots + b.away.stats.shots) - (a.home.stats.shots + a.away.stats.shots)),
    comebacks: top(comebacks, (a, b) => margin(b) - margin(a)),
    redCards: ms.filter((m) => m.cards.some((c) => c.kind === 'red')),
    streaks: streakBoard,
  };
}
