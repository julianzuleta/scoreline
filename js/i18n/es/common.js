// Spanish translations — shared terms used across areas (see GLOSSARY.md). Other areas reuse these keys exactly.
export default {
  // result letters and words
  'W': 'G', 'D': 'E', 'L': 'P',
  'Win': 'Victoria', 'Draw': 'Empate', 'Loss': 'Derrota',
  'Form: {results}': 'Forma: {results}',

  // generic
  'Nothing to show yet.': 'Todavía no hay nada que mostrar.',

  // names from ESPN that follow a pattern (see stageLabel / groupLabel in i18n.js)
  'Round of 16': 'Octavos de final', 'Quarterfinals': 'Cuartos de final', 'Semifinals': 'Semifinales',
  'Playoffs': 'Fase final', 'Group Stage': 'Fase de grupos', 'Zone': 'Zona', 'Group': 'Grupo',
  'Eastern Conference': 'Conferencia Este', 'Western Conference': 'Conferencia Oeste', 'Conference Semifinals': 'Semifinales de conferencia', 'Conference Finals': 'Finales de conferencia',
  'MLS Cup': 'Copa MLS', 'Wild Card': 'Comodín', 'Round One': 'Primera ronda', 'Regular Season': 'Temporada regular', 'Play-in': 'Repechaje',

  // tables
  'No matching rows.': 'No hay filas que coincidan.', 'Search…': 'Buscar…', 'Search table': 'Buscar en la tabla',
  'Showing {shown} of {total}': 'Mostrando {shown} de {total}', 'Show more': 'Ver más',

  // pin bar
  'Highlight teams': 'Resaltar equipos', 'Pick up to 8 teams to compare against the field.': 'Elige hasta 8 equipos para compararlos con el resto.',
  'Add a team to highlight': 'Agregar un equipo para resaltar', 'Max {n} teams': 'Máx. {n} equipos', '＋ Add team': '＋ Agregar equipo',
  'Remove {name}': 'Quitar a {name}', 'Clear': 'Limpiar',

  // chart card
  'View': 'Vista', 'Chart': 'Gráfico', 'Table': 'Tabla', 'Charts need ECharts, which could not be loaded.': 'Los gráficos necesitan ECharts, que no se pudo cargar.',

  // date ranges (scope.js)
  'Whole season': 'Toda la temporada', 'Last 7 days': 'Últimos 7 días', 'Last 30 days': 'Últimos 30 días', 'Last 60 days': 'Últimos 60 días', 'Last 90 days': 'Últimos 90 días',
  'Start': 'Inicio', 'End': 'Fin',

  // data coverage badge (scope.js)
  'Full stats': 'Estadísticas completas', 'Partial stats': 'Estadísticas parciales', 'Scores only': 'Solo resultados', 'No finished matches': 'Sin partidos terminados',
  'Scores, team stats (possession, shots…) and timed goal & card events.': 'Resultados, estadísticas de equipo (posesión, tiros…) y goles y tarjetas con minuto.',
  'Scores plus some team stats or goal/card events. Some charts will be sparse or empty.': 'Resultados y algunas estadísticas de equipo o de goles y tarjetas. Algunos gráficos estarán incompletos o vacíos.',
  'Results and scores only. Stat- and event-based charts will be empty.': 'Solo resultados y marcadores. Los gráficos de estadísticas y eventos estarán vacíos.',
  'No finished matches were found in the sample.': 'No se encontraron partidos terminados en la muestra.',
  'scores only': 'solo resultados', 'no team stats': 'sin estadísticas de equipo', 'no goal/card events': 'sin goles ni tarjetas', 'some matches incomplete': 'algunos partidos incompletos',
  '{n} finished matches · team stats on {s} · goal/card events on {e}': '{n} partidos terminados · estadísticas de equipo en {s} · goles y tarjetas en {e}',

  // table bands (leagues.js)
  'Top {n}': 'Primeros {n}', 'Top {n} · {label}': 'Primeros {n} · {label}', 'Bottom {n}': 'Últimos {n}',
  '{place} (play-off)': '{place} (promoción)', 'Knockout places': 'Clasifican a la fase final', 'Playoff places': 'Clasifican a los playoffs', 'Liguilla': 'Liguilla',

  // team profile metrics and streaks (stats.js) — shown through t(label)
  'Goals scored': 'Goles a favor', 'Goals conceded': 'Goles en contra', 'Shots': 'Tiros', 'Shots on target': 'Tiros al arco', 'Possession': 'Posesión',
  'Conversion': 'Conversión', 'Shots faced': 'Tiros recibidos', 'Corners': 'Tiros de esquina', 'Discipline': 'Disciplina', '{v} cards/g': '{v} tarjetas/partido',
  'Winning run': 'Racha ganadora', 'Unbeaten run': 'Racha invicta', 'Losing run': 'Racha perdedora', 'Winless run': 'Racha sin ganar',
  'Clean sheets': 'Vallas invictas', 'Games scoring': 'Partidos marcando',

  // "the period being shown" (state.js period())
  'this season': 'esta temporada', 'the {label} season': 'la temporada {label}', 'the {name}': 'el torneo {name}', 'this date range': 'este rango de fechas',
};
