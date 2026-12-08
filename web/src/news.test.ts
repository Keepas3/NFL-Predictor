import { describe, expect, it } from "vitest";
import { timeAgo } from "./format";
import { parseNews } from "./news";

describe("parseNews", () => {
  const article = (id: number, published: string, extra = {}) => ({
    id,
    headline: `Story ${id}`,
    description: "What happened",
    published,
    byline: "A Writer",
    links: { web: { href: `https://www.espn.com/nfl/story/_/id/${id}` } },
    images: [{ url: `https://a.espncdn.com/${id}-media.jpg`, type: "Media" }, { url: `https://a.espncdn.com/${id}.jpg`, type: "header" }],
    categories: [{ type: "league", description: "NFL" }, { type: "team", description: "Kansas City Chiefs" }],
    ...extra,
  });

  it("keeps headline, link, header photo and the teams it's about, newest first", () => {
    const out = parseNews({ articles: [article(1, "2026-12-07T10:00:00Z"), article(2, "2026-12-07T12:00:00Z", { premium: true })] });
    expect(out.map((n) => n.id)).toEqual(["2", "1"]);
    expect(out[0]).toMatchObject({ headline: "Story 2", image: "https://a.espncdn.com/2.jpg", teams: ["Kansas City Chiefs"], premium: true });
  });

  it("skips repeats and articles without a headline or a page", () => {
    const out = parseNews({
      articles: [article(1, "2026-12-07T10:00:00Z"), article(1, "2026-12-07T10:00:00Z"), article(3, "x", { headline: "" }), article(4, "x", { links: {} })],
    });
    expect(out.map((n) => n.id)).toEqual(["1"]);
  });

  it("copes with an empty feed", () => {
    expect(parseNews({})).toEqual([]);
  });
});

describe("timeAgo", () => {
  const now = Date.parse("2026-12-07T20:00:00Z");
  it("says how long ago, in the largest unit that fits", () => {
    expect(timeAgo("2026-12-07T19:59:50Z", now)).toBe("just now");
    expect(timeAgo("2026-12-07T19:48:00Z", now)).toBe("12 min ago");
    expect(timeAgo("2026-12-07T17:00:00Z", now)).toBe("3h ago");
    expect(timeAgo("2026-12-05T20:00:00Z", now)).toBe("2d ago");
  });
});
