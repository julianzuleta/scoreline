// Spanish translations — the app shell: top bar, status line, banners, command palette, date/season/league bar,
// the match drawer, and the static text in index.html. Shared terms live in common.js (see GLOSSARY.md).
export default {
  // index.html (static text, aria-labels, tooltips)
  'Football dashboard': 'Panel de fútbol',
  'Scoreline home': 'Inicio de Scoreline',
  'Sections': 'Secciones',
  'Search teams and matches': 'Buscar equipos y partidos',
  'Refresh data': 'Actualizar datos',
  'Toggle light / dark theme': 'Cambiar entre tema claro y oscuro',
  'Toggle theme': 'Cambiar tema',
  'Language': 'Idioma',
  'Data: ESPN public scoreboard API (unofficial) · Charts: Apache ECharts · Team crests © their clubs, loaded from ESPN\'s CDN.':
    'Datos: API pública de marcadores de ESPN (no oficial) · Gráficos: Apache ECharts · Escudos © de sus clubes, cargados desde el CDN de ESPN.',
  'Not affiliated with any league, club or ESPN.': 'Sin afiliación con ninguna liga, club ni con ESPN.',
  'Every match and team stat from the Premier League, La Liga, Bundesliga, Serie A, Ligue 1, the Argentine Liga Profesional, MLS, Liga MX and the Colombian Primera A, season by season: interactive tables, charts and match breakdowns.':
    'Todos los partidos y estadísticas de equipo de la Premier League, LaLiga, la Bundesliga, la Serie A, la Ligue 1, la Liga Profesional argentina, la MLS, la Liga MX y la Primera A colombiana, temporada por temporada: tablas y gráficos interactivos y el detalle de cada partido.',

  // navigation (ROUTES labels in main.js)
  'Overview': 'Resumen', 'Teams': 'Equipos', 'Team': 'Equipo', 'Matches': 'Partidos', 'Compare': 'Comparar',
  'Players': 'Jugadores', 'Records': 'Récords', // ('Results grid' is in grid.js)

  // landing page (views/home.js)
  'Leagues': 'Ligas', 'Choose a league': 'Elige una liga',
  'Every match and team stat, season by season. Pick a competition to dive in.': 'Todos los partidos y estadísticas de equipo, temporada por temporada. Elige una competición para empezar.',
  '{n} club': '{n} equipo', '{label} season': 'temporada {label}', // ('{n} clubs' is in overview.js)
  'England': 'Inglaterra', 'Spain': 'España', 'Germany': 'Alemania', 'Italy': 'Italia', 'France': 'Francia', 'Argentina': 'Argentina',
  'United States': 'Estados Unidos', 'Mexico': 'México', 'Colombia': 'Colombia',

  // banners and empty/error pages
  'ESPN returned no matches for {league} {season} yet.': 'ESPN aún no devolvió partidos para {league} {season}.',
  '{n} matchday failed to load': 'No se pudo cargar {n} jornada', '{n} matchdays failed to load': 'No se pudieron cargar {n} jornadas',
  'Standings may be incomplete until they load.': 'La tabla de posiciones puede estar incompleta hasta que se carguen.',
  'Retry': 'Reintentar', 'Try again': 'Intentar de nuevo', 'Reload': 'Recargar',
  'Couldn’t load {label}': 'No se pudo cargar {label}',
  'Check the .fixtures/ files.': 'Revisa los archivos de .fixtures/.',
  'ESPN’s API may be unreachable or blocking this origin.': 'Es posible que la API de ESPN no esté disponible o esté bloqueando este origen.',
  'No data yet': 'Aún no hay datos',
  'Once the data source responds, every match and team stat will appear here.': 'Cuando la fuente de datos responda, aquí aparecerán todos los partidos y estadísticas de equipo.',
  'No matches in this date range': 'No hay partidos en este rango de fechas',
  '{range} doesn’t contain any league-phase matches in the {name}. Pick another range or tournament, or show the whole tournament.':
    '{range}: no hay partidos de la fase de liga en {name}. Elige otro rango o torneo, o muestra todo el torneo.',
  '{range} doesn’t contain any matches in {season}. Pick another range, or show the whole season.':
    '{range}: no hay partidos en {season}. Elige otro rango o muestra toda la temporada.',
  'Show the whole season': 'Mostrar toda la temporada',
  'No matches yet': 'Todavía no hay partidos',
  'The {name} hasn’t started, so there is nothing to show yet. Pick another tournament.': '{name} todavía no comenzó, así que aún no hay nada que mostrar. Elige otro torneo.',
  'There are no matches in {season} yet.': 'Todavía no hay partidos en {season}.',
  'Something went wrong rendering this page': 'Algo salió mal al mostrar esta página',
  'Back to overview': 'Volver al resumen',
  'Charts couldn’t load': 'No se pudieron cargar los gráficos',
  'ECharts didn’t load from the CDN, so every chart shows its table view instead.': 'ECharts no se cargó desde el CDN, así que cada gráfico muestra su vista de tabla.',

  // command palette
  'Search': 'Buscar', 'Search teams, matches, pages…': 'Buscar equipos, partidos, secciones…', 'No results': 'Sin resultados',
  'Page': 'Sección', 'League': 'Liga', 'switch league': 'cambiar de liga', 'Switch to {name}': 'Cambiar a {name}',

  // league / season / date bar (scopebar.js)
  'Season': 'Temporada', 'Tournament': 'Torneo', 'Dates': 'Fechas', 'Searching earlier seasons…': 'Buscando temporadas anteriores…',
  'match': 'partido', 'matches': 'partidos', 'of {total}': 'de {total}',
  '{n} playoff match': '{n} partido de fase final', '{n} playoff matches': '{n} partidos de fase final',
  'Date range': 'Rango de fechas', 'By month': 'Por mes', 'Custom range': 'Rango personalizado',
  'From': 'Desde', 'To': 'Hasta', 'From date': 'Fecha de inicio', 'To date': 'Fecha de fin',
  'Leave one end empty for an open range.': 'Deja un extremo vacío para un rango abierto.',
  'Pick at least one date.': 'Elige al menos una fecha.', 'Apply': 'Aplicar', 'Reset dates': 'Restablecer fechas',

  // match drawer (drawer.js)
  '{home} v {away}': '{home} vs. {away}', 'Match': 'Partido', 'Close match details': 'Cerrar detalles del partido',
  'That match isn’t in the loaded data.': 'Ese partido no está en los datos cargados.',
  'Unknown': 'Desconocido', '(pen)': '(pen.)', 'FT': 'FIN', 'HT': 'ET',
  'Kick-off': 'Inicio', 'Not reported': 'No informado',
  '{y} yellow · {r} red': '{y} amarillas · {r} rojas', '{n} ({p} pen)': '{n} ({p} de penal)',
  'Match report': 'Crónica del partido', 'Loading lineups and extra stats…': 'Cargando alineaciones y estadísticas adicionales…',
  'Match timeline': 'Cronología del partido', 'Goals and cards by minute. Home on top, away below.': 'Goles y tarjetas por minuto. Local arriba, visitante abajo.',
  'Min': 'Min', 'Event': 'Evento', 'Goal': 'Gol', 'Penalty': 'Penal', 'penalty': 'penal', 'Own goal': 'Autogol', 'own goal': 'autogol', 'header': 'de cabeza',
  'Yellow card': 'Tarjeta amarilla', 'Red card': 'Tarjeta roja',
  'Capacity': 'Capacidad', 'Referee': 'Árbitro', 'Fouls': 'Faltas', 'Shot assists': 'Pases clave',
  'Team stats': 'Estadísticas de equipo', 'No team stats reported for this match.': 'No se reportaron estadísticas de equipo para este partido.',
  'Lineups and extra stats aren’t available for this match right now.': 'Las alineaciones y estadísticas adicionales no están disponibles para este partido por ahora.',
  'More stats': 'Más estadísticas', 'Lineups': 'Alineaciones', 'Substitutes': 'Suplentes', 'Substituted off': 'Salió', 'Came on': 'Ingresó',
  'No lineups or extra stats were published for this match.': 'No se publicaron alineaciones ni estadísticas adicionales para este partido.',
  // lineup positions (ESPN's codes → Spanish abbreviations; see positionLabel in i18n.js). A trailing -L / -R becomes -I / -D.
  'position:G': 'ARQ', 'position:D': 'DEF', 'position:M': 'MED', 'position:F': 'DEL',
  'position:CD': 'DFC', 'position:SW': 'LIB', 'position:LB': 'LI', 'position:RB': 'LD', 'position:LWB': 'CAI', 'position:RWB': 'CAD',
  'position:DM': 'MCD', 'position:CM': 'MC', 'position:AM': 'MO', 'position:LM': 'MI', 'position:RM': 'MD',
  'position:LW': 'EI', 'position:RW': 'ED', 'position:LF': 'DI', 'position:RF': 'DD', 'position:CF': 'DC', 'position:SS': 'SD', 'position:SUB': 'SUP',
  'position:-L': 'I', 'position:-R': 'D',
  // ESPN stat names shown in the drawer's "More stats"
  'Passes': 'Pases', 'Accurate passes': 'Pases precisos', 'Pass accuracy': 'Precisión de pases', 'Tackles': 'Entradas', 'Tackles won': 'Entradas ganadas',
  'Interceptions': 'Intercepciones', 'Saves': 'Atajadas', 'Offsides': 'Fuera de juego', 'Blocked shots': 'Tiros bloqueados', 'Clearances': 'Despejes',
  'Crosses': 'Centros', 'Accurate crosses': 'Centros precisos', 'Long balls': 'Pases largos', 'Accurate long balls': 'Pases largos precisos',
  'Penalties scored': 'Penales convertidos',
};
