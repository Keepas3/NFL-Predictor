import { useState, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { NotFound, useTeam } from "../api";
import { TeamInjuries } from "../components/Breakdown";
import { GameCard } from "../components/GameCard";
import { RosterTable } from "../components/RosterTable";
import { TeamPlayerStats } from "../components/TeamPlayerStats";
import { Failed, Loading, TeamLogo, WinLoss } from "../components/bits";
import { etDate, niceTicks, shortDate, signed } from "../format";

export function TeamPage() {
  const { abbr = "" } = useParams();
  const team = useTeam(abbr);
  const [showAll, setShowAll] = useState(false);
  if (team.isLoading) return <Loading />;
  if (team.error instanceof NotFound) return <div className="empty">Unknown team. <Link to="/ratings">All teams</Link></div>;
  if (team.error || !team.data) return <Failed error={team.error} />;
  const t = team.data;
  const today = etDate();
  const upcoming = t.schedule.filter((g) => g.state !== "post" && g.date >= today);
  const played = t.schedule.filter((g) => g.state === "post").reverse();
  const nets = t.history.map((h) => h.net);
  const ticks = niceTicks(Math.min(...nets), Math.max(...nets));

  return (
    <section>
      <header className="team-hero">
        <TeamLogo abbr={t.team.abbr} size={64} />
        <div>
          <h1>{t.team.name}</h1>
          <div className="muted">
            <WinLoss record={t.rating.record} /> · {t.team.conference} {t.team.division} · power rank #{t.rank} of 32
          </div>
        </div>
      </header>

      <div className="stat-tiles">
        <Tile label="Net rating" value={signed(t.rating.net)} hint="points of margin vs an average team" />
        <Tile label="Offense" value={signed(t.rating.off)} hint="points scored per game vs average" />
        <Tile label="Defense" value={signed(t.rating.def)} hint="points allowed per game, higher is better" />
        <Tile label="Record" value={<WinLoss record={t.rating.record} />} hint={`${t.team.conference} ${t.team.division}`} />
      </div>

      {t.history.length > 1 && (
        <div className="section">
          <h2>Net rating this season</h2>
          <div className="chart" style={{ height: 220 }}>
            <ResponsiveContainer>
              <LineChart data={t.history} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
                <CartesianGrid stroke="var(--grid)" vertical={false} />
                <XAxis dataKey="date" tickFormatter={shortDate} stroke="var(--axis)" tick={{ fill: "var(--text-secondary)", fontSize: 12 }} minTickGap={40} />
                <YAxis
                  stroke="var(--axis)"
                  tick={{ fill: "var(--text-secondary)", fontSize: 12 }}
                  width={36}
                  domain={[ticks[0], ticks[ticks.length - 1]]}
                  ticks={ticks}
                  tickFormatter={(v: number) => signed(v, 0)}
                />
                <ReferenceLine y={0} stroke="var(--axis)" />
                <Tooltip
                  contentStyle={{ background: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: 8 }}
                  labelFormatter={(d) => `Before the games of ${shortDate(String(d))}`}
                  formatter={(v) => [signed(Number(v)), "Net rating"]}
                />
                <Line type="monotone" dataKey="net" stroke="var(--series-1)" strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <p className="muted small">The rating going into each game day, in points of margin against an average team.</p>
        </div>
      )}

      {upcoming.length > 0 && (
        <>
          <div className="section-head">
            <h2>Schedule</h2>
            {upcoming.length > 4 && (
              <button type="button" className="link-btn small" onClick={() => setShowAll(!showAll)}>{showAll ? "Next four" : `All ${upcoming.length} left`}</button>
            )}
          </div>
          <div className="grid">{(showAll ? upcoming : upcoming.slice(0, 4)).map((g) => <GameCard key={g.id} g={g} dated />)}</div>
        </>
      )}

      <div className="section">
        <h2>Injury report</h2>
        <TeamInjuries team={t.team.abbr} injuries={t.injuries} gameDate={today} />
      </div>

      {played.length > 0 && (
        <>
          <h2>Results</h2>
          <div className="grid">{played.map((g) => <GameCard key={g.id} g={g} dated />)}</div>
        </>
      )}

      <TeamPlayerStats abbr={t.team.abbr} />

      <div className="section">
        <h2>Roster</h2>
        <RosterTable roster={t.roster} />
      </div>
    </section>
  );
}

function Tile({ label, value, hint }: { label: string; value: ReactNode; hint: string }) {
  return (
    <div className="tile">
      <div className="tile-label">{label}</div>
      <div className="tile-value">{value}</div>
      <div className="tile-hint muted small">{hint}</div>
    </div>
  );
}
