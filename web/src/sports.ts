/** The sibling forecasters, for the sport switcher in the top bar. The links are absolute, so
 * they work from a local dev server too. When a new sport's site goes live, add it here (and on
 * the hub page, https://keepas3.github.io/). */
export const HUB_URL = "https://keepas3.github.io/";
export const HUB_NAME = "My Hub";

export const THIS_SPORT = "nfl";

export const SPORTS: { key: string; label: string; name: string; url: string }[] = [
  { key: "nba", label: "NBA", name: "NBA Forecaster", url: "https://keepas3.github.io/NBA-Predictor/" },
  { key: "nfl", label: "NFL", name: "NFL Forecaster", url: "https://keepas3.github.io/NFL-Predictor/" },
  { key: "mlb", label: "MLB", name: "MLB Forecaster", url: "https://keepas3.github.io/MLB-Predictor/" },
];
