// Shapes of the JSON files written by src/nfl_predictor/export/site.py, and their loaders.
import { useQuery } from "@tanstack/react-query";

export interface TeamInfo {
  id: string;
  abbr: string;
  name: string;
  short: string;
  color: string | null;
  alt_color: string | null;
  /** "AFC" or "NFC" */
  conference: string;
  /** "East", "North", "South" or "West" */
  division: string;
}

export interface ForecastNumbers {
  p_home: number;
  home_pts: number;
  away_pts: number;
  margin: number;
  total: number;
  source?: string;
}

export interface GameSummary {
  id: string;
  date: string;
  /** kickoff, UTC ISO */
  tip: string | null;
  state: "pre" | "in" | "post";
  detail: string | null;
  /** 2 regular season, 3 postseason */
  type?: number;
  week?: number | null;
  /** "Week 14", "Wild Card", "Super Bowl" */
  week_label?: string | null;
  home: string;
  away: string;
  home_pts: number | null;
  away_pts: number | null;
  /** Called off (ESPN: final but not completed); no score, never graded. */
  postponed?: boolean;
  neutral: boolean;
  note: string | null;
  lock: "early" | "final" | null;
  /** games/{id}.json exists (every game of this season) */
  has_page?: boolean;
  forecast?: ForecastNumbers;
  /** `correct` is null for a tie */
  grade?: { correct: boolean | null; basis: string; margin_error: number; total_error: number };
}

export interface Step {
  label: string;
  margin: number;
}

/** The quarterback a forecast expects to start (the quarterback layer). */
/** A regular starter the injury report (or the roster) rules out (the injury layer). */
export interface OutLine {
  id: string | null;
  name: string | null;
  /** position group: OL, REC (receivers and tight ends), RB, DL, LB, DB */
  pos: string;
  role: "out";
  /** "Out", "Injured Reserve"... or "Not on the roster" */
  status: string | null;
  /** how regularly he has started for the team lately, 0 to 1 */
  rate: number;
  /** what his absence does to his team's predicted margin, in points */
  value: number;
}

export type PlayerLine = QbLine | OutLine;

export interface QbLine {
  id: string | null;
  name: string | null;
  pos: "QB";
  role: "starter";
  /** his rating: points per game his offense scores with him, against an average quarterback */
  value: number;
  /** fewer career dropbacks than the model counts as experienced (the rating includes a fitted penalty) */
  new: boolean;
  /** set when he isn't the team's quarterback of its last game */
  usual_id?: string;
  usual_name?: string | null;
  usual_status?: string | null;
  /** "out", "doubtful", "injured reserve"... or "not on the roster" */
  reason?: string | null;
}

export interface TeamForecast {
  team_id: string;
  /** points scored per game above an average team */
  off: number;
  /** points kept off the board per game, compared with an average team (higher is better) */
  def: number;
  net: number;
  record: string;
  /** the expected starting quarterback (empty with the quarterback layer off) */
  players?: PlayerLine[];
}

export interface Forecast extends ForecastNumbers {
  game_id: string;
  tip_utc: string;
  week: number | null;
  steps: Step[];
  teams: { home: TeamForecast; away: TeamForecast };
  model_version: string;
}

export interface Benchmarks {
  fpi_home: number | null;
  market_spread_home: number | null;
  market_total: number | null;
  market_provider: string | null;
  ml_home: number | null;
  ml_away: number | null;
}

export interface Lock extends ForecastNumbers {
  game_id: string;
  basis: "early" | "final";
  locked_at: string;
  tip_utc: string;
  steps: Step[];
  benchmarks: Benchmarks;
  model_version: string;
  /** the expected starting quarterbacks and the starters ruled out when it locked */
  players?: { home: PlayerLine[]; away: PlayerLine[] };
}

export interface Injury {
  /** ESPN athlete id */
  id?: string | null;
  name: string | null;
  pos?: string | null;
  status: string | null;
  injury: string | null;
  return_date: string | null;
  comment: string | null;
  updated: string | null;
}

export interface GameDetail extends GameSummary {
  venue: string | null;
  venue_city?: string | null;
  /** season record as of the latest export ("9-4", "9-4-1") */
  records?: { home: string; away: string };
  current: Forecast | null;
  locks: { early?: Lock; final?: Lock };
  teams: { home: TeamInfo; away: TeamInfo };
  injuries: { home: Injury[]; away: Injury[] };
}

export interface WeekInfo {
  season_type: number;
  week: number;
  label: string;
  /** ESPN's week, US Eastern dates */
  start: string;
  end: string;
  /** the dates in it with games */
  dates: string[];
}

export interface DaysIndex {
  season: number;
  today: string;
  days: { date: string; games: number | null; week?: number | null; type?: number }[];
  weeks?: WeekInfo[];
  /** the week now on (or the next one) */
  current_week?: { season_type: number; week: number } | null;
}

export interface WeekFile extends WeekInfo {
  games: GameSummary[];
}

export interface RatingRow {
  rank: number;
  abbr: string;
  name: string;
  net: number;
  off: number;
  def: number;
  record: string;
  win_share: number | null;
  conference: string;
  division: string;
}

