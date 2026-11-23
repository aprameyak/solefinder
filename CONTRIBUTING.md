# Contributing

## Setup

Node 22 or newer. There are no dependencies, so there is nothing to install.

    npm test
    npm start

## Making changes

- Keep changes small and one purpose per commit.
- Add or update a test for any behavior you change. Tests use the built-in `node:test` runner and live in `test/`.
- Run `npm test` before committing. It has to pass.
- Match the surrounding code. No runtime dependencies without a good reason.
- Money is integer cents everywhere. Sizes are US men's.

## Adding a retailer

1. Add it to `data/retailers.json`.
2. Add a source for it in a file under `sources/` (see `sources/example.json`).
3. Try it with `npm run worker -- sources/yours.json` and read the report. It is a dry run until you add `--write`.

Only use data the retailer has licensed or published for this purpose: affiliate or partner feeds, official APIs, or schema.org product data on pages their `robots.txt` allows. The worker enforces `robots.txt` and rate limits, so don't work around them.

## Adding a model

Add it to `data/models.json` with a unique id, brand, name, category and retail price in cents. Feed titles are matched to models by name, so check that your new name doesn't collide with an existing one. `test/normalize.test.js` has the matching cases.

## Reporting problems

Open an issue with what you searched for, what you expected and what you got. For wrong prices, include the listing id.
