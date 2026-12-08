import { useState } from "react";
import { Link } from "react-router";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from "recharts";
import type { Metrics } from "../api";
import { useMeta, useTrackRecord } from "../api";
import { Failed, GradeMark, Loading, TeamMark } from "../components/bits";
import { num, pct, ptsClass, shortDate } from "../format";

const tooltipStyle = { background: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: 8 };
const axisTick = { fill: "var(--text-secondary)", fontSize: 12 };

const LIST_START = 50;

export function TrackRecordPage() {
  const tr = useTrackRecord();
  const meta = useMeta();
  const [showAll, setShowAll] = useState(false);
  if (tr.isLoading) return <Loading />;
  if (tr.error || !tr.data) return <Failed error={tr.error} />;
  const s = tr.data.summary;
  const games = [...tr.data.games].reverse();

  if (!s.n) {
    return (
      <section>
        <h1>Track record</h1>
        <div className="empty">
          No graded games yet. Forecasts are locked before kickoff and graded here once the game is final.
          Meanwhile, the <Link to="/methodology">methodology page</Link> shows how the model did on the 2025 season it never saw.
        </div>
      </section>
    );
  }
  const m = s.model!;
  return (
    <section>
      <h1>Track record</h1>
      <p className="muted">
        Every forecast locked before kickoff this season, graded against the final score. {s.final_locks} {s.final_locks === 1 ? "game" : "games"} used the final lock (75 to 5 minutes before kickoff);
        {" "}{s.missed_final_locks} fell back to the early lock. A tie counts as half right, whichever side was favoured.
      </p>
      <div className="stat-tiles">
        <div className="tile"><div className="tile-label">Winners picked</div><div className="tile-value">{pct(m.accuracy, 1)}</div><div className="tile-hint muted small">{m.n} games</div></div>
        <div className="tile"><div className="tile-label">Brier score</div><div className="tile-value">{num(m.brier ?? null, 3)}</div><div className="tile-hint muted small">lower is better; always-home {num(s.always_home?.brier ?? null, 3)}</div></div>
        <div className="tile"><div className="tile-label">Margin error</div><div className="tile-value">{num(m.margin_mae ?? null)}</div><div className="tile-hint muted small">points, average miss</div></div>
        <div className="tile"><div className="tile-label">Total error</div><div className="tile-value">{num(m.total_mae ?? null)}</div><div className="tile-hint muted small">points, average miss</div></div>
      </div>

      {s.head_to_head && Object.keys(s.head_to_head).length > 0 && (
        <div className="section">
          <h2>Against the benchmarks</h2>
          <p className="muted small">On the same games: only those where the benchmark was captured at lock time.</p>
          <table className="table compact">
            <thead><tr><th /><th className="num">Games</th><th className="num">Winners</th><th className="num">Brier</th><th className="num">Log loss</th><th className="num">Margin err.</th><th className="num">Total err.</th></tr></thead>
            <tbody>
              {Object.entries(s.head_to_head).flatMap(([name, h]) => [
                <Row key={`${name}-b`} label={name === "market" ? "Betting market" : "ESPN FPI"} m={h.benchmark} groupStart />,
                <Row key={`${name}-m`} label="This model, same games" m={h.model} dim />,
              ])}
              {s.always_home && <Row label="Always pick home" m={s.always_home} groupStart />}
            </tbody>
          </table>
        </div>
      )}

      <div className="two-col">
        {s.calibration && s.calibration.length > 0 && (
          <div className="section">
            <h2>Calibration</h2>
            <p className="muted small">When the favourite is given X%, does it win X% of the time? Dots on the diagonal = honest probabilities. Dot size: games.</p>
            <div className="chart" style={{ height: 260 }}>
              <ResponsiveContainer>
                <ScatterChart margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
                  <CartesianGrid stroke="var(--grid)" />
                  <XAxis type="number" dataKey="predicted" domain={[0.5, 1]} ticks={[0.5, 0.6, 0.7, 0.8, 0.9, 1]} tickFormatter={(v) => pct(v)} stroke="var(--axis)" tick={axisTick} name="Forecast" />
                  <YAxis type="number" dataKey="actual" domain={[0.2, 1]} ticks={[0.2, 0.4, 0.6, 0.8, 1]} tickFormatter={(v) => pct(v)} stroke="var(--axis)" tick={axisTick} width={44} name="Won" />
                  <ZAxis type="number" dataKey="n" range={[60, 320]} name="Games" />
                  <ReferenceLine segment={[{ x: 0.5, y: 0.5 }, { x: 1, y: 1 }]} stroke="var(--axis)" strokeDasharray="4 4" />
                  <Tooltip contentStyle={tooltipStyle} formatter={(v, name) => (name === "Games" ? String(v) : pct(Number(v), 1))} />
                  <Scatter data={s.calibration} fill="var(--series-1)" stroke="var(--surface-1)" strokeWidth={2} />
                </ScatterChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
        {s.weekly && s.weekly.length > 1 && (
          <div className="section">
            <h2>Winners picked, by week</h2>
            <div className="chart" style={{ height: 260 }}>
              <ResponsiveContainer>
                <LineChart data={s.weekly} margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
                  <CartesianGrid stroke="var(--grid)" vertical={false} />
                  <XAxis dataKey="week" tickFormatter={(w) => shortDate(String(w).slice(0, 10))} stroke="var(--axis)" tick={axisTick} minTickGap={30} />
                  <YAxis domain={[0, 1]} tickFormatter={(v) => pct(v)} stroke="var(--axis)" tick={axisTick} width={44} />
                  <ReferenceLine y={0.5} stroke="var(--axis)" strokeDasharray="4 4" />
                  <Tooltip contentStyle={tooltipStyle} formatter={(v) => [pct(Number(v), 1), "Winners picked"]} labelFormatter={(w) => `Week of ${shortDate(String(w).slice(0, 10))}`} />
                  <Line dataKey="accuracy" stroke="var(--series-1)" strokeWidth={2} dot={{ r: 4 }} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </div>

      <div className="section scroll-x">
        <h2>Every graded game</h2>
        <table className="table compact">
          <thead><tr><th>Date</th><th>Game</th><th className="num">Forecast</th><th className="num">Final</th><th className="num">Home win %</th><th className="num">FPI</th><th className="num">Market</th><th /></tr></thead>
          <tbody>
            {(showAll ? games : games.slice(0, LIST_START)).map((g) => (
              <tr key={g.game_id}>
                <td>{shortDate(g.date)}</td>
                <td className="nowrap"><Link to={`/game/${g.game_id}`} className="row-link"><TeamMark abbr={g.away} size={18} /> @ <TeamMark abbr={g.home} size={18} /></Link></td>
                <td className="num"><span className={ptsClass(g.pred_away_pts, g.pred_home_pts)}>{num(g.pred_away_pts, 0)}</span><span className="rec-sep">-</span><span className={ptsClass(g.pred_home_pts, g.pred_away_pts)}>{num(g.pred_home_pts, 0)}</span></td>
                <td className="num"><span className={ptsClass(g.away_pts, g.home_pts)}>{g.away_pts}</span><span className="rec-sep">-</span><span className={ptsClass(g.home_pts, g.away_pts)}>{g.home_pts}</span></td>
                <td className="num">{pct(g.p_home)}</td>
                <td className="num">{pct(g.fpi_home)}</td>
                <td className="num">{pct(g.market_p_home)}</td>
                <td><GradeMark correct={g.correct} /> {g.basis !== "final" && <span className="muted small">early</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!showAll && games.length > LIST_START && (
          <button className="btn" onClick={() => setShowAll(true)}>Show all {games.length} games</button>
        )}
        <p className="muted small">
          {meta.data && <><a href={`${import.meta.env.BASE_URL}data/predictions-${meta.data.season}.csv`} download>Download every locked forecast (CSV)</a>. </>}Lock times are also provable from the public commit history of the repository's <code>data</code> branch.
        </p>
      </div>
    </section>
  );
}

function Row({ label, m, dim = false, groupStart = false }: { label: string; m: Metrics; dim?: boolean; groupStart?: boolean }) {
  return (
    <tr className={[dim ? "sub" : "", groupStart ? "group-start" : ""].join(" ").trim()}>
      <td>{label}</td>
      <td className="num">{m.n}</td>
      <td className="num">{pct(m.accuracy, 1)}</td>
      <td className="num">{num(m.brier ?? null, 3)}</td>
      <td className="num">{num(m.log_loss ?? null, 3)}</td>
      <td className="num">{num(m.margin_mae ?? null)}</td>
      <td className="num">{num(m.total_mae ?? null)}</td>
    </tr>
  );
}
