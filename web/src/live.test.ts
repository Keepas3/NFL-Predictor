import { describe, expect, it } from "vitest";
import { elapsedSeconds, mergeLive, parseScoreboard, parseSummary, pollInterval } from "./live";
import { dayLabel, etDate, minus, niceTicks, parseStreak, recordText, sameWord, shiftDate, signed, spreadLabel, weekdayOrDate, winPct } from "./format";
import type { GameSummary } from "./api";

const scoreboard = {
  events: [
    {
      id: "1",
      competitions: [
        {
          status: { period: 3, type: { state: "in", shortDetail: "7:12 - 3rd" } },
          competitors: [
            { homeAway: "home", score: "70", team: { abbreviation: "KC" } },
            { homeAway: "away", score: "64", team: { abbreviation: "LAR" } },
          ],
        },
      ],
    },
    {
      id: "2",
      competitions: [
        {
          status: { type: { state: "pre", shortDetail: "7:30 PM" } },
          competitors: [
            { homeAway: "home", score: "0", team: { abbreviation: "CHI" } },
            { homeAway: "away", score: "0", team: { abbreviation: "GB" } },
          ],
        },
      ],
    },
  ],
};

const game = (over: Partial<GameSummary>): GameSummary => ({
  id: "1", date: "2026-12-03", tip: "2026-12-04T00:30:00+00:00", state: "pre", detail: null, home: "KC", away: "LAR",
  home_pts: null, away_pts: null, neutral: false, note: null, lock: null, ...over,
});

describe("ESPN scoreboard", () => {
  it("parses live and upcoming games", () => {
    const live = parseScoreboard(scoreboard);
    expect(live.get("1")).toMatchObject({ state: "in", homeScore: 70, awayScore: 64, home: "KC", detail: "7:12 - 3rd" });
    expect(live.get("2")).toMatchObject({ state: "pre", homeScore: null });
  });

  it("merges live scores over exported data", () => {
    const merged = mergeLive(game({}), parseScoreboard(scoreboard).get("1"));
    expect(merged).toMatchObject({ state: "in", home_pts: 70, away_pts: 64, detail: "7:12 - 3rd" });
    expect(mergeLive(game({}), undefined).state).toBe("pre");
  });
});

describe("postponed games", () => {
  const data = {
    events: [{
      id: "9",
      competitions: [{
        status: { type: { state: "post", completed: false, shortDetail: "Postponed" } },
        competitors: [
          { homeAway: "home", score: "0", team: { abbreviation: "DAL" } },
          { homeAway: "away", score: "0", team: { abbreviation: "NYG" } },
        ],
      }],
    }],
  };
  it("carry no 0-0 score", () => {
    const live = parseScoreboard(data).get("9")!;
    expect(live.postponed).toBe(true);
    expect(live.homeScore).toBeNull();
    const merged = mergeLive(game({ id: "9", home_pts: 0, away_pts: 0 }), live);
    expect(merged.postponed).toBe(true);
    expect(merged.home_pts).toBeNull();
    expect(merged.away_pts).toBeNull();
  });
  it("stop the near-kickoff polling once kickoff is hours past", () => {
    const tip = Date.parse("2026-12-04T00:30:00Z");
    expect(pollInterval([game({})], undefined, tip + 60 * 60_000)).toBe(60_000);
    expect(pollInterval([game({})], undefined, tip + 5 * 60 * 60_000)).toBe(false);
  });
});

describe("polling", () => {
  const tip = Date.parse("2026-12-04T00:30:00Z");
  it("is fast while a game is live", () => {
    expect(pollInterval([game({ state: "in" })], undefined, tip)).toBe(15_000);
    expect(pollInterval([game({})], parseScoreboard(scoreboard), tip - 3 * 3600_000)).toBe(15_000);
  });
  it("is slow near kickoff and off otherwise", () => {
    expect(pollInterval([game({})], undefined, tip - 20 * 60_000)).toBe(60_000);
    expect(pollInterval([game({})], undefined, tip - 3 * 3600_000)).toBe(false);
    expect(pollInterval([game({ state: "post" })], undefined, tip)).toBe(false);
  });
});

