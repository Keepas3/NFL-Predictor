import { Link } from "react-router";

const UPDATED = "December 7, 2026";
/** Set at build time by the deploy workflow (the GitHub repository this site is built from). */
const REPO_URL: string | undefined = import.meta.env.VITE_REPO_URL || undefined;

const GITHUB_PRIVACY = "https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement";
const ESPN_PRIVACY = "https://privacy.thewaltdisneycompany.com/en/current-privacy-policy/";

function Contact() {
  return REPO_URL ? (
    <p>
      Questions or requests: open an issue on the <a href={`${REPO_URL}/issues`}>project's GitHub repository</a>.
    </p>
  ) : (
    <p>Questions or requests: open an issue on the project's GitHub repository.</p>
  );
}

export function PrivacyPage() {
  return (
    <section className="prose legal">
      <h1>Privacy</h1>
      <p className="muted small">Last updated {UPDATED}</p>

      <p>
        <b>The short version:</b> NFL Forecaster doesn't ask for, collect or store personal information. There are no
        accounts, no cookies, no analytics, no ads and no tracking. Two outside services do see your visit, the way any
        website's hosts do: GitHub, which serves the site, and ESPN, which serves the logos, live scores and news.
      </p>

      <h2>What the site keeps</h2>
      <p>
        Nothing about you. The site is a set of static files. While a tab is open it holds the forecasts and stats it has
        loaded in memory, and your browser may cache files the way it does for any site. It sets no cookies. The one
        thing it writes to your browser's storage is whether you folded away the News or Games section, so the page
        opens the same way next time; that never leaves your device.
      </p>

      <h2>Who sees your visit</h2>
      <ul>
        <li>
          <b>GitHub Pages</b> hosts the site. Like any web server, it receives your IP address, your browser's details
          and the files you request, and GitHub may log them for security and to run its service. See{" "}
          <a href={GITHUB_PRIVACY}>GitHub's privacy statement</a>.
        </li>
        <li>
          <b>ESPN.</b> Team logos load from ESPN's image server, and while a game is live or about
          to start your browser asks ESPN directly for the live score and box score. Those requests reach ESPN with your
          IP address and browser details, as any web request does. ESPN's handling of them is covered by the{" "}
          <a href={ESPN_PRIVACY}>Disney / ESPN privacy policy</a>.
        </li>
      </ul>
      <p>
        We don't send either of them anything else, and we don't receive any information about individual visitors.
      </p>

      <h2>Children</h2>
      <p>The site isn't aimed at children, and since it collects nothing, it holds no information about anyone, children included.</p>

      <h2>Changes</h2>
      <p>If this changes (for example, if the site ever adds analytics), this page will say so first, with a new date at the top.</p>

      <Contact />
      <p>
        See also the <Link to="/terms">terms of use</Link>.
      </p>
    </section>
  );
}

export function TermsPage() {
  return (
    <section className="prose legal">
      <h1>Terms of use</h1>
      <p className="muted small">Last updated {UPDATED}</p>

      <p>By using NFL Forecaster you agree to these terms. If you don't agree, please don't use the site.</p>

      <h2>What this is</h2>
      <p>
        A statistics project that forecasts NFL games for information and entertainment. The forecasts are estimates from
        a model, and they are often wrong: an upset, a late scratch or a bad night can swing any game. Nothing here is
        betting, financial or other professional advice. If you choose to bet, that decision and its result are yours
        alone; follow the law where you live, and if gambling is causing you problems, contact a problem-gambling
        helpline near you.
      </p>

      <h2>No guarantees</h2>
      <p>
        The site is provided "as is", without warranties of any kind. Scores, stats, schedules and injury reports come
        from ESPN's public feeds and can be late, incomplete or wrong, and the site may be unavailable at times. To the
        fullest extent the law allows, we aren't liable for any loss or damage that comes from using the site or relying
        on anything in it.
      </p>

      <h2>Names, logos and data</h2>
      <p>
        NFL Forecaster is an independent project. It is not affiliated with, endorsed by or sponsored by the NFL, its
        teams, ESPN or The Walt Disney Company. Team names and logos are trademarks of the NFL and its teams, game data
        comes from ESPN, and they're shown here only to identify teams, players and games.
      </p>

      <h2>Using the site</h2>
      <p>
        You're welcome to read, link to and share pages. Please don't use the site in a way that disrupts it for others,
        and don't present its forecasts as official NFL or ESPN information.
      </p>

      <h2>Links to other sites</h2>
      <p>Links to other sites (like ESPN or GitHub) are for convenience; we don't control those sites and aren't responsible for them.</p>

      <h2>Changes</h2>
      <p>These terms may be updated; the date at the top shows when. Using the site after a change means you accept the new terms.</p>

      <Contact />
      <p>
        See also the <Link to="/privacy">privacy page</Link>.
      </p>
    </section>
  );
}
