// NFL headlines, fetched by the browser from ESPN's news feed (open to any site, like the scoreboard).
import { useQuery } from "@tanstack/react-query";

const NEWS = "https://site.api.espn.com/apis/site/v2/sports/football/nfl/news";

export interface NewsItem {
  id: string;
  headline: string;
  description: string | null;
  /** ISO time */
  published: string | null;
  url: string;
  image: string | null;
  byline: string | null;
  /** full names of the teams the story is about, as ESPN tags it ("Kansas City Chiefs") */
  teams: string[];
  /** behind ESPN's paywall */
  premium: boolean;
}

interface RawArticle {
  id?: number | string;
  headline?: string;
  description?: string;
  published?: string;
  byline?: string;
  premium?: boolean;
  links?: { web?: { href?: string } };
  images?: { url?: string; width?: number; type?: string }[];
  categories?: { type?: string; description?: string }[];
}

/** The feed's articles that have a headline and a page, newest first, without repeats. */
export function parseNews(raw: { articles?: RawArticle[] }): NewsItem[] {
  const seen = new Set<string>();
  const out: NewsItem[] = [];
  for (const a of raw.articles ?? []) {
    const url = a.links?.web?.href;
    const id = String(a.id ?? url ?? "");
    if (!a.headline || !url || seen.has(id)) continue;
    seen.add(id);
    // a header photo if there is one, else any photo
    const images = a.images ?? [];
    const image = (images.find((i) => i.type === "header") ?? images[0])?.url ?? null;
    out.push({
      id,
      headline: a.headline,
      description: a.description || null,
      published: a.published ?? null,
      url,
      image,
      byline: a.byline || null,
      teams: (a.categories ?? []).filter((c) => c.type === "team" && c.description).map((c) => c.description as string),
      premium: !!a.premium,
    });
  }
  return out.sort((x, y) => (y.published ?? "").localeCompare(x.published ?? ""));
}

/** The latest headlines, refreshed every 10 minutes while the page is open and in front. */
export function useNews(enabled = true) {
  return useQuery({
    queryKey: ["espn-news"],
    enabled,
    queryFn: async () => {
      const res = await fetch(`${NEWS}?limit=20`);
      if (!res.ok) throw new Error(`ESPN ${res.status}`);
      return parseNews(await res.json());
    },
    refetchInterval: 10 * 60_000,
    refetchIntervalInBackground: false,
    staleTime: 5 * 60_000,
    retry: 1,
  });
}
