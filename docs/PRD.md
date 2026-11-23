# SoleFinder PRD

## Mission

Make it easy to get the best deal on shoes, new or used. SoleFinder is an aggregator, not a marketplace. We never hold inventory, take payment or ship anything. We collect listings from many retailers, line them up side by side, and send the shopper to the retailer to buy.

The closest analogy is CarGurus: one search, every seller, a clear answer to "who has the best price for what I want."

## Problem

Finding a specific shoe in a specific size at a good price means opening a dozen retail and resale sites, re-entering the size on each one, and doing the shipping math in your head. Used and new listings live on different sites, so a shopper rarely sees both options together.

## Users

- Size-specific buyers who know the model they want and need the cheapest place that has their size.
- Deal hunters who are flexible on model and want the biggest discount off retail in their size.
- Used / resale shoppers who are happy to trade condition for price.
- Shoppers buying for more than one person, who need several sizes at once.

## Goals

1. Search across retailers in one place and see every option for a shoe, ranked by real cost (item price plus shipping).
2. Filter by anything a shopper cares about: size, price, model, brand, category, condition, retailer.
3. Allow multiple values for size, model and brand in a single search.
4. Show how good a deal is, against the original retail price and against what the market is charging.
5. Always link out to the retailer's own listing.

## Non-goals

- Checkout, payments, order tracking or returns.
- Authentication or verifying authenticity of items. That is the retailer's job.
- Reviews or editorial content.
- Mobile apps.

## Scope of v1

### Search and filters

| Filter | Behavior |
| --- | --- |
| Text query | Matches brand and model name, case-insensitive, every word must match |
| Models | Multi select |
| Brands | Multi select |
| Category | Multi select (running, lifestyle, basketball, training, skate) |
| Sizes | Multi select, US men's sizes in half steps. A listing matches if it has at least one selected size in stock |
| Condition | New, used, or both (default both) |
| Price | Min and max, applied to the item price at the matching size, before shipping |
| Retailers | Multi select |
| Sort | Best price (default), biggest discount, name |

Filters combine with AND across different filters and OR within one filter. Picking sizes 10 and 10.5 means "either size."

### Results

Results are grouped by model. Each model shows:

- brand, name, category, original retail price
- the best total price found and the discount against retail
- a table of every retailer offer for that model: retailer, condition, matching sizes with their prices, a deal rating, shipping, total, and a link out

Offers inside a model are sorted by total cost, lowest first. The cheapest offer is marked as the best deal.

### Price rules

- All money is stored as integer cents.
- Total = item price at the chosen size + shipping.
- When several sizes match, the offer's headline price is the lowest matching size, and all matching sizes are listed with their own prices.
- Shipping is a flat fee per retailer with an optional free shipping threshold.
- Discount = (retail price - item price) / retail price, rounded to a whole percent. Shown only when positive.
- Deal rating compares an offer's item price to the market price, which is the median across retailers' listings for the same model and condition. At least 3 listings are needed or no rating is shown. 15% or more below market is great, 5% to 15% below is good, within 5% is fair, and 5% or more above is high.

## Data model

- **Model**: id, brand, name, category, retail price (cents)
- **Retailer**: id, name, url, conditions sold, shipping fee, free shipping threshold
- **Listing**: id, model, retailer, condition, grade (used only), url, per-size price map in cents, last updated

Sizes are US men's. Conversion for women's, kids' and other regions is out of scope for v1 and tracked as an open question.

## Data sourcing

This is the hardest part of the product, so it is isolated behind a single adapter interface. Each source produces normalized listings and nothing else in the app knows where they came from.

Preferred order of sources:

1. Affiliate and partner product feeds. These are licensed and stable, and they are also how the product eventually earns money.
2. Official marketplace APIs for used inventory.
3. Scraping only where a site's terms allow it and with rate limits and robots.txt respected. Not planned for v1.

v1 ships with generated sample data and fictional retailers so the whole product works end to end without making any claims about real retailers' prices. Real adapters come after the app is solid.

## Technical approach

- Node.js, no runtime dependencies. Built-in `http` server and `node:test`.
- JSON files under `data/` loaded and validated at startup.
- Pure functions for search and ranking so they are easy to test.
- Small JSON API plus a static front end with plain HTML, CSS and JavaScript.
- Server binds to localhost by default. All query input is validated and bounded. The front end builds DOM nodes rather than injecting HTML, and only http(s) links are accepted from data.

## Milestones

1. Project setup and PRD
2. Domain data and loading with validation
3. Search, filter and ranking engine
4. HTTP API
5. Web UI
6. Adapter interface and a first real feed (post v1)
7. Price history and alerts (post v1)

## Success metrics

- A shopper can go from landing to an outbound retailer click in under 30 seconds.
- Multi size and multi model search returns correct results every time (covered by tests).
- Search responds in under 100 ms on the sample catalog.

## Risks

- **Data access.** Retailers may not offer feeds. Mitigation: start with affiliate networks and marketplace APIs.
- **Stale prices.** Shown prices may be out of date. Mitigation: store and display last updated time, link out for the final price.
- **Size normalization.** Brands size differently, and used listings are often labeled inconsistently. Mitigation: US men's only in v1.
- **Model matching.** The same shoe is named differently across sellers. Mitigation: canonical model ids and an alias table when adapters arrive.

## Open questions

- Which affiliate network to start with?
- Do we add women's and kids' sizing in v2 or sooner?
- Colorway level listings, or model level only?
