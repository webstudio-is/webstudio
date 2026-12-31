# Perf playground

```bash
bun create ./perf.tsx
rm -rf ./node_modules
rm bun.lock
rm package.json
bun --port 4002 '**/*.html'
```
