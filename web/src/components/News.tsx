import { useState } from "react";
import { timeAgo } from "../format";
import { useNews, type NewsItem } from "../news";
import { TeamLogo, useFold, useTeams } from "./bits";

const SHOWN = 5;

/** The latest NFL headlines from ESPN: the newest as a lead story, the rest as a list. Folds away like Games. */
export function NewsSection() {
  const [open, toggle] = useFold("news-open");
  const news = useNews(open);
  const [more, setMore] = useState(false);
  const items = news.data ?? [];
  // ESPN being down or slow shouldn't leave a hole above the games
  if (news.isError && !items.length) return null;
  const [lead, ...rest] = items;
  const list = rest.slice(0, more ? 11 : SHOWN - 1);
  return (
    <div className="section news-section">
      <div className="section-head">
        <h2>
          <button type="button" className="fold" aria-expanded={open} aria-controls="news-body" onClick={toggle} title={open ? "Hide news" : "Show news"}>
            <span className="fold-chevron" aria-hidden>▾</span>News
          </button>
        </h2>
        <a href="https://www.espn.com/nfl/" target="_blank" rel="noopener noreferrer" className="small muted">
          From ESPN ↗
        </a>
      </div>
      {open && (
        <div id="news-body">
          {news.isLoading && <p className="muted small">Loading the latest headlines…</p>}
          {lead && (
            <div className="news">
              <NewsLead item={lead} />
              <ul className="news-list">
                {list.map((n) => <NewsRow key={n.id} item={n} />)}
              </ul>
            </div>
          )}
          {rest.length > SHOWN - 1 && (
            <button type="button" className="link-btn small" onClick={() => setMore(!more)}>
              {more ? "Fewer headlines" : "More headlines"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function NewsLead({ item }: { item: NewsItem }) {
  return (
    <a className="news-lead" href={item.url} target="_blank" rel="noopener noreferrer">
      {item.image && <img src={item.image} alt="" loading="lazy" referrerPolicy="no-referrer" />}
      <div className="news-lead-text">
        <h3>{item.headline}</h3>
        {item.description && <p className="muted">{item.description}</p>}
        <Meta item={item} />
      </div>
    </a>
  );
}

function NewsRow({ item }: { item: NewsItem }) {
  return (
    <li>
      <a className="news-row" href={item.url} target="_blank" rel="noopener noreferrer">
        {item.image ? <img src={item.image} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="news-thumb-gap" />}
        <span className="news-row-text">
          <span className="news-headline">{item.headline}</span>
          <Meta item={item} />
        </span>
      </a>
    </li>
  );
}

/** "3h ago · Byline", the teams it's about, and ESPN+ when it's behind the paywall. */
function Meta({ item }: { item: NewsItem }) {
  const teams = useTeams();
  const abbrs = item.teams
    .map((name) => Object.values(teams).find((t) => t.name === name)?.abbr)
    .filter((a): a is string => !!a)
    .slice(0, 3);
  return (
    <span className="news-meta small muted">
      {abbrs.map((a) => <TeamLogo key={a} abbr={a} size={16} />)}
      <span>{[item.published ? timeAgo(item.published) : null, item.byline].filter(Boolean).join(" · ")}</span>
      {item.premium && <span className="news-plus">ESPN+</span>}
    </span>
  );
}