describe("summary box score", () => {
  it("parses quarters, team stats and each box-score group", () => {
    const box = parseSummary({
      header: { competitions: [{ status: { type: { state: "post", shortDetail: "Final" } }, competitors: [
        { id: "12", homeAway: "home", linescores: [{ displayValue: "7" }, { displayValue: "10" }, { displayValue: "0" }, { displayValue: "7" }] },
        { id: "14", homeAway: "away", linescores: [{ displayValue: "0" }, { displayValue: "3" }, { displayValue: "7" }, { displayValue: "0" }] },
      ] }] },
      boxscore: {
        teams: [{ team: { id: "12", abbreviation: "KC" }, statistics: [
          { name: "totalYards", label: "Total Yards", displayValue: "399" },
          { name: "interceptions", displayValue: "2" },
          { name: "interceptions", displayValue: "9" },
        ] }],
        players: [{ team: { id: "12" }, statistics: [
          { name: "passing", labels: ["C/ATT", "YDS", "TD"], totals: ["28/43", "315", "0"],
            athletes: [{ athlete: { id: "3139477", displayName: "Patrick Mahomes" }, stats: ["28/43", "315", "0"] }] },
          { name: "rushing", labels: ["CAR", "YDS"], athletes: [{ athlete: { displayName: "Isiah Pacheco" }, stats: ["15", "62"] }] },
        ] }],
      },
    });
    expect(box?.linescores.home).toEqual([7, 10, 0, 7]);
    expect(box?.teams.home.abbr).toBe("KC");
    expect(box?.teams.home.stats.totalYards).toBe("399");
    expect(box?.teams.home.stats.interceptions).toBe("2"); // ESPN lists it twice: the first wins
    expect(box?.teams.home.groups.map((g) => g.name)).toEqual(["passing", "rushing"]);
    expect(box?.teams.home.groups[0].players[0].stats["C/ATT"]).toBe("28/43");
    expect(box?.teams.home.groups[0].totals).toEqual(["28/43", "315", "0"]);
    expect(box?.teams.away.groups).toEqual([]);
  });

  it("places ESPN's win chances on a game clock", () => {
    expect(elapsedSeconds(1, "15:00")).toBe(0);
    expect(elapsedSeconds(2, "5:12")).toBe(900 + 900 - 312);
    expect(elapsedSeconds(4, "0:45")).toBe(3600 - 45);
    expect(elapsedSeconds(5, "10:00")).toBe(3600); // regular-season overtime is ten minutes
    expect(elapsedSeconds(5, "0:00")).toBe(4200);
  });

  it("reads win chance from the drives' plays, each team's leaders and the scoring plays", () => {
    const box = parseSummary({
      header: { competitions: [{ status: { type: { state: "in", shortDetail: "OT 1:00" } }, competitors: [
        { id: "12", homeAway: "home" }, { id: "14", homeAway: "away" },
      ] }] },
      drives: {
        previous: [{ plays: [{ id: "a", period: { number: 1 }, clock: { displayValue: "14:30" } }] }],
        current: { plays: [{ id: "b", period: { number: 5 }, clock: { displayValue: "1:00" } }] },
      },
      winprobability: [
        { playId: "a", homeWinPercentage: 0.55 },
        { playId: "gone", homeWinPercentage: 0.9 }, // a play that isn't listed is skipped
        { playId: "b", homeWinPercentage: 0.31 },
      ],
      leaders: [{ team: { id: "12" }, leaders: [
        { name: "rushingYards", leaders: [{ athlete: { id: "9", displayName: "Isiah Pacheco" }, mainStat: { value: "62", label: "YDS" }, summary: "15 CAR" }] },
        { name: "passingYards", leaders: [{ athlete: { id: "7", displayName: "Patrick Mahomes" }, mainStat: { value: "315", label: "YDS" }, summary: "28/43, 2 INT" }] },
        { name: "sacks", leaders: [{ athlete: { displayName: "Someone" } }] },
      ] }],
      scoringPlays: [{ period: { number: 1 }, clock: { displayValue: "3:21" }, team: { abbreviation: "KC" }, type: { text: "Passing Touchdown" },
        text: "Mahomes pass to Kelce for 12 yds", awayScore: 0, homeScore: 7 }],
    });
    expect(box?.winProb).toEqual([
      { t: 30, home: 0.55, label: "Q1 14:30" },
      { t: 3600 + 540, home: 0.31, label: "OT 1:00" },
    ]);
    expect(box?.periods).toBe(5);
    expect(box?.leaders.home.map((l) => [l.stat, l.name, l.value])).toEqual([["Passing", "Patrick Mahomes", "315"], ["Rushing", "Isiah Pacheco", "62"]]);
    expect(box?.leaders.away).toEqual([]);
    expect(box?.scoring[0]).toMatchObject({ period: 1, team: "KC", home: 7, away: 0 });
  });
});

