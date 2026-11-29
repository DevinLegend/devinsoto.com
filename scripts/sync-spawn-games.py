#!/usr/bin/env python3
"""Build games.json from Spawn's public creator feed.

Used by the local preview and, if published, by the GitHub Actions workflow
at .github/workflows/update-spawn-games.yml. Midnight Slice and Ashwreath
are always excluded. Clip URLs are not in the feed; they are reused from a
previous games.json (or spawn-games.json) and filled in from public JSON-LD
on each new game page.
"""
from __future__ import annotations

import json
import re
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

FEED_URL = (
    "https://www.spawn.co/api/feed"
    "?sort=recent&creatorUsername=obeylegend&limit=48"
)
EXCLUDED_TITLES = {"midnight slice", "ashwreath", "ashwreathe"}
EXCLUDED_SLUGS = {"midnight-slice", "ashwreath", "ashwreathe"}
USER_AGENT = "devinsoto.com games sync (https://devinsoto.com)"
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "games.json"
SEED_FILES = (OUT, ROOT / "spawn-games.json")


def fetch(url: str, timeout: int = 30) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=timeout) as res:
        return res.read()


def load_json(path: Path):
    if not path.is_file():
        return None
    try:
        return json.loads(path.read_text())
    except (OSError, json.JSONDecodeError):
        return None


def clip_index(*docs) -> dict:
    found = {}
    for doc in docs:
        if not doc:
            continue
        for game in doc.get("games") or []:
            slug = (game.get("slug") or "").strip()
            if not slug:
                continue
            prev = found.get(slug, {})
            clip = game.get("clip_url") or prev.get("clip_url")
            poster = game.get("clip_poster") or prev.get("clip_poster")
            if clip or poster:
                found[slug] = {"clip_url": clip, "clip_poster": poster}
    return found


def walk_ld(node, acc):
    if isinstance(node, dict):
        types = node.get("@type")
        if types:
            t = types if isinstance(types, list) else [types]
            if "VideoObject" in t:
                acc.append(node)
        for value in node.values():
            walk_ld(value, acc)
    elif isinstance(node, list):
        for item in node:
            walk_ld(item, acc)


def clips_from_game_page(url: str) -> dict:
    try:
        html = fetch(url, timeout=20).decode("utf-8", "replace")
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        print(f"clip scrape skipped for {url}: {exc}", file=sys.stderr)
        return {}
    acc = []
    for match in re.finditer(
        r'<script[^>]*type=["\']application/ld\+json["\'][^>]*>(.*?)</script>',
        html,
        flags=re.I | re.S,
    ):
        raw = match.group(1).strip()
        try:
            walk_ld(json.loads(raw), acc)
        except json.JSONDecodeError:
            continue
    if not acc:
        return {}
    video = acc[0]
    return {
        "clip_url": video.get("contentUrl") or "",
        "clip_poster": video.get("thumbnailUrl") or "",
    }


def excluded(name: str, slug: str) -> bool:
    return name.strip().lower() in EXCLUDED_TITLES or slug.strip().lower() in EXCLUDED_SLUGS


def normalize(item: dict, clips: dict) -> dict | None:
    inner = item.get("games") or {}
    profile = item.get("profiles") or {}
    name = (inner.get("name") or "").strip()
    slug = (inner.get("adventure_name") or "").strip()
    if not name or not slug or excluded(name, slug):
        return None
    username = (profile.get("username") or "obeylegend").strip() or "obeylegend"
    record = {
        "name": name,
        "slug": slug,
        "url": f"https://www.spawn.co/@{username}/{slug}",
        "play_count": int(item.get("play_count") or 0),
        "like_count": int(item.get("like_count") or 0),
        "comment_count": int(item.get("comment_count") or 0),
        "custom_thumbnail_url": item.get("custom_thumbnail_url") or "",
        "og_image_url": item.get("og_image_url") or "",
        "clip_url": "",
        "clip_poster": "",
        "posted_at": item.get("posted_at") or "",
        "last_published_at": item.get("last_published_at") or "",
    }
    cached = clips.get(slug) or {}
    record["clip_url"] = cached.get("clip_url") or ""
    record["clip_poster"] = cached.get("clip_poster") or ""
    if not record["clip_url"]:
        scraped = clips_from_game_page(record["url"])
        record["clip_url"] = scraped.get("clip_url") or ""
        record["clip_poster"] = record["clip_poster"] or scraped.get("clip_poster") or ""
        if record["clip_url"] or record["clip_poster"]:
            clips[slug] = {
                "clip_url": record["clip_url"],
                "clip_poster": record["clip_poster"],
            }
    return record


def catalog_signature(games: list) -> list:
    keys = (
        "name",
        "slug",
        "url",
        "play_count",
        "like_count",
        "comment_count",
        "custom_thumbnail_url",
        "og_image_url",
        "clip_url",
        "clip_poster",
    )
    return [{k: g.get(k) for k in keys} for g in games]


def main() -> int:
    print(f"Fetching {FEED_URL}")
    payload = json.loads(fetch(FEED_URL))
    if not payload.get("ok") or not isinstance(payload.get("games"), list):
        print("Spawn feed was not ok or was missing games[]", file=sys.stderr)
        return 1

    previous = [load_json(path) for path in SEED_FILES]
    clips = clip_index(*previous)
    games = []
    skipped = 0
    for item in payload["games"]:
        record = normalize(item, clips)
        if record is None:
            skipped += 1
            continue
        games.append(record)

    out = {
        "source": {
            "list": FEED_URL,
            "fetched_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        },
        "games": games,
    }

    existing = load_json(OUT)
    if existing and catalog_signature(existing.get("games") or []) == catalog_signature(games):
        print(f"games.json already current ({len(games)} games, {skipped} excluded). Not rewritten.")
        return 0

    OUT.write_text(json.dumps(out, indent=2) + "\n")
    print(f"Wrote {OUT} with {len(games)} games ({skipped} excluded).")
    for game in games:
        clip = "clip" if game["clip_url"] else "no-clip"
        print(f"  {game['slug']:24} plays={game['play_count']:<6} {clip}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
