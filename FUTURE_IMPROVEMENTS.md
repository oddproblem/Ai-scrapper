# Future Improvements (Nov 2026 review)

Numbers already backed by `logs/combined.log` (2026-05-18 to 05-19):
- Largest run: 130 items scraped (Devfolio 17, Unstop 45, Startup India 68), 128 left after dedup and saved.
- 7 pipeline runs logged, taking 24.4 s to 128.1 s.
- Gemini free-tier quota (HTTP 429) pushed items onto the keyword fallback in `pipeline/aiTagger.js`.

What is missing is any measure of quality: how accurate the tags are, and how well dedup works.

## 1. Add evaluation to get resume numbers
- **Tagging accuracy**: export about 150 stored opportunities into `eval/tag_gold.json`, label sector
  and stage by hand, then write `scripts/evalTagger.js` to score Gemini tags against
  `keywordTag()` tags (accuracy and macro-F1 per field). This gives "LLM tagging beats keyword
  baseline by [X] F1 points".
- **Dedup quality**: build `eval/dedup_pairs.json` (about 200 title pairs labelled duplicate / not
  duplicate, including cross-source pairs). Sweep `SIMILARITY_THRESHOLD` (currently 0.85 in
  `pipeline/deduplicator.js`) from 0.70 to 0.95 and report precision/recall at each value.
- **Scraper reliability**: write a JSON line per scraper run (source, items, duration_ms, error)
  and report success rate and items per run over 2 weeks of hourly cron (`scheduler/cron.js`).
- **Freshness**: median time from an opportunity appearing on the source to it appearing in the DB.

## 2. Production-readiness gaps
- No tests and no `test` script in `package.json`. Add Vitest/Jest unit tests for
  `normalizer.js`, `deduplicator.js` and `keywordTag()`, using saved HTML/JSON fixtures for each scraper
  so DOM changes on Devfolio/Startup India are caught without network access.
- Supertest integration tests for `routes/opportunities.js` and `routes/auth.js`.
- Auth falls back to "dev mode (no auth enforced)" when OAuth keys are missing (see log). Fail closed in production
  (`NODE_ENV=production`).
- Gemini 429s are handled by silently degrading. Add exponential backoff using the `retryDelay`
  Gemini returns, and log a count of fallback-tagged items per run.
- Dockerfile + docker-compose (app, MongoDB, headless Chrome) and a GitHub Actions workflow (lint + test).
- MongoDB unique index on canonical URL so dedup also holds at the database level.
- Rate-limit `POST` custom-URL scraping (`scrapers/customUrl.js`) to prevent SSRF/abuse.

## 3. Standout features
- Embedding-based semantic dedup (e.g. a text-embedding model + cosine) compared against fuzzy-title
  dedup on the labelled pairs.
- Personalised ranking: a relevance score per user from saved/bookmarked items, with offline
  precision@10 measured on bookmarks.

## 4. Resume bullet templates
- Built a Node/Express + MongoDB + React aggregator that scrapes 3 sources (Puppeteer, REST API, Cheerio) on an hourly cron, ingesting 130 opportunities in a single run with fuzzy dedup and Gemini tagging. (counts from logs)
- Labelled [N] items and measured Gemini tagging at [X]% accuracy vs [Y]% for the keyword baseline.
- Tuned the dedup threshold on [N] labelled pairs to reach [P]% precision / [R]% recall.
