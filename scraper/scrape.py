from __future__ import annotations

import argparse
import hashlib
import json
import re
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urljoin, urlparse
from urllib.request import Request, urlopen

from bs4 import BeautifulSoup

BASE_URL = "https://www.plonkit.net"
GUIDE_URL = f"{BASE_URL}/guide"
STATIC_PATHS = {
    "/",
    "/guide",
    "/maps",
    "/leaderboard",
    "/tools",
    "/donate",
    "/feedback",
    "/guide-editor",
    "/beginners-guide",
    "/changelog",
}

HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; GeoTipDailyScraper/1.0)"}


@dataclass(frozen=True)
class CountryPage:
    slug: str
    name: str
    code: str
    url: str


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Scrape Plonk It guide pages into tips.json"
    )
    parser.add_argument("--output", default="tips.json", help="Output JSON file")
    parser.add_argument(
        "--limit", type=int, default=0, help="Limit the number of pages for testing"
    )
    args = parser.parse_args()

    guide_payload = fetch_preloaded_data(GUIDE_URL)
    countries = discover_country_pages(guide_payload)
    if args.limit and args.limit > 0:
        countries = countries[: args.limit]

    tips: list[dict] = []
    seen_ids: set[str] = set()

    for index, country in enumerate(countries, start=1):
        page_payload = fetch_preloaded_data(country.url)
        page_tips = extract_tips(page_payload, country)
        for tip in page_tips:
            if tip["id"] in seen_ids:
                continue
            seen_ids.add(tip["id"])
            tips.append(tip)

        print(f"[{index}/{len(countries)}] {country.name}: {len(page_tips)} tips")

    tips.sort(
        key=lambda tip: (
            tip["country_name"].lower(),
            tip["category"].lower(),
            tip["title"].lower(),
        )
    )

    output_path = Path(args.output)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(
        json.dumps(tips, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(f"Wrote {len(tips)} tips to {output_path}")
    return 0


def fetch_html(url: str) -> str:
    request = Request(url, headers=HEADERS)
    with urlopen(request, timeout=60) as response:
        charset = response.headers.get_content_charset() or "utf-8"
        return response.read().decode(charset, errors="replace")


def fetch_preloaded_data(url: str) -> dict:
    html = fetch_html(url)
    match = re.search(
        r'<script id="__PRELOADED_DATA__" type="application/json">(.*?)</script>',
        html,
        re.S,
    )
    if not match:
        raise RuntimeError(f"No __PRELOADED_DATA__ payload found at {url}")
    return json.loads(match.group(1))


def discover_country_pages(guide_payload: dict) -> list[CountryPage]:
    countries: list[CountryPage] = []
    for item in guide_payload.get("data", []):
        slug = clean_text(item.get("slug", ""))
        title = clean_text(item.get("title", ""))
        code = clean_text(item.get("code", ""))
        if not slug or not title:
            continue

        path = f"/{slug}"
        if path in STATIC_PATHS:
            continue

        countries.append(
            CountryPage(slug=slug, name=title, code=code, url=f"{BASE_URL}/{slug}")
        )

    return countries


def extract_tips(page_payload: dict, country: CountryPage) -> list[dict]:
    public = page_payload.get("data", {}).get("public", {})
    steps = public.get("steps", [])
    tips: list[dict] = []

    for step_index, step in enumerate(steps, start=1):
        if step_index > 3:
            continue

        step_title = clean_text(step.get("title", "")) or f"Step {step_index}"
        category = step_title

        for item in step.get("items", []):
            kind = item.get("kind")

            if kind == "centeredText":
                category = (
                    flatten_text(item.get("data", {}).get("text", [])) or category
                )
                continue

            if kind != "tip":
                continue

            tip_data = item.get("data", {})
            body = flatten_text(tip_data.get("text", []))
            if not body or len(body) < 20:
                continue

            image = tip_data.get("image", {})
            image_url = (
                absolutize_url(image.get("imageUrl")) if image.get("imageUrl") else None
            )
            tip_category = category or step_title or country.name
            title = make_title(body, tip_category)
            tip_id = stable_id(country.slug, tip_category, body)

            tips.append(
                {
                    "id": tip_id,
                    "country_slug": country.slug,
                    "country_name": country.name,
                    "country_flag": code_to_flag(country.code),
                    "category": tip_category,
                    "difficulty": step_to_difficulty(step_index),
                    "title": title,
                    "body": body,
                    "image_url": image_url,
                    "source_url": country.url,
                }
            )

    return tips


def find_image_url(node) -> str | None:
    parent = getattr(node, "parent", None)
    if parent is not None:
        for sibling in parent.find_all(recursive=False):
            if sibling is node:
                break
            img = sibling.find("img", src=True) if hasattr(sibling, "find") else None
            if img and not is_small_icon(img.get("src", "")):
                return urljoin(BASE_URL, img["src"])

    for sibling in node.previous_siblings:
        if getattr(sibling, "name", None) in {"h2", "h3", "h4"}:
            break
        img = sibling.find("img", src=True) if hasattr(sibling, "find") else None
        if img and not is_small_icon(img.get("src", "")):
            return urljoin(BASE_URL, img["src"])

    return None


def is_small_icon(src: str) -> bool:
    lowered = src.lower()
    return any(
        marker in lowered
        for marker in ["/static/", "button.webp", "icon.webp", "logo", "favicon"]
    )


def step_to_difficulty(step: int) -> str:
    if step <= 1:
        return "beginner"
    if step == 2:
        return "intermediate"
    return "advanced"


def make_title(body: str, category: str) -> str:
    first_sentence = re.split(r"(?<=[.!?])\s+", body, maxsplit=1)[0]
    title = first_sentence.strip()
    if len(title) < 18:
        title = f"{category}: {body[:80].rstrip()}"
    return title[:120].rstrip()


def flatten_text(value) -> str:
    if isinstance(value, list):
        return clean_text(" ".join(str(part) for part in value if part))
    return clean_text(str(value or ""))


def absolutize_url(url: str) -> str:
    return urljoin(BASE_URL, url)


def stable_id(*parts: str) -> str:
    source = "|".join(part.strip().lower() for part in parts if part)
    digest = hashlib.sha1(source.encode("utf-8")).hexdigest()[:12]
    return re.sub(r"[^a-z0-9]+", "-", source)[:48].strip("-") + "-" + digest


def clean_text(value: str) -> str:
    return re.sub(r"\s+", " ", value or "").strip()


def code_to_flag(code: str) -> str:
    value = code.split("/")[0].strip().lower()
    if len(value) != 2 or not value.isalpha():
        return ""
    return chr(ord(value[0].upper()) + 127397) + chr(ord(value[1].upper()) + 127397)


if __name__ == "__main__":
    raise SystemExit(main())
