# Shiba Barista Latte Art Sprint

[![make.fun · u-anhtan7d123-shiba-barista-latte-art-sprint-ef81c17f](https://make.fun/badge/u-anhtan7d123-shiba-barista-latte-art-sprint-ef81c17f.svg)](https://make.fun/bounty/u-anhtan7d123-shiba-barista-latte-art-sprint-ef81c17f?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-shiba-barista-latte-art-sprint-ef81c17f)
[![rank](https://make.fun/badge/u-anhtan7d123-shiba-barista-latte-art-sprint-ef81c17f/rma-wav/shiba-barista-20261224/rank.svg)](https://make.fun/bounty/u-anhtan7d123-shiba-barista-latte-art-sprint-ef81c17f/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-shiba-barista-latte-art-sprint-ef81c17f)
[![reward](https://make.fun/badge/u-anhtan7d123-shiba-barista-latte-art-sprint-ef81c17f/rma-wav/shiba-barista-20261224/reward.svg)](https://make.fun/bounty/u-anhtan7d123-shiba-barista-latte-art-sprint-ef81c17f?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-shiba-barista-latte-art-sprint-ef81c17f)

One original picture, drawn entirely in code: a focused Shiba Inu barista —
teal flat cap and apron, red bowtie, brows knitted in concentration, a single
sweat drop of effort — carefully pouring steamed milk from a steel pitcher
into an oversized ceramic cup, where a white latte-art heart blooms over a
rosetta on the coffee. Warm cafe behind: menu board, pendant lamps, bunting,
an arched window with morning light, jars, a bean jar and a tiny plant on the
wooden counter, steam curling up beside the milk stream.

## Method

`main.ts` is pure TypeScript with no dependencies, no downloads and no
image-generation tools. It is a small per-pixel signed-distance painter:
ellipses, rounded rectangles, capsules, polygons and an implicit-curve heart,
each anti-aliased with a smoothstep edge, layered back-to-front with gradient
fills, soft glows and a warm vignette. The 1024×1024 frame is written by a
hand-rolled PNG encoder (own CRC32 table, `node:zlib` deflate, filter-0 rows).

The render is deterministic: two runs produce byte-identical output.

## Run

```sh
MAKEFUN_OUTPUT_DIR=/tmp/shiba-out node main.ts
# writes /tmp/shiba-out/entry.png (1024x1024)
```

Without `MAKEFUN_OUTPUT_DIR`, it writes to `/output/entry.png`.

## License

MIT — see [LICENSE](LICENSE).
