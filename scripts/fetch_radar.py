"""Fetch recent imaging-genetics papers from Europe PMC into data/radar.json.

Europe PMC indexes PubMed plus bioRxiv / medRxiv / Research Square preprints.
Run weekly by .github/workflows/radar.yml; can also be run by hand:

    python3 scripts/fetch_radar.py            # last 60 days
    python3 scripts/fetch_radar.py --days 90
"""

from __future__ import annotations

import argparse
import html
import json
import logging
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import asdict, dataclass
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

log = logging.getLogger("radar")

API = "https://www.ebi.ac.uk/europepmc/webservices/rest/search"
OUT = Path(__file__).resolve().parent.parent / "data" / "radar.json"
MAX_ITEMS = 80
MAX_ABSTRACT = 1800

# --- Topic definition: edit these lists to tune what the radar picks up. ---
# A paper must mention one IMAGING term in its title AND one GENETICS term in title/abstract.
IMAGING_TERMS = [
    '"imaging genetics"',
    "brain",
    "neuroimaging",
    "MRI",
    "cortical",
    '"white matter"',
    '"grey matter"',
    '"gray matter"',
    "hippocampal",
    '"imaging-derived"',
    '"brain age"',
]
GENETICS_TERMS = [
    "GWAS",
    '"genome-wide"',
    "polygenic",
    "heritability",
    '"Mendelian randomization"',
    '"genetic correlation"',
    '"genetic architecture"',
    '"genetic variants"',
]
HIGH_IMPACT = {
    "nature",
    "science",
    "cell",
    "neuron",
    "nat genet",
    "nat neurosci",
    "nat commun",
    "nat hum behav",
    "nat med",
    "nat rev neurol",
    "nat rev genet",
    "nat mental health",
    "nat aging",
    "mol psychiatry",
    "biol psychiatry",
    "am j hum genet",
    "jama psychiatry",
    "jama neurol",
    "lancet psychiatry",
    "lancet neurol",
    "proc natl acad sci u s a",
    "sci adv",
    "elife",
    "neuroimage",
    "cell genom",
    "genome biol",
    "brain",
    "am j psychiatry",
}
PREPRINT_SERVERS = {"biorxiv", "medrxiv", "research square", "ssrn", "arxiv", "preprints.org"}


@dataclass(frozen=True)
class Paper:
    id: str
    title: str
    authors: str
    journal: str
    year: str
    date: str
    url: str
    doi: str
    abstract: str
    preprint: bool
    highImpact: bool  # noqa: N815 — JSON field consumed by the web page


def build_query(start: date, end: date) -> str:
    imaging = " OR ".join(f"TITLE:{t}" for t in IMAGING_TERMS)
    genetics = " OR ".join(f"TITLE_ABS:{t}" for t in GENETICS_TERMS)
    return f"({imaging}) AND ({genetics}) AND FIRST_PDATE:[{start.isoformat()} TO {end.isoformat()}]"


def clean(text: str | None) -> str:
    """Strip HTML tags/entities (Europe PMC titles contain <i>, &lt;i&gt; ...)."""
    if not text:
        return ""
    for _ in range(2):  # entities are sometimes double-escaped
        text = html.unescape(text)
    text = re.sub(r"<[^>]+>", "", text)
    return re.sub(r"\s+", " ", text).strip()


def short_authors(author_string: str, keep: int = 3) -> str:
    names = [a.strip() for a in clean(author_string).rstrip(".").split(",") if a.strip()]
    return ", ".join(names[:keep]) + (", et al." if len(names) > keep else "")


def journal_of(record: dict[str, Any]) -> str:
    info = record.get("journalInfo") or {}
    title = (info.get("journal") or {}).get("medlineAbbreviation") or (info.get("journal") or {}).get("title")
    return clean(
        title or record.get("journalTitle") or (record.get("bookOrReportDetails") or {}).get("publisher")
    )


def to_paper(record: dict[str, Any]) -> Paper | None:
    title = clean(record.get("title")).rstrip(".")
    pub_date = record.get("firstPublicationDate") or ""
    if not title or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", pub_date):
        return None
    doi = (record.get("doi") or "").strip()
    source = record.get("source", "")
    rec_id = record.get("id", "")
    url = f"https://doi.org/{doi}" if doi else f"https://europepmc.org/article/{source}/{rec_id}"
    journal = journal_of(record)
    preprint = source == "PPR" or journal.lower() in PREPRINT_SERVERS
    abstract = clean(record.get("abstractText"))
    if len(abstract) > MAX_ABSTRACT:
        abstract = abstract[:MAX_ABSTRACT].rsplit(" ", 1)[0] + " …"
    return Paper(
        id=f"{source}:{rec_id}",
        title=title,
        authors=short_authors(record.get("authorString", "")),
        journal=journal,
        year=pub_date[:4],
        date=pub_date,
        url=url,
        doi=doi,
        abstract=abstract,
        preprint=preprint,
        highImpact=journal.lower().rstrip(".") in HIGH_IMPACT,
    )


def dedupe_key(p: Paper) -> str:
    return p.doi.lower() or re.sub(r"[^a-z0-9]", "", p.title.lower())


def select_papers(records: list[dict[str, Any]], limit: int = MAX_ITEMS) -> list[Paper]:
    """Convert, de-duplicate (MED vs PMC copies), newest first."""
    seen: set[str] = set()
    papers: list[Paper] = []
    for paper in filter(None, map(to_paper, records)):
        key = dedupe_key(paper)
        if key in seen:
            continue
        seen.add(key)
        papers.append(paper)
    papers.sort(key=lambda p: (p.date, p.highImpact), reverse=True)
    return papers[:limit]


def fetch(query: str, page_size: int = 100, retries: int = 5) -> list[dict[str, Any]]:
    # Note: Europe PMC returns 503 when `sort` is combined with this query, so we sort locally.
    params = urllib.parse.urlencode(
        {"query": query, "format": "json", "pageSize": page_size, "resultType": "core"}
    )
    req = urllib.request.Request(f"{API}?{params}", headers={"User-Agent": "journal-club-radar/1.0"})
    for attempt in range(1, retries + 1):
        try:
            with urllib.request.urlopen(req, timeout=120) as res:
                data = json.load(res)
            return data.get("resultList", {}).get("result", [])
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
            wait = 10 * attempt
            log.warning("attempt %d/%d failed (%s); retrying in %ds", attempt, retries, exc, wait)
            time.sleep(wait)
    raise RuntimeError("Europe PMC unavailable after retries")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--days", type=int, default=60, help="look-back window in days")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")

    end = date.today()
    query = build_query(end - timedelta(days=args.days), end)
    papers = select_papers(fetch(query))
    payload = {
        "updated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "source": "Europe PMC (PubMed, bioRxiv, medRxiv, Research Square)",
        "windowDays": args.days,
        "papers": [asdict(p) for p in papers],
    }
    OUT.write_text(json.dumps(payload, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    log.info("wrote %d papers to %s", len(papers), OUT)


if __name__ == "__main__":
    main()
