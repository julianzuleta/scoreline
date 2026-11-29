// Spanish dictionary: every area's file merged into one lookup. Add new areas here.
import common from './common.js';
import shell from './shell.js';
import overview from './overview.js';
import records from './records.js';
import team from './team.js';
import teams from './teams.js';
import compare from './compare.js';
import matches from './matches.js';
import players from './players.js';
import grid from './grid.js';

export const MODULES = { common, shell, overview, records, team, teams, compare, matches, players, grid };
export default Object.assign(Object.create(null), ...Object.values(MODULES));
