import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useRatings } from "../api";
import { asConference, ColTip, ConferenceSwitch, Failed, Loading, TeamLogo, WinLoss } from "../components/bits";
import { num, shortDate, signed } from "../format";

type SortKey = "rank" | "name" | "division" | "record" | "net" | "off" | "def";

export function RatingsPage() {
  const ratings = useRatings();
  const [sort, setSort] = useState<SortKey>("rank");
  const [asc, setAsc] = useState(true);
  const [params, setParams] = useSearchParams();
  const conf = asConference(params.get("conf"));
  if (ratings.isLoading) return <Loading />;
  if (ratings.error || !ratings.data) return <Failed error={ratings.error} />;
  const r = ratings.data;
  type Team = (typeof r.teams)[number];
  // rank, names and divisions read best first going up; the numbers, highest first going down
  const firstAsc = (k: SortKey) => k === "rank" || k === "name" || k === "division";
  const value = (t: Team): number | string =>
    sort === "name" ? t.name
    : sort === "division" ? `${t.conference} ${t.division}`
    : sort === "record" ? (t.win_share ?? 0)
    : sort === "rank" ? t.rank
    : t[sort];
  const rows = r.teams
    .filter((t) => !conf || t.conference === conf)
    .sort((a, b) => {
      const va = value(a), vb = value(b);
      const c = typeof va === "string" ? va.localeCompare(String(vb)) : va - (vb as number);
      return (asc ? c : -c) || a.rank - b.rank;
    });
  const sortBy = (k: SortKey) => {
    if (k === sort) setAsc(!asc);
    else {
      setSort(k);
      setAsc(firstAsc(k));
    }
  };
  const header = (key: SortKey, label: string, tip: string, extra = "") => {
    const arrow = sort === key ? <span className="sort-arrow" aria-hidden>{asc ? "▲" : "▼"}</span> : null;
    const right = extra.includes("num");
    return (
      <th className={extra} aria-sort={sort === key ? (asc ? "ascending" : "descending") : undefined}>
        <ColTip label={<>{right && arrow}{label}{!right && arrow}</>} tip={tip} onClick={() => sortBy(key)} />
      </th>
    );
  };
  return (
    <section>
      <h1>Power ratings</h1>
      <p className="muted">
        How many points each team is better or worse than an average one, from this and past seasons' scores, recent games counting most and every
        result judged against the opponent. As of {r.as_of ? shortDate(r.as_of) : "–"}. Home field is worth {num(r.home_field)} points; an average team
        scores {num(r.league_pts)} a game.
      </p>
      <div className="filters">
        <ConferenceSwitch value={conf} onChange={(c) => setParams(c ? { conf: c } : {}, { replace: true })} />
        {conf && <span className="muted small filters-note"># is the rank across the whole league</span>}
      </div>
      <div className="section scroll-x">
        <table className="table">
          <thead>
            <tr>
              {header("rank", "#", "Power rank: the league-wide order by net rating, best first.", "num sticky-1")}
              {header("name", "Team", "Sort by name. Tap a team for its page.", "sticky-2")}
              {header("division", "Division", "Conference and division.", "wide-only")}
              {header("record", "Record", "Wins, losses (and ties) this season; sorted by the share of games won, a tie counting half.", "num wide-only")}
              {header("net", "Net", "Net rating: how many points of margin the team is better (+) or worse (−) than an average team on a neutral field. Offense plus defense.", "num")}
              {header("off", "Offense", "Points scored per game compared with an average team, against an average defense. Higher is better.", "num")}
              {header("def", "Defense", "Points kept off the board per game compared with an average team, against an average offense. Higher is better (fewer allowed).", "num")}
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.abbr}>
                <td className="num sticky-1">{t.rank}</td>
                <td className="nowrap sticky-2">
                  <Link to={`/team/${t.abbr}`} className="team-cell">
                    <TeamLogo abbr={t.abbr} />
                    <span className="wide-only">{t.name}</span>
                    <span className="narrow-only">{t.abbr}</span>
                  </Link>
                </td>
                <td className="wide-only muted nowrap">{t.conference} {t.division}</td>
                <td className="num wide-only"><WinLoss record={t.record} /></td>
                <td className="num"><NetBar value={t.net} /></td>
                <td className="num">{signed(t.off)}</td>
                <td className="num">{signed(t.def)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">
        Seventeen games a season is a small sample, so early in a season the ratings lean on last season's. They know nothing yet about
        quarterback changes or injuries.
      </p>
    </section>
  );
}

function NetBar({ value }: { value: number }) {
  const w = Math.min(Math.abs(value) / 12, 1) * 50;
  return (
    <span className="netbar" title={signed(value)}>
      <span className="netbar-track">
        <span className="breakdown-mid" />
        <span className={`breakdown-fill ${value >= 0 ? "pos" : "neg"}`} style={value >= 0 ? { left: "50%", width: `${w}%` } : { right: "50%", width: `${w}%` }} />
      </span>
      <span className="netbar-value">{signed(value)}</span>
    </span>
  );
}
