# Roadmap

The v1 app works but its data is generated. It is only useful once the prices are real, fresh and broad enough that a shopper stops opening other tabs. This roadmap is ordered by that.

## What makes it useful

A price comparison site wins or loses on four things:

1. **Coverage.** Does it have the shoe I want, in my size, from most places that sell it?
2. **Freshness.** Is the price and stock still true when I click?
3. **Trust.** Is the "deal" real, is the used pair honestly graded, is the seller legit?
4. **Effort saved.** Does it answer "where do I buy this size cheapest" faster than my own tabs?

Everything below serves one of those.

## Phase 1: Real data (the blocker)

Goal: replace sample data with real listings from licensed sources.

Done:
- Worker that runs feeds and schema.org product pages on a schedule, obeying robots.txt, with a guard against wiping a retailer's data.
- Feed importer that reads a retailer product feed (CSV), normalizes titles, sizes, prices and conditions, matches items to catalog models, and merges per retailer. Dry run by default, validates before writing, never guesses on unmatched items.

Needs an account or key from the owner (I can't create these):
- **Affiliate network accounts** (Impact, CJ, Rakuten, Awin). Approved merchants provide product feeds, usually CSV or XML. This is the main route to new retail prices and is also how the site earns money. Each merchant has its own approval and terms.
- **eBay developer keys** for used and resale inventory through the Browse API. Needs a free developer account. Not built yet because the response shape for size and condition has to be checked against real responses.
- Per feed: one small config in `feeds/` mapping its columns, then `npm run ingest -- feeds/<name>.json --write`.

Still to build:
- XML/TSV feed support (some networks only offer XML).
- A larger catalog. The model list is 148 shoes, which is still small. Grow it from feed titles, with an unmatched-titles report to show what is missing.
- Alias table for models sold under different names.
- Remove the sample retailers once real ones are in.

Exit: at least 3 real retailers and 500+ models, every price traceable to a feed.

## Phase 2: Trust and freshness

- Show "updated X ago" on every offer and hide listings older than a set age.
- Run ingestion on a schedule and keep a log of each run (rows, rejects, changes). Alert when a feed breaks or shrinks suddenly.
- Out-of-stock handling: drop sizes that disappear from a feed.
- Outbound link redirect that records clicks (needed for affiliate tracking and to measure which retailers matter). Affiliate disclosure on the site.
- Used listings: standard grade definitions shown to the user, and the seller's return policy.

## Phase 3: Utility that beats manual shopping

- **Price history** per model and size, so "deal" means cheaper than usual, not cheaper than an inflated retail price.
- **Alerts**: tell me when this model in my size drops below a price. Email first.
- **Saved sizes**: remember my sizes so search starts filtered.
- Size conversion for women's, kids' and EU/UK sizing.
- Colorway level listings and images.
- Better total cost: estimated tax, and return shipping for used.

## Phase 4: Product and operations

- Move listings from JSON files to SQLite, with price history tables.
- Deploy somewhere public with HTTPS, rate limiting and basic monitoring.
- Pagination and faster search once the catalog is large.
- Analytics on searches with no results, which shows exactly which coverage to add next.

## Phase 5: Growth

- Public pages per model for search engines ("Air Max 90 size 10 price comparison").
- Revenue through affiliate commissions, kept separate from ranking. Ranking stays by price so results stay trustworthy.
- More retailers and a retailer self-serve feed submission path.

## Rules to keep it safe

- Only licensed feeds and official APIs. No scraping sites whose terms forbid it.
- Never display a price we can't trace to a source and a timestamp.
- Never rank by commission.
- Always link to the retailer for the final price.
