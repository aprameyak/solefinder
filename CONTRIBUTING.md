# Contributing

## Setup

Install Node.js 22 or newer (including npm). SoleFinder has no external package
dependencies, so a fresh checkout needs no `npm install`.

From the repository root, check your Node version, run the full test suite, and
start the local server:

```sh
node --version
npm test
npm start
```

Open http://127.0.0.1:3000 to try the UI using the bundled, fictional retailer
data. To check that the server started, open http://127.0.0.1:3000/api/health;
it returns `{"ok":true}`. Stop the server with Ctrl+C. The test suite uses
Node's built-in test runner and needs no live retailer accounts.

### Try the sample feed

From the same repository root, run the included local CSV through the importer:

```sh
npm run ingest -- feeds/example.json
```

The bundled example reads 3 rows, builds 2 listings and rejects 0 rows. The
command is a dry run: it does not contact a retailer or change
`data/listings.json`. For details about configuring other feeds, see
[Adding Retailer Feeds](#adding-retailer-feeds) below.

The [project layout](README.md#project-layout) shows where to find server code,
the web UI, sample data, scripts and tests.

## Making changes

- Keep changes small and one purpose per commit.
- Add or update a test for any behavior you change. Tests use the built-in `node:test` runner and live in `test/`.
- Run `npm test` before committing. It has to pass.
- Match the surrounding code. No runtime dependencies without a good reason.
- Money is integer cents everywhere. Sizes are US men's.

## Adding a retailer

1. Add it to `data/retailers.json`. A CSV feed starts from `feeds/example.json` and `feeds/example.csv`.
2. Add a source for it in a file under `sources/` (see `sources/example.json`).
3. Try it with `npm run worker -- sources/yours.json` and read the report. It is a dry run until you add `--write`.

Each retailer entry in `data/retailers.json` has these fields:

| Field | Description |
| --- | --- |
| `id` | Unique identifier. Feed configs reference it as the `retailer` value in `feeds/*.json`. |
| `name` | Display name. |
| `url` | Retailer homepage, used in the UI and reports. |
| `conditions` | Array of accepted conditions, e.g. `["new"]`, `["used"]`, or both. |
| `shipping` | Flat shipping price in integer cents. |
| `freeOver` | Free-shipping threshold in integer cents; `0` means never free. |
| `sample` | `true` for sample/demo retailers. |

Only use data the retailer has licensed or published for this purpose: affiliate or partner feeds, official APIs, or schema.org product data on pages their `robots.txt` allows. The worker enforces `robots.txt` and rate limits, so don't work around them.


## Adding Retailer Feeds

SoleFinder can import retailer product data from CSV feeds using a
JSON configuration file. Start with `feeds/example.json` and
`feeds/example.csv` when creating a new feed.

Before importing a feed, make sure its retailer ID exists in
`data/retailers.json`. The `retailer` value in the feed configuration
must match an existing retailer ID.

### Feed configuration

Create a JSON configuration file such as `feeds/yours.json`:

```json
{
  "retailer": "stride-market",
  "source": {
    "file": "yours.csv"
  },
  "columns": {
    "title": "product_name",
    "size": "size",
    "price": "price",
    "condition": "condition",
    "url": "product_url",
    "updated": "last_updated"
  },
  "defaults": {
    "condition": "new"
  }
}
```

The `source.file` path is relative to the directory containing the
configuration file. A remote feed can use `source.url`, but it must
use HTTPS. The optional `delimiter` setting defaults to a comma.

The `columns` object maps SoleFinder's expected fields to the actual
header names in the CSV:

| Field | Description |
| --- | --- |
| `title` | Product title used to match a catalog model |
| `size` | US men's shoe size |
| `price` | Product price |
| `condition` | Product condition; can be omitted when a default is set |
| `url` | HTTP or HTTPS product page URL |
| `updated` | Optional update date, preferably `YYYY-MM-DD` |

The CSV must have a header row. Its column names must match the values
in the configuration's `columns` object. See `feeds/example.csv`
for a complete example.

### Normalization

The importer normalizes feed values before creating listings:

- **Prices:** Prices are stored as integer cents. Values such as
  `$119.99`, `119.9`, `1,299.00`, and `85 USD` are accepted.
  Empty, zero, negative, or invalid prices are rejected.
- **Sizes:** Sizes use US men's sizing from 1 through 20, in whole
  or half-size increments. Values such as `10`, `10.5`, `US 10`,
  and `M 9` are supported. EU sizes and unsupported formats are rejected.
- **Conditions:** New products are normalized to `new`. Used products
  receive a grade of `good`, `like new`, or `worn`, based on the
  feed's condition text. Use `defaults.condition` when the CSV does
  not provide a condition column or a row has an empty condition.
- **Product URLs:** Listing URLs must use HTTP or HTTPS.
- **Update dates:** Valid dates are stored as `YYYY-MM-DD`. Missing
  or invalid dates fall back to the current date.

Product titles are matched against `data/models.json`. A title that
does not match a known model, or matches ambiguously, is rejected
rather than guessed. Add a missing model to the catalog before
importing its feed.

### Import pipeline

The feed importer follows this path:

1. `scripts/ingest.js` reads the feed configuration and checks that
   its retailer exists in `data/retailers.json`.
2. It reads the configured CSV file or HTTPS feed.
3. `src/ingest/csv.js` parses the CSV header and rows.
4. `src/ingest/pipeline.js` maps rows into offers and uses
   `src/ingest/normalize.js` to normalize prices, sizes and conditions.
5. Product titles are matched against the model catalog. Valid offers
   are grouped into listings, keeping the lowest price for each size.
6. Existing listings for that retailer are replaced while listings
   for other retailers are preserved.
7. The merged catalog is validated before it can be saved.

Invalid rows are reported with rejection reasons such as `bad price`,
`bad size`, `unknown condition`, `bad url`, or `no model match`.

### Run a dry run first

Always run the importer without `--write` first:

```sh
npm run ingest -- feeds/yours.json
```

The dry run reports the number of rows read, listings built, and rows
rejected, including rejection reasons. Review the report and fix any
unexpected rejected rows before saving.

A dry run does not modify `data/listings.json`. If no usable listings
are produced, the importer exits without changing the data.

Only after reviewing the dry-run results, run:

```sh
npm run ingest -- feeds/yours.json --write
```

The `--write` option saves the merged listings to `data/listings.json`.
It replaces listings for the selected retailer and preserves listings
from other retailers. Review the resulting Git diff before committing.

## Adding a model

Add it to `data/models.json` with a unique id, brand, name, category and retail price in cents. Feed titles are matched to models by name, so check that your new name doesn't collide with an existing one. `test/normalize.test.js` has the matching cases.

## Reporting problems

Open an issue with what you searched for, what you expected and what you got. For wrong prices, include the listing id.