export interface RosterRow {
  id: string;
  name: string;
  pos: string | null;
  jersey: string | null;
  /** offense, defense, specialTeam, injuredReserveOrOut, suspended, practiceSquad */
  unit: string | null;
  age: number | null;
  height: string | null;
  weight: string | null;
  experience: number | null;
  college: string | null;
  status: string | null;
  injury: string | null;
}

export interface TeamFile {
  team: TeamInfo;
  rank: number;
  rating: RatingRow;
  history: { date: string; net: number }[];
  roster: RosterRow[];
  injuries: Injury[];
  schedule: GameSummary[];
}

export interface StandingRow {
  abbr: string;
  name: string;
  wins: string;
  losses: string;
  ties: string | null;
  pct: string | null;
  seed: string | null;
  streak: string | null;
  home: string | null;
  road: string | null;
  div: string | null;
  conf: string | null;
  pf: string | null;
  pa: string | null;
  diff: string | null;
  clincher?: string | null;
  /** last five results, oldest first (a past season: its last five regular-season games) */
  form?: FormGame[];
  next?: NextGame | null;
  /** past seasons: how far the team went ("Won Super Bowl", "Lost Wild Card"); absent = missed the playoffs */
  playoffs?: string;
}

export interface Division {
  name: string;
  teams: StandingRow[];
}

export interface Standings {
  conferences: { name: string; abbr?: string; divisions: Division[] }[];
}

export interface FormGame {
  id: string;
  date: string;
  opp: string;
  home: boolean;
  result: "W" | "L" | "T";
  /** this team's points first: "27-20" */
  score: string;
  has_page: boolean;
}

export interface NextGame {
  id: string;
  date: string;
  tip: string | null;
  state: "pre" | "in" | "post";
  opp: string;
  home: boolean;
  /** this team's chance to win, from the latest forecast or lock */
  p_win: number | null;
  has_page: boolean;
}

export interface Metrics {
  n: number;
  accuracy: number | null;
  brier?: number | null;
  log_loss?: number | null;
  margin_mae?: number;
  total_mae?: number;
}

export interface CalibrationBin {
  lo: number;
  hi: number;
  n: number;
  predicted: number;
  actual: number;
}

export interface TrackSummary {
  n: number;
  final_locks?: number;
  missed_final_locks?: number;
  model?: Metrics;
  always_home?: Metrics;
  head_to_head?: Record<string, { benchmark: Metrics; model: Metrics }>;
  calibration?: CalibrationBin[];
  weekly?: { week: string; n: number; accuracy: number; brier: number }[];
}

export interface GradedGame {
  game_id: string;
  date: string;
  basis: string;
  locked_at: string;
  home: string;
  away: string;
  p_home: number;
  pred_home_pts: number;
  pred_away_pts: number;
  home_pts: number;
  away_pts: number;
  /** null for a tie */
  correct: boolean | null;
  tie?: boolean;
  fpi_home: number | null;
  market_p_home: number | null;
}

export interface BacktestSummary {
  holdout_season: string;
  tune_seasons: string[];
  games: number;
  variants: Record<string, Partial<Metrics>>;
  better_record_accuracy?: number;
  comparisons: Record<string, { mean_diff: number; lo: number; hi: number }>;
  sigma?: number;
  home_field?: number;
  caveat: string;
}

export interface Meta {
  season: number;
  season_label: string;
  today: string;
  model_version: string;
  sigma: number;
  half_life_days: number | null;
  season_carry: number;
  home_field: number;
  /** the quarterback layer; null when it's off */
  quarterbacks?: {
    /** fewer career dropbacks than this: an inexperienced quarterback */
    new_drops: number;
    /** the fitted points a game an inexperienced quarterback costs (negative) */
    new_qb: number;
    /** each team's quarterback of its last game, best rating first */
    starters: { team: string; id: string; name: string | null; value: number; new: boolean }[];
  } | null;
  /** the injury layer; null when it's off */
  injuries?: {
    /** how much a start rate moves toward each game's start (or absence) */
    alpha: number;
    /** one coefficient for the offense and one for the defense, not one per position group */
    pooled: boolean;
    /** points per fully missing starter, by group: for offensive groups on the team's own score
     * (negative = scores less), for defensive groups on the opponent's (positive = allows more) */
    coefs: Record<string, number>;
  } | null;
  lock_windows: { early_hours: number; final_start_min: number; final_end_min: number };
  ratings_as_of: string | null;
  backtest: BacktestSummary | null;
  teams: TeamInfo[];
  generated_at: string;
  content_hash: string;
}

const DATA = `${import.meta.env.BASE_URL}data/`;

export class NotFound extends Error {}

export async function fetchData<T>(path: string): Promise<T> {
  const res = await fetch(DATA + path, { cache: "no-cache" });
  if (res.status === 404) throw new NotFound(path);
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  // GitHub Pages answers a missing file with 404; dev servers answer with the app page instead
  if ((res.headers.get("content-type") ?? "").includes("text/html")) throw new NotFound(path);
  return (await res.json()) as T;
}

const FIVE_MIN = 5 * 60 * 1000;

