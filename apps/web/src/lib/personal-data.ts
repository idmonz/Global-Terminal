import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { asRecordArray, fixtureDefinitionForKey, isRecord, type FixtureKey } from "./contracts";
import { loadStaticFixture, rowsForFixture } from "./fixtures";
import {
  eventsFrom,
  evidence,
  num,
  str,
  universe,
  type DeskData,
  type Instrument,
  type Series,
} from "./personal";

async function packed() {
  const file = JSON.parse(
    await readFile(path.resolve(process.cwd(), "../../static/orbit-v1.json"), "utf8"),
  );
  const { provenance, ...body } = file;
  if (
    provenance.mode !== "synthetic" ||
    !provenance.rights.display ||
    body.schema_version !== 1 ||
    createHash("sha256").update(JSON.stringify(body)).digest("hex") !== provenance.dataset_hash
  )
    throw Error("Integrity failure");
  return file as {
    instruments: Record<string, { currency: string; series: Series }>;
    clock: string;
    provenance: { dataset_hash: string };
  };
}
export async function personalData(): Promise<DeskData> {
  const load = (key: FixtureKey) => loadStaticFixture(fixtureDefinitionForKey(key));
  const [book, scenarios, sources] = await Promise.all([
    packed().catch(() => null),
    readFile(path.resolve(process.cwd(), "../../static/orbit-world-v1.json"), "utf8")
      .then((s) => asRecordArray(JSON.parse(s)))
      .catch(() => null),
    Promise.all([
      load("symbol-workstation"),
      load("watchlist-desk"),
      load("daily-brief"),
      load("attention-desk"),
      load("map-news-event-fusion"),
      load("portfolio-risk"),
      load("research-memory"),
      load("war-room-map"),
    ]),
  ]);
  const [symbols, watchlist, brief, attention, fusion, portfolio, memory, world] =
    sources.map(rowsForFixture);
  const map = sources[4].envelope?.data;
  const instruments = symbols.flatMap((row): Instrument[] => {
    if (!isRecord(row.identity)) return [];
    const symbol = str(row.identity.symbol),
      kind = row.identity.asset_class;
    if (!universe.includes(symbol) || (kind !== "crypto" && kind !== "equity" && kind !== "etf"))
      return [];
    const data = book?.instruments[symbol];
    function panel(key: string, label: string) {
      const v = row[key];
      if (!isRecord(v)) return [];
      const fields = isRecord(v.metrics)
        ? Object.entries(v.metrics).filter(([, x]) => num(x) !== null)
        : [];
      const title =
        label +
        " · " +
        (fields.length
          ? fields.map(([k, x]) => k + " " + x).join(" · ")
          : str(v.availability) || "Unavailable");
      return [
        {
          ...evidence(v, symbol + ":" + key, title),
          links: [symbol],
          why: "Symbol Workstation · " + symbol,
        },
      ];
    }
    return [
      {
        ...evidence(
          {
            provider: "ORBIT v1",
            source_url: "scripts/export_orbit.py",
            source_status: "Synthetic fixture",
            linked_symbols: [symbol],
          },
          symbol,
          symbol,
        ),
        symbol,
        kind,
        bars: [],
        name: str(row.identity.name),
        currency: data?.currency ?? "",
        price: null,
        change: null,
        watched: watchlist.some((x) => x.symbol === symbol),
        series: data?.series ?? {},
        effective: "",
        hash: book?.provenance.dataset_hash ?? "",
        panels: {
          Derivatives: panel("crypto_derivatives", "Derivatives"),
          Financials: [
            ...panel("financial_context", "Financials"),
            ...panel("fundamentals", "Fundamentals"),
          ],
          News: panel("exact_news", "Exact symbol news"),
        },
      },
    ];
  });
  const template = JSON.parse(
    await readFile(path.resolve(process.cwd(), "../../static/strategy-v1.schema.json"), "utf8"),
  ).examples[0];
  return {
    template,
    instruments,
    clock: book?.clock ?? "",
    events: eventsFrom([...world, ...fusion, ...(scenarios ?? [])]),
    brief: brief.map((r) => evidence(r, str(r.claim_id), str(r.statement))),
    attention: attention.map((r) => ({
      ...evidence(r, str(r.origin_id), str(r.title)),
      links: isRecord(r.subject) && str(r.subject.symbol) ? [str(r.subject.symbol)] : [],
    })),
    portfolio: portfolio.map((r) => ({
      ...evidence(
        r,
        str(r.holding_id),
        str(r.symbol) +
          " · " +
          (num(r.weight) === null ? "Unknown weight" : (Number(r.weight) * 100).toFixed(1) + "% weight"),
      ),
      links: [str(r.symbol)],
      why: "Fictional portfolio · separate valuation snapshot",
    })),
    memory: memory.map((r) =>
      evidence(
        { ...r, provider: "Research Memory", source_status: "demo", observed_at: r.created_at },
        str(r.memory_id),
        str(r.title),
      ),
    ),
    news: asRecordArray(isRecord(map) ? map.news_rows : []).map((r, i) =>
      evidence(r, "market-news-" + i, str(r.title)),
    ),
    gaps: [
      ...sources.filter((f) => !f.envelope).map((f) => f.definition.key),
      ...(!book ? ["OHLCV integrity"] : []),
      ...(!scenarios ? ["World scenarios"] : []),
    ],
  };
}
