// Seasons made of tournaments (Argentina's Apertura / Clausura): which stage a match belongs to, which matches
// feed a league table, and which zone (group) each club is in. Pure functions (no DOM, no network).
//
// ESPN describes a season in the standings payload as `seasons[].types[]`: every stage with its dates and a
// `hasStandings` flag (true = a league-phase tournament with a table, false = a knockout round). Matches carry the
// stage as `event.season.slug`, which is the slugified stage name ("Clausura - Round of 16" → "clausura---round-of-16").

import { labelFromDisplayName } from './leagues.js';

/** "Clausura - Round of 16" → "clausura---round-of-16" (accents dropped, every other character becomes "-"). */
export const slugify = (name) => String(name ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '-');

const ms = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? t : null; };

/**
 * The season entry for `year` in a standings payload, with its stages grouped into tournaments.
 *  - a *tournament* is a stage with a table; the knockout stages that follow it (until the next table stage) are its playoffs
 * @returns {{year:number, label:string, startDate:string, endDate:string, stages:any[], tournaments:{id:string,name:string,tableStageId:string,playoffStageIds:string[]}[]}|null}
 */
export function seasonStages(standings, year) {
  const s = (standings?.seasons ?? []).find((x) => Number(x.year) === Number(year));
  if (!s) return null;
  const stages = (s.types ?? []).map((t) => ({
    id: String(t.id), name: t.name, slug: slugify(t.name), start: ms(t.startDate), end: ms(t.endDate), table: !!t.hasStandings,
  }));
  const tournaments = [];
  for (const st of stages) {
    if (st.table) tournaments.push({ id: st.id, name: st.name, tableStageId: st.id, playoffStageIds: [] });
    else if (tournaments.length) tournaments.at(-1).playoffStageIds.push(st.id); // belongs to the table stage before it
  }
  return { year: Number(s.year), label: labelFromDisplayName(s.displayName, String(s.year)), startDate: s.startDate, endDate: s.endDate, stages, tournaments };
}

/** Every season listed in a standings payload, newest first: [{year, label, startDate, endDate, stages, tournaments}] */
export function seasonList(standings) {
  return (standings?.seasons ?? []).map((s) => seasonStages(standings, s.year)).filter(Boolean).sort((a, b) => b.year - a.year);
}

/**
 * Which stage a match was played in. Matches name their stage in `season.slug`; if that doesn't match a known stage
 * we fall back to the date: the stage whose dates contain the kick-off (preferring a table stage), else the latest one before it.
 * @returns {{stage:any, tournamentId:string|null, knockout:boolean}}
 */
export function classifyMatch(match, season) {
  const none = { stage: null, tournamentId: null, knockout: false };
  if (!season?.stages?.length) return none;
  const bySlug = match.stageSlug && season.stages.find((s) => s.slug === match.stageSlug);
  let stage = bySlug || null;
  if (!stage) {
    const t = match.ts;
    const within = season.stages.filter((s) => s.start != null && s.end != null && t >= s.start && t < s.end);
    stage = within.find((s) => s.table) ?? within.sort((a, b) => b.start - a.start)[0] ?? null;
    if (!stage) stage = season.stages.filter((s) => s.start != null && s.start <= t).sort((a, b) => b.start - a.start)[0] ?? season.stages[0];
  }
  const tournament = stage.table ? season.tournaments.find((x) => x.tableStageId === stage.id) : season.tournaments.find((x) => x.playoffStageIds.includes(stage.id));
  return { stage, tournamentId: tournament?.id ?? null, knockout: !stage.table };
}

/** The tournament to show by default: the latest one that has started (so during the Clausura, the Clausura), else the first. */
export function defaultTournament(season, now = Date.now()) {
  if (!season?.tournaments?.length) return null;
  const started = season.tournaments.filter((t) => {
    const st = season.stages.find((s) => s.id === t.tableStageId);
    return st?.start == null || st.start <= now;
  });
  return (started.at(-1) ?? season.tournaments[0]).id;
}

/**
 * Zones from a standings payload: [{id, name, teamIds}] plus the tournament it describes.
 * `typeId` is ESPN's `seasonType` on the tables, which lets us refuse a payload for a different tournament than we asked for.
 */
export function groupsFromStandings(standings) {
  const kids = standings?.children ?? [];
  const groups = kids.map((k) => ({
    id: String(k.id ?? k.name), name: k.name ?? k.abbreviation ?? 'Group',
    teamIds: (k.standings?.entries ?? []).map((e) => String(e.team?.id)).filter(Boolean),
  })).filter((g) => g.teamIds.length);
  const typeId = kids[0]?.standings?.seasonType != null ? String(kids[0].standings.seasonType) : null;
  return { typeId, season: kids[0]?.standings?.season ?? standings?.season?.year ?? null, groups };
}

/** A tournament's name tidied for a menu: "Torneo Clausura" → "Clausura". */
export const tournamentLabel = (name) => String(name ?? '').replace(/^Torneo\s+/i, '');