describe("format", () => {
  it("uses the Eastern date for 'today'", () => {
    // 03:00 UTC on Dec 4 is still Dec 3 in New York
    expect(etDate(new Date("2026-12-04T03:00:00Z"))).toBe("2026-12-03");
    expect(etDate(new Date("2026-07-04T05:00:00Z"))).toBe("2026-07-04");
  });
  it("shifts dates across month ends", () => {
    expect(shiftDate("2026-11-30", 1)).toBe("2026-12-01");
  });
  it("labels spreads from the home margin", () => {
    expect(spreadLabel("KC", "LAR", 3.4)).toBe("KC -3.5");
    expect(spreadLabel("KC", "LAR", -3.1)).toBe("LAR -3.0");
    expect(spreadLabel("KC", "LAR", 0.1)).toBe("Pick'em");
  });
  it("never shows a signed zero", () => {
    expect(signed(-0.04)).toBe("0.0");
    expect(signed(0.04)).toBe("0.0");
    expect(signed(-0.4, 0)).toBe("0");
    expect(sameWord("Suspension", "suspension ")).toBe(true);
    expect(sameWord("Knee", "Out")).toBe(false);
  });
  it("makes even whole-number axis ticks", () => {
    expect(niceTicks(-9.5, -5.7)).toEqual([-10, -9, -8, -7, -6, -5]);
    expect(niceTicks(-3.2, 8.7)).toEqual([-5, 0, 5, 10]);
    expect(niceTicks(2.1, 2.4)).toEqual([2, 3]);
  });
  it("signs numbers with a real minus", () => {
    expect(signed(2.345)).toBe("+2.3");
    expect(signed(-1.25)).toBe("−1.3");
  });
});

describe("home page labels", () => {
  it("names nearby days", () => {
    expect(dayLabel("2026-12-03", "2026-12-03")).toBe("Today");
    expect(dayLabel("2026-12-04", "2026-12-03")).toBe("Tomorrow");
    expect(dayLabel("2026-12-02", "2026-12-03")).toBe("Yesterday");
    expect(dayLabel("2026-12-05", "2026-12-03")).toMatch(/Sat/);
  });
  it("uses a weekday only within the coming week", () => {
    expect(weekdayOrDate("2026-12-03", "2026-12-03")).toBe("Today");
    expect(weekdayOrDate("2026-12-04", "2026-12-03")).toBe("Tmrw");
    expect(weekdayOrDate("2026-12-06", "2026-12-03")).toMatch(/^Sun/);
    expect(weekdayOrDate("2026-12-10", "2026-12-03")).toMatch(/Dec/);
  });
  it("prints ESPN minus signs properly", () => {
    expect(minus("-5.2")).toBe("−5.2");
    expect(minus("-")).toBe("–");
    expect(minus("+3.1")).toBe("+3.1");
    expect(minus(null)).toBe("");
  });
});

describe("standings", () => {
  it("shows win percentage as a whole percent, a tie counting half", () => {
    expect(winPct("9", "3")).toBe("75%");
    expect(winPct(8, 3, 1)).toBe("71%");
    expect(winPct(0, 0)).toBe("–");
    expect(recordText(8, 3, 1)).toBe("8-3-1");
    expect(recordText("9", "3", "0")).toBe("9-3");
  });

  it("reads ESPN streaks", () => {
    expect(parseStreak("W3")).toEqual({ result: "W", n: 3 });
    expect(parseStreak("L12")).toEqual({ result: "L", n: 12 });
    expect(parseStreak("T1")).toEqual({ result: "T", n: 1 });
    expect(parseStreak("")).toBeNull();
    expect(parseStreak("-")).toBeNull();
  });
});
