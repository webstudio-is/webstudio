# HTML data

## Reproduce the attribute data

Run `pnpm build:attributes` in this directory. The crawler reads its cached
specifications from `node_modules/.cache` and downloads missing files.
For the same HTML and SVG inputs used for the SVG descriptions, start with
an empty cache in an isolated checkout and run these commands first.

```sh
mkdir -p node_modules/.cache
curl -fsSL https://html.spec.whatwg.org/commit-snapshots/71e70e90066b5077bd128586f23867f590440e03/ -o node_modules/.cache/html-spec-indices.html
curl -fsSL https://www.w3.org/TR/SVG11/single-page.html -o node_modules/.cache/svg-spec.html
```

The [SVG 1.1 definitions](https://www.w3.org/TR/SVG11/single-page.html)
linked from each element summary determine which description applies.
Keep the W3C notice in `bin/svg-descriptions.ts` with the generated data.
