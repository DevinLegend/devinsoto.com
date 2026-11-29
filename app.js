/* DevinSoto.com — section tabs.
   Cards stay in the HTML, so every link works with JavaScript off.
   With JavaScript, the jump links become a tablist. */
(function () {
    var root = document.querySelector("[data-tabs]");
    if (!root) return;

    var tablist = root.querySelector("[data-tablist]");
    var tabs = Array.prototype.slice.call(root.querySelectorAll("[data-tab]"));
    var panels = Array.prototype.slice.call(root.querySelectorAll("[data-panel]"));
    if (!tablist || !tabs.length || !panels.length) return;

    var byId = {};
    panels.forEach(function (panel) {
        byId[panel.id] = panel;
    });

    tablist.setAttribute("role", "tablist");
    tablist.setAttribute("aria-orientation", "horizontal");

    tabs.forEach(function (tab) {
        var id = tab.getAttribute("data-tab");
        tab.id = "tab-" + id;
        tab.setAttribute("role", "tab");
        tab.setAttribute("aria-controls", id);
        var panel = byId[id];
        if (!panel) return;
        panel.setAttribute("role", "tabpanel");
        panel.setAttribute("aria-labelledby", tab.id);
        var heading = panel.querySelector(".hub__section-label");
        if (heading) heading.setAttribute("aria-hidden", "true");
    });

    function select(id, focusTab, updateHash) {
        if (!byId[id]) id = panels[0].id;
        document.documentElement.setAttribute("data-panel", id);

        tabs.forEach(function (tab) {
            var on = tab.getAttribute("data-tab") === id;
            tab.setAttribute("aria-selected", on ? "true" : "false");
            tab.tabIndex = on ? 0 : -1;
            if (on && focusTab) tab.focus();
        });

        panels.forEach(function (panel) {
            if (panel.id === id) panel.removeAttribute("hidden");
            else panel.setAttribute("hidden", "");
        });

        if (updateHash && history.pushState && location.hash !== "#" + id) {
            history.pushState(null, "", "#" + id);
        }
    }

    function idFromHash() {
        var id = (location.hash || "").replace(/^#/, "");
        return byId[id] ? id : panels[0].id;
    }

    select(idFromHash(), false, false);

    tabs.forEach(function (tab) {
        tab.addEventListener("click", function (event) {
            event.preventDefault();
            select(tab.getAttribute("data-tab"), false, true);
        });
    });

    tablist.addEventListener("keydown", function (event) {
        var index = tabs.indexOf(document.activeElement);
        if (index === -1) return;

        var next = -1;
        if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (index + 1) % tabs.length;
        else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (index - 1 + tabs.length) % tabs.length;
        else if (event.key === "Home") next = 0;
        else if (event.key === "End") next = tabs.length - 1;
        else if (event.key === " " || event.key === "Enter") {
            event.preventDefault();
            select(tabs[index].getAttribute("data-tab"), false, true);
            return;
        } else return;

        event.preventDefault();
        select(tabs[next].getAttribute("data-tab"), true, true);
    });

    window.addEventListener("popstate", function () {
        select(idFromHash(), false, false);
    });
})();


/* Games tiles: muted looping clip on desktop hover; first tap plays on
   touch, second tap opens the game. No autoplay when reduced motion is on.
   Play counts (and any new games) are refreshed from same-origin games.json,
   which a scheduled workflow can rebuild from the public Spawn feed.
   The hardcoded tiles in index.html stay as the no-JS/offline fallback.
   Midnight Slice and Ashwreath are never shown. */
(function () {
    var grid = document.querySelector(".game-grid");
    var tiles = document.querySelectorAll("[data-game-tile]");
    if (!grid && !tiles.length) return;

    var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var finePointer = window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    var current = null;
    var excludedTitle = /^(midnight\s*slice|ashwreath|ashwreathe)$/i;
    var excludedSlug = /^(midnight-slice|ashwreath|ashwreathe)$/i;

    function stop(tile) {
        if (!tile) return;
        tile.classList.remove("is-playing");
        var video = tile.querySelector(".game-tile__clip");
        if (video) {
            video.pause();
            try { video.currentTime = 0; } catch (e) {}
        }
        if (current === tile) current = null;
    }

    function play(tile) {
        if (reduce) return;
        if (current && current !== tile) stop(current);
        var video = tile.querySelector(".game-tile__clip");
        var src = tile.getAttribute("data-clip");
        if (!video || !src) return;
        if (!video.getAttribute("src")) {
            video.src = src;
        }
        tile.classList.add("is-playing");
        current = tile;
        var run = video.play();
        if (run && run.catch) run.catch(function () { tile.classList.remove("is-playing"); });
    }

    function bindArtFallback(img) {
        if (!img || img.getAttribute("data-fallback-bound") === "1") return;
        img.setAttribute("data-fallback-bound", "1");
        img.addEventListener("error", function () {
            var fb = img.getAttribute("data-fallback");
            if (!fb || img.dataset.fallbackUsed === "1") return;
            img.dataset.fallbackUsed = "1";
            img.src = fb;
        });
    }

    function bindTile(tile) {
        if (!tile || tile.getAttribute("data-bound") === "1") return;
        tile.setAttribute("data-bound", "1");
        bindArtFallback(tile.querySelector(".game-tile__art[data-fallback]"));
        if (reduce) return;
        tile.addEventListener("mouseenter", function () { play(tile); });
        tile.addEventListener("mouseleave", function () { stop(tile); });
        tile.addEventListener("focus", function () { play(tile); });
        tile.addEventListener("blur", function () { stop(tile); });
        if (!finePointer) {
            tile.addEventListener("click", function (event) {
                if (tile.classList.contains("is-playing")) return;
                event.preventDefault();
                play(tile);
            });
        }
    }

    function bindAll(root) {
        (root || document).querySelectorAll("[data-game-tile]").forEach(bindTile);
    }

    function slugFromHref(href) {
        var match = (href || "").match(/\/@[^/]+\/([^/?#]+)/);
        return match ? match[1] : "";
    }

    function tileSlug(tile) {
        return tile.getAttribute("data-slug") || slugFromHref(tile.getAttribute("href"));
    }

    function formatPlays(count) {
        var n = Math.round(Number(count));
        if (!isFinite(n) || n < 0) n = 0;
        if (n === 1) return "1 play";
        if (n < 1000) return n + " plays";
        var units = n < 1000000 ? 1000 : 1000000;
        var suffix = units === 1000 ? "K" : "M";
        var value = n / units;
        var rounded = value >= 10 ? String(Math.round(value)) : (Math.round(value * 10) / 10).toFixed(1).replace(/\.0$/, "");
        return rounded + suffix + " plays";
    }

    function setPlays(stat, count) {
        if (!stat) return;
        var n = Math.round(Number(count));
        if (!isFinite(n) || n < 0) n = 0;
        stat.textContent = formatPlays(n);
        stat.setAttribute("data-plays", String(n));
        stat.setAttribute("data-plays-from", "feed");
    }

    function markFeed(state) {
        document.documentElement.setAttribute("data-games-feed", state);
    }

    function isExcluded(game) {
        var name = (game && game.name) || "";
        var slug = (game && game.slug) || "";
        return excludedTitle.test(name.trim()) || excludedSlug.test(slug.trim());
    }

    function createTile(game) {
        var link = document.createElement("a");
        link.className = "game-tile";
        link.href = game.url || ("https://www.spawn.co/@obeylegend/" + game.slug);
        link.target = "_blank";
        link.rel = "noopener";
        link.setAttribute("data-game-tile", "");
        link.setAttribute("data-slug", game.slug || "");
        if (game.clip_url) link.setAttribute("data-clip", game.clip_url);

        var media = document.createElement("span");
        media.className = "game-tile__media";

        var img = document.createElement("img");
        img.className = "game-tile__art";
        img.src = game.custom_thumbnail_url || game.og_image_url || game.clip_poster || "";
        img.alt = "";
        img.width = 480;
        img.height = 480;
        img.loading = "eager";
        img.decoding = "async";
        var fallback = game.clip_poster || game.og_image_url || "";
        if (fallback && fallback !== img.src) img.setAttribute("data-fallback", fallback);

        var video = document.createElement("video");
        video.className = "game-tile__clip";
        video.muted = true;
        video.loop = true;
        video.setAttribute("playsinline", "");
        video.preload = "none";
        video.tabIndex = -1;
        video.setAttribute("aria-hidden", "true");
        if (game.clip_poster) video.setAttribute("poster", game.clip_poster);

        var icon = document.createElement("span");
        icon.className = "game-tile__play";
        icon.setAttribute("aria-hidden", "true");

        media.appendChild(img);
        media.appendChild(video);
        media.appendChild(icon);

        var meta = document.createElement("span");
        meta.className = "game-tile__meta";
        var title = document.createElement("span");
        title.className = "game-tile__title";
        title.textContent = game.name || game.slug || "";
        var stat = document.createElement("span");
        stat.className = "game-tile__stat";
        setPlays(stat, game.play_count);
        meta.appendChild(title);
        meta.appendChild(stat);

        link.appendChild(media);
        link.appendChild(meta);
        return link;
    }

    function applyFeed(games) {
        if (!grid) return;
        var existing = {};
        Array.prototype.forEach.call(grid.querySelectorAll("[data-game-tile]"), function (tile) {
            var slug = tileSlug(tile);
            if (slug) existing[slug] = tile;
        });

        var frag = document.createDocumentFragment();
        games.forEach(function (game) {
            if (!game || !game.slug || isExcluded(game)) return;
            var tile = existing[game.slug];
            if (tile) {
                setPlays(tile.querySelector(".game-tile__stat"), game.play_count);
                if (game.clip_url && !tile.getAttribute("data-clip")) {
                    tile.setAttribute("data-clip", game.clip_url);
                }
                frag.appendChild(tile);
                delete existing[game.slug];
            } else {
                tile = createTile(game);
                bindTile(tile);
                frag.appendChild(tile);
            }
        });

        grid.innerHTML = "";
        grid.appendChild(frag);
        markFeed("live");
    }

    bindAll(grid || document);
    document.addEventListener("visibilitychange", function () {
        if (document.hidden) stop(current);
    });

    var feed = window.fetch("games.json", { cache: "no-store" });
    if (!feed || !feed.then) return;
    feed.then(function (res) {
        if (!res || !res.ok) throw new Error("games.json " + (res && res.status));
        return res.json();
    }).then(function (data) {
        var list = data && data.games;
        if (!list || !list.length) throw new Error("empty catalog");
        var kept = list.filter(function (game) { return game && game.slug && !isExcluded(game); });
        if (!kept.length) throw new Error("no visible games");
        applyFeed(kept);
    }).catch(function () {
        markFeed("fallback");
    });
})();
