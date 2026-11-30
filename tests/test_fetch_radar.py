import sys
from datetime import date
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))

from fetch_radar import build_query, clean, select_papers, short_authors, to_paper  # noqa: E402


def record(**overrides: object) -> dict:
    base = {
        "id": "123",
        "source": "MED",
        "title": "Polygenic scores and <i>brain</i> MRI.",
        "firstPublicationDate": "2026-11-20",
        "doi": "10.1/abc",
        "authorString": "Zhao X, Xie Z, Mi S, Wang M.",
        "journalInfo": {"journal": {"medlineAbbreviation": "Nat Genet", "title": "Nature genetics"}},
        "abstractText": "We &lt;b&gt;test&lt;/b&gt; things.",
    }
    return {**base, **overrides}


@pytest.mark.unit
def test_clean_strips_tags_and_double_escaped_entities() -> None:
    assert clean("&lt;i&gt;CNTN4:&lt;/i&gt; gene") == "CNTN4: gene"
    assert clean(None) == ""


@pytest.mark.unit
def test_short_authors() -> None:
    assert short_authors("A B, C D, E F, G H.") == "A B, C D, E F, et al."
    assert short_authors("A B.") == "A B"


@pytest.mark.unit
def test_to_paper_fields() -> None:
    p = to_paper(record())
    assert p is not None
    assert p.title == "Polygenic scores and brain MRI"
    assert p.url == "https://doi.org/10.1/abc"
    assert p.journal == "Nat Genet"
    assert p.highImpact and not p.preprint
    assert p.abstract == "We test things."


@pytest.mark.unit
def test_to_paper_preprint_and_fallback_url() -> None:
    p = to_paper(record(source="PPR", doi="", journalInfo=None, bookOrReportDetails={"publisher": "bioRxiv"}))
    assert p is not None and p.preprint
    assert p.url == "https://europepmc.org/article/PPR/123"


@pytest.mark.unit
def test_to_paper_rejects_bad_records() -> None:
    assert to_paper(record(title="")) is None
    assert to_paper(record(firstPublicationDate="2026")) is None


@pytest.mark.unit
def test_select_dedupes_and_sorts_newest_first() -> None:
    recs = [
        record(id="1", firstPublicationDate="2026-10-01", doi="10.1/old", title="Old brain GWAS"),
        record(id="2", firstPublicationDate="2026-11-01"),
        record(id="3", source="PMC", firstPublicationDate="2026-11-01"),  # same DOI as id=2
    ]
    out = select_papers(recs)
    assert [p.id for p in out] == ["MED:2", "MED:1"]


@pytest.mark.unit
def test_build_query_has_window() -> None:
    q = build_query(date(2026, 10, 1), date(2026, 11, 29))
    assert "FIRST_PDATE:[2026-10-01 TO 2026-11-29]" in q
    assert "TITLE:brain" in q and 'TITLE_ABS:"genome-wide"' in q