function useData<T>(path: string | null) {
  return useQuery({
    queryKey: ["data", path],
    queryFn: () => fetchData<T>(path as string),
    enabled: path !== null,
    staleTime: FIVE_MIN,
    retry: (count, err) => !(err instanceof NotFound) && count < 2,
  });
}

export const useMeta = () => useData<Meta>("meta.json");
export const useDaysIndex = () => useData<DaysIndex>("days/index.json");
export const useDay = (date: string | null) => useData<{ date: string; games: GameSummary[] }>(date ? `days/${date}.json` : null);
export const useWeek = (key: { season_type: number; week: number } | null) =>
  useData<WeekFile>(key ? `weeks/${key.season_type}-${key.week}.json` : null);
export const useGame = (id: string) => useData<GameDetail>(`games/${id}.json`);
export const useTeam = (abbr: string) => useData<TeamFile>(`teams/${abbr}.json`);
export const useRatings = () => useData<{ as_of: string | null; home_field: number; league_pts: number; teams: RatingRow[] }>("ratings.json");
export const useStandings = () => useData<Standings>("standings.json");
export const useTrackRecord = () => useData<{ summary: TrackSummary; games: GradedGame[] }>("track-record.json");

export interface SeasonInfo {
  /** the year the season starts: 2025 runs to the Super Bowl in February 2026 */
  season: number;
  label: string;
  /** first and last game dates on file */
  first: string;
  last: string;
}

/** A finished season's game: regular season (type 2) or postseason (3). */
export interface PastGame {
  id: string;
  date: string;
  tip?: string | null;
  type: number;
  week?: number | null;
  week_label?: string | null;
  away: string;
  home: string;
  away_pts: number | null;
  home_pts: number | null;
  /** overtime periods */
  ot: number;
  note: string | null;
}

export const useSeasons = () => useData<{ current: number; seasons: SeasonInfo[] }>("seasons/index.json");
export const usePastGames = (season: number | null) => useData<{ season: number; games: PastGame[] }>(season ? `seasons/${season}/games.json` : null);
export const usePastStandings = (season: number | null) => useData<Standings>(season ? `seasons/${season}/standings.json` : null);

// --- players (export/players.py) ---------------------------------------------------------

/** A player's numbers over a season (or one game, in a log line); a stat that is zero is left out. */
export interface Totals {
  gp?: number;
  pass_cmp?: number; pass_att?: number; pass_yds?: number; pass_td?: number; pass_int?: number; sacked?: number; sack_yds?: number;
  rush_att?: number; rush_yds?: number; rush_td?: number; rush_long?: number;
  rec?: number; targets?: number; rec_yds?: number; rec_td?: number; rec_long?: number;
  fumbles?: number; fumbles_lost?: number;
  tackles?: number; solo?: number; sacks?: number; tfl?: number; pd?: number; qb_hits?: number; def_td?: number;
  ints?: number; int_yds?: number;
  fgm?: number; fga?: number; fg_long?: number; xpm?: number; xpa?: number; kick_pts?: number;
  punts?: number; punt_yds?: number;
  /** one game only: ESPN's passer rating and QBR */
  rating?: number; qbr?: number;
}

export interface PlayerRow extends Totals {
  id: string;
  name: string | null;
  /** current team (this season), else the last team he played for that season */
  team: string | null;
  /** every team he played for that season, in order, when more than one */
  teams?: string[];
  pos: string | null;
  gp: number;
  /** today's injury report (this season's list only) */
  status?: string;
}

export interface PlayersFile {
  season: number;
  season_label: string;
  /** regular-season games each team has finished: the base of the rate-stat minimums */
  team_games: Record<string, number>;
  players: PlayerRow[];
  post: PlayerRow[];
  /** this season's file only: every player with a page */
  page_ids?: string[];
}

export interface SeasonLine extends Totals {
  season: number;
  label: string;
  teams: string[];
  gp: number;
}

export interface LogLine extends Totals {
  /** game id */
  id: string;
  date: string;
  /** 2 regular season, 3 postseason */
  type: number;
  /** "Week 14", "Wild Card" */
  week: string | null;
  team: string;
  opp: string;
  home: boolean;
  result: "W" | "L" | "T" | null;
  score: string | null;
}

export interface PlayerFile {
  id: string;
  name: string;
  pos: string | null;
  team: string | null;
  on_roster: boolean;
  jersey: string | null;
  age: number | null;
  height: string | null;
  weight: string | null;
  experience: number | null;
  college: string | null;
  headshot: boolean;
  injury: { status: string | null; injury: string | null; return_date: string | null; comment: string | null } | null;
  season: number;
  season_label: string;
  seasons: SeasonLine[];
  post: SeasonLine[];
  /** this season's games, newest first */
  log: LogLine[];
  /** earlier seasons' games, newest season first */
  past_logs: { season: number; label: string; games: LogLine[] }[];
}

export const usePlayers = () => useData<PlayersFile>("players.json");
export const usePastPlayers = (season: number | null) => useData<PlayersFile>(season ? `seasons/${season}/players.json` : null);
export const usePlayer = (id: string) => useData<PlayerFile>(`players/${id}.json`);
