/* Fam Bash Pickems live board.
   Fetches GET /api/games?board=1 (Turso + ESPN) and fully rebuilds the standings + picks
   tables from it. When the week has no entries the standings are empty. */
(function () {
  "use strict";
  var cfg = window.PICKEMS_LIVE || {};
  var URL_ = cfg.url || "/api/games?board=1";
  var EVERY = cfg.interval || 60000;
  var timer = null, busy = false;
  // Weeks with no champion. Week 9: the site was down, so the only saved row is a void test entry.
  var BYE_WEEKS = {9: "BYE WEEK — the whole league was on bye"};
  // Weeks 1–4 have Hall champions only. Turso has no slate (board returns 404).
  var NO_BOARD = {1: true, 2: true, 3: true, 4: true};
  var reqGen = 0;
  function weekFromLocation() {
    var m = /[?&]week=(\d+)/.exec(location.search);
    var n = m ? Number(m[1]) : 0;
    return n >= 1 && n <= 30 ? n : 0;
  }
  var viewing = weekFromLocation();
  var applied = null;
  var pushNext = false;

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  // Same cutover as lib/schedule.js: $10 through Week 14, $20 in Week 15, $50 from Week 16.
  // Flip SEASON_OVER to false next season (and in lib/schedule.js) to reopen picks.
  var SEASON_OVER = true;
  function entryFee(week) {
    var n = Number(week);
    if (n >= 16) return 50;
    return n >= 15 ? 20 : 10;
  }
  function isSeasonOver(b) {
    if (b && typeof b.season_over === "boolean") return b.season_over;
    return SEASON_OVER;
  }
  function shownFee(b) {
    var n = Number(b && b.fee);
    return n > 0 ? n : entryFee(b && b.week);
  }

  function ensureCta(fee) {
    var card = $("#status-card");
    if (!card) return;
    var cta = card.querySelector(".cta");
    if (document.body.classList.contains("season-over")) {
      if (cta) cta.hidden = true;
      return;
    }
    if (cta) cta.hidden = false;
    if (!cta) {
      var banner = card.querySelector(".lockbanner");
      cta = document.createElement("a");
      cta.className = "cta";
      cta.href = "/submit";
      cta.appendChild(document.createTextNode("Make your picks"));
      cta.appendChild(document.createElement("span"));
      if (banner && banner.nextSibling) {
        banner.parentNode.insertBefore(cta, banner.nextSibling);
      } else if (banner) {
        banner.parentNode.appendChild(cta);
      } else {
        card.appendChild(cta);
      }
    }
    var sub = cta.querySelector("span");
    if (sub) sub.textContent = "$" + (Number(fee) || 10) + " entry · free to edit until lock";
  }

  function setHook(name, text) {
    $$('[data-hook="' + name + '"]').forEach(function (el) { el.textContent = text == null ? "" : String(text); });
  }

  function clearRows(tbody) {
    if (!tbody) return;
    var tmpl = tbody.querySelector("template");
    var nodes = Array.prototype.slice.call(tbody.childNodes);
    nodes.forEach(function (n) { if (n !== tmpl && n.nodeType === 1) tbody.removeChild(n); });
  }

  function rebuildStandings(b) {
    var card = $("#standings");
    if (!card) return;
    var tbody = card.querySelector("tbody");
    if (!tbody) return;
    clearRows(tbody);
    var players = b.players || [];
    if (!players.length) {
      var empty = document.createElement("tr");
      var td = document.createElement("td");
      td.colSpan = 5;
      td.style.textAlign = "center";
      td.style.padding = "18px";
      td.style.color = "#d6c4a8";
      td.textContent = "No entries yet this week";
      empty.appendChild(td);
      tbody.appendChild(empty);
      return;
    }
    var fee = shownFee(b);
    var gamesFinal = (b.status && b.status.games_final) || 0;
    players.forEach(function (p) {
      var tr = document.createElement("tr");
      if (p.leader) tr.classList.add("lead");
      if (p.void) tr.classList.add("void");
      if (!p.paid && !p.void) tr.classList.add("unpaid");
      tr.setAttribute("data-player", p.key || "");
      tr.setAttribute("data-rank", p.rank || "");
      tr.setAttribute("data-leader", p.leader ? "true" : "false");
      var sameRank = players.filter(function (x) { return x.rank === p.rank; }).length;
      var rankTxt = (sameRank > 1 ? "T" : "") + (p.rank || "");

      var tdRk = document.createElement("td");
      tdRk.className = "rk";
      var sp = document.createElement("span");
      sp.className = "rkt";
      sp.textContent = rankTxt;
      tdRk.appendChild(sp);
      tr.appendChild(tdRk);

      var tdWho = document.createElement("td");
      tdWho.className = "who";
      tdWho.title = p.display || p.name || "";
      tdWho.appendChild(document.createTextNode(p.name || ""));
      if (p.tag) {
        var tag = document.createElement("span");
        tag.className = "tag";
        tag.textContent = p.tag;
        tdWho.appendChild(document.createTextNode(" "));
        tdWho.appendChild(tag);
      }
      tr.appendChild(tdWho);

      var tdSc = document.createElement("td");
      tdSc.className = "num sc";
      var bEl = document.createElement("b");
      bEl.setAttribute("data-hook", "score");
      bEl.setAttribute("data-player", p.key || "");
      bEl.textContent = p.score || 0;
      tdSc.appendChild(bEl);
      var of = document.createElement("span");
      of.className = "of";
      of.appendChild(document.createTextNode("/"));
      var gf = document.createElement("span");
      gf.setAttribute("data-hook", "games-final");
      gf.textContent = gamesFinal;
      of.appendChild(gf);
      tdSc.appendChild(of);
      tr.appendChild(tdSc);

      var tdTb = document.createElement("td");
      tdTb.className = "num tbc";
      tdTb.textContent = p.tiebreaker != null ? p.tiebreaker : "\u2014";
      tr.appendChild(tdTb);

      var tdPaid = document.createElement("td");
      tdPaid.className = "pdc";
      tdPaid.setAttribute("data-fee", fee);
      var badge = document.createElement("span");
      if (p.void) { badge.className = "void"; badge.textContent = "VOID"; }
      else if (p.paid) { badge.className = "paid"; badge.textContent = "\u2713 paid"; }
      else { badge.className = "owe"; badge.textContent = "owes $" + fee; }
      tdPaid.appendChild(badge);
      tr.appendChild(tdPaid);

      tbody.appendChild(tr);
    });
  }

  function rebuildPicks(b) {
    var sec = $("#sec-picks");
    if (!sec) return;
    var table = sec.querySelector("table");
    if (!table) return;
    var thead = table.querySelector("thead tr");
    var tbody = table.querySelector("tbody");
    if (!thead || !tbody) return;
    var first = thead.querySelector("th:not([data-game])");
    while (thead.lastChild && thead.lastChild !== first) thead.removeChild(thead.lastChild);
    (b.games || []).forEach(function (g) {
      var th = document.createElement("th");
      th.setAttribute("data-game", g.key);
      th.setAttribute("data-when", g.when || "");
      th.className = "g" + (g.is_monday ? " mon" : "");
      th.appendChild(document.createTextNode(g.matchup || g.key));
      var sub = document.createElement("div");
      sub.className = "sub";
      if (g.status === "final" && g.score) sub.textContent = g.score + " F";
      else if (g.status === "live") {
        if (g.away_score != null && g.home_score != null) sub.appendChild(document.createTextNode(g.away_score + "–" + g.home_score + " "));
        var clk = document.createElement("b");
        clk.className = "live";
        clk.textContent = g.clock || "LIVE";
        sub.appendChild(clk);
      } else sub.textContent = g.when || "";
      th.appendChild(sub);
      thead.appendChild(th);
    });
    var tbTh = document.createElement("th"); tbTh.textContent = "TB"; thead.appendChild(tbTh);
    var totTh = document.createElement("th"); totTh.className = "b tot"; totTh.textContent = "Tot"; thead.appendChild(totTh);

    clearRows(tbody);
    var players = b.players || [];
    if (!players.length) {
      var empty = document.createElement("tr");
      var td = document.createElement("td");
      td.colSpan = (b.games || []).length + 3;
      td.style.textAlign = "center";
      td.style.padding = "18px";
      td.style.color = "#d6c4a8";
      td.textContent = "No picks yet";
      empty.appendChild(td);
      tbody.appendChild(empty);
      return;
    }
    players.forEach(function (p) {
      var tr = document.createElement("tr");
      if (p.leader) tr.classList.add("lead");
      tr.setAttribute("data-player", p.key || "");
      var who = document.createElement("td");
      who.className = "who";
      who.title = p.display || p.name || "";
      var nm = document.createElement("span");
      nm.className = "nm";
      nm.textContent = p.name || "";
      who.appendChild(nm);
      if (p.tag) {
        var tag = document.createElement("span");
        tag.className = "tag";
        tag.textContent = p.tag;
        who.appendChild(tag);
      }
      var scb = document.createElement("span");
      scb.className = "scb";
      scb.textContent = p.score || 0;
      who.appendChild(scb);
      tr.appendChild(who);
      (b.games || []).forEach(function (g) {
        var td = document.createElement("td");
        var pk = (p.picks || {})[g.key] || {};
        td.className = pk.cls || "pick-pending";
        td.setAttribute("data-player", p.key || "");
        td.setAttribute("data-game", g.key);
        td.textContent = pk.text || "";
        tr.appendChild(td);
      });
      var tb = document.createElement("td");
      tb.className = "num pick-tb";
      tb.textContent = p.tiebreaker != null ? p.tiebreaker : "\u2014";
      tr.appendChild(tb);
      var tot = document.createElement("td");
      tot.className = "num b tot";
      var sp = document.createElement("span");
      sp.setAttribute("data-hook", "score");
      sp.textContent = p.score || 0;
      tot.appendChild(sp);
      tr.appendChild(tot);
      tbody.appendChild(tr);
    });
  }

  // .announce[data-until-week="N"] stays until the live week reaches N. A missing week leaves the page's default.
  function syncAnnounce(week) {
    var n = Number(week);
    if (!n) return;
    $$(".announce[data-until-week]").forEach(function (el) {
      var until = Number(el.getAttribute("data-until-week"));
      if (!until) return;
      el.hidden = n >= until;
    });
  }

  function apply(b) {
    if (!b || !b.status) return;
    syncAnnounce(b.current_week);
    var over = isSeasonOver(b);
    document.body.classList.toggle("season-over", over);
    var wrap = $(".announce.wrapup");
    if (wrap) wrap.hidden = !over;
    var recap = $("#season-recap");
    if (recap) recap.hidden = !over;
    var donors = $("#season-donors");
    if (donors) donors.hidden = !over;
    if (over) $$(".announce[data-until-week]").forEach(function (el) { el.hidden = true; });
    else $$(".announce[data-until-week]").forEach(function (el) { el.hidden = false; });
    if (!over) syncAnnounce(b.current_week);
    var st = b.status, text = st.text || {};
    var card = $("#status-card");
    if (card) {
      if (st.state) card.setAttribute("data-state", st.state);
      if (st.week) card.setAttribute("data-week", st.week);
      card.setAttribute("data-submit", st.submit_open ? "open" : "closed");
      card.setAttribute("data-picks", st.picks_locked ? "locked" : "open");
    }
    setHook("updated", text.updated || "");
    setHook("games-final", st.games_final);
    setHook("payout", text.payout || ("$" + (st.payout || 0)));
    setHook("entries", text.entries || ((st.entries || 0) + " entries"));
    setHook("leader-short", text.leader_short || "\u2014");
    setHook("leader", text.leader || "\u2014");
    setHook("lock", text.lock || "");
    setHook("pot", text.pot || "");
    var meta = $(".meta");
    if (meta && b.week) {
      var first = meta.childNodes[0];
      if (first && first.nodeType === 3) first.textContent = "Week " + b.week + " \u00b7 " + (b.year || "");
    }
    // ---- week labels (replace any hard-coded Week N) ----
    var wk = b.week;
    if (wk) {
      document.title = "Fam Bash Pickems · Week " + wk;
      var meta = $(".meta");
      if (meta) {
        var first = meta.childNodes[0];
        if (first && first.nodeType === 3) {
          first.textContent = over && (!b.current_week || wk === b.current_week)
            ? ((b.year || "2026") + " season complete")
            : ("Week " + wk + " · " + (b.year || ""));
        }
      }
      var eyebrow = $(".eyebrow span:last-child");
      if (eyebrow) {
        var gf = (st.games_final != null ? st.games_final : 0);
        var gt = (st.games_total != null ? st.games_total : 0);
        eyebrow.innerHTML = "Week " + wk + " · <span data-hook=\"games-final\">" + gf + "</span> of " + gt + " final";
      }
      var hype = $(".hype");
      if (hype) {
        if (BYE_WEEKS[wk]) hype.textContent = BYE_WEEKS[wk] + ". No champion and no payout.";
        else if (over) hype.textContent = "🏁 That's a wrap on the 2026 season. Thanks for playing — see you next year!";
        else hype.innerHTML = "👀 Your name could be next. Week " + wk + " champ gets <b>$" + (st.payout || 0) + "</b>. Who\'s taking it? 💰";
      }
      if (over || (b.current_week && wk !== b.current_week && card)) {
        if (card) card.setAttribute("data-submit", "closed");
      }
    }
    document.body.classList.remove("no-board");
    syncNav(b);
    ensureCta(shownFee(b));
    rebuildStandings(b);
    rebuildPicks(b);
    try { ensureHall(b); } catch (e) { /* a hall glitch must not freeze the board */ }
    try { document.dispatchEvent(new CustomEvent("pickems:board", {detail: b})); } catch (e) {}
  }

  function ensureHall() {
    var hall = $(".hall table");
    if (!hall) return;
    if (!hall.querySelector("[data-wk=\"8\"]")) {
      var row = document.createElement("tr");
      row.setAttribute("data-wk", "8");
      row.innerHTML = "<td class=\"wk\">Wk 8</td><td class=\"who\" title=\"Mario (Niños Bonitos)\"><span class=\"hrow\"><span class=\"cup\" aria-hidden=\"true\">🏆</span><b class=\"nm\">Mario</b></span><span class=\"tag\">Niños Bonitos</span></td><td class=\"num\">12/14<span class=\"hnote\">won TB (41 vs 28)</span></td><td class=\"num cash\">$100<span class=\"dim\">10 entries</span></td>";
      var firstData = hall.querySelector("tbody tr") || hall.querySelector("tr:not(:first-child)");
      if (firstData && firstData.parentNode) firstData.parentNode.insertBefore(row, firstData);
      else (hall.querySelector("tbody") || hall).appendChild(row);
      var tot = hall.querySelector("tr.tot .cash");
      if (tot) tot.textContent = "$830";
    }
    if (!hall.querySelector("[data-wk=\"10\"]")) {
      var row10 = document.createElement("tr");
      row10.setAttribute("data-wk", "10");
      row10.innerHTML = "<td class=\"wk\">Wk 10</td><td class=\"who\" title=\"Nick (Cool Cats)\"><span class=\"hrow\"><span class=\"cup\" aria-hidden=\"true\">🏆</span><b class=\"nm\">Nick</b></span><span class=\"tag\">Cool Cats</span></td><td class=\"num\">12/14<span class=\"hnote\">won outright</span></td><td class=\"num cash\">$60<span class=\"dim\">6 entries</span></td>";
      var top = hall.querySelector("tr[data-wk]") || hall.querySelector("tr.tot");
      if (top && top.parentNode) top.parentNode.insertBefore(row10, top);
      else (hall.querySelector("tbody") || hall).appendChild(row10);
      var tot10 = hall.querySelector("tr.tot .cash");
      if (tot10) tot10.textContent = "$890";
    }
    if (!hall.querySelector("[data-wk=\"11\"]")) {
      var row11 = document.createElement("tr");
      row11.setAttribute("data-wk", "11");
      row11.innerHTML = "<td class=\"wk\">Wk 11</td><td class=\"who\" title=\"MRod (The one kidney man)\"><span class=\"hrow\"><span class=\"cup\" aria-hidden=\"true\">🏆</span><b class=\"nm\">MRod</b></span><span class=\"tag\">The one kidney man</span></td><td class=\"num\">10/13<span class=\"hnote\">won outright</span></td><td class=\"num cash\">$60<span class=\"dim\">7 entries</span></td>";
      var top11 = hall.querySelector("tr[data-wk]") || hall.querySelector("tr.tot");
      if (top11 && top11.parentNode) top11.parentNode.insertBefore(row11, top11);
      else (hall.querySelector("tbody") || hall).appendChild(row11);
      var tot11 = hall.querySelector("tr.tot .cash");
      if (tot11) tot11.textContent = "$950";
    }
    if (!hall.querySelector("[data-wk=\"12\"]")) {
      var row12 = document.createElement("tr");
      row12.setAttribute("data-wk", "12");
      row12.innerHTML = "<td class=\"wk\">Wk 12</td><td class=\"who\" title=\"Andy (Comish)\"><span class=\"hrow\"><span class=\"cup\" aria-hidden=\"true\">🏆</span><b class=\"nm\">Andy</b></span><span class=\"tag\">Comish</span></td><td class=\"num\">10/16<span class=\"hnote\">won outright</span></td><td class=\"num cash\">$70<span class=\"dim\">7 entries</span></td>";
      var top12 = hall.querySelector("tr[data-wk]") || hall.querySelector("tr.tot");
      if (top12 && top12.parentNode) top12.parentNode.insertBefore(row12, top12);
      else (hall.querySelector("tbody") || hall).appendChild(row12);
      var tot12 = hall.querySelector("tr.tot .cash");
      if (tot12) tot12.textContent = "$1020";
    }
    if (!hall.querySelector("[data-wk=\"13\"]")) {
      var row13 = document.createElement("tr");
      row13.setAttribute("data-wk", "13");
      row13.innerHTML = "<td class=\"wk\">Wk 13</td><td class=\"who\" title=\"MRod (Kidney guy)\"><span class=\"hrow\"><span class=\"cup\" aria-hidden=\"true\">🏆</span><b class=\"nm\">MRod</b></span><span class=\"tag\">Kidney guy</span></td><td class=\"num\">9/14<span class=\"hnote\">won TB (45 vs 49)</span></td><td class=\"num cash\">$80<span class=\"dim\">8 entries</span></td>";
      var top13 = hall.querySelector("tr[data-wk]") || hall.querySelector("tr.tot");
      if (top13 && top13.parentNode) top13.parentNode.insertBefore(row13, top13);
      else (hall.querySelector("tbody") || hall).appendChild(row13);
      var tot13 = hall.querySelector("tr.tot .cash");
      if (tot13) tot13.textContent = "$1100";
    }
    if (!hall.querySelector("[data-wk=\"14\"]")) {
      var row14 = document.createElement("tr");
      row14.setAttribute("data-wk", "14");
      row14.innerHTML = "<td class=\"wk\">Wk 14</td><td class=\"who\" title=\"Mario (Niños Bonitos)\"><span class=\"hrow\"><span class=\"cup\" aria-hidden=\"true\">🏆</span><b class=\"nm\">Mario</b></span><span class=\"tag\">Niños Bonitos</span></td><td class=\"num\">12/15<span class=\"hnote\">won outright</span></td><td class=\"num cash\">$80<span class=\"dim\">8 entries</span></td>";
      var top14 = hall.querySelector("tr[data-wk]") || hall.querySelector("tr.tot");
      if (top14 && top14.parentNode) top14.parentNode.insertBefore(row14, top14);
      else (hall.querySelector("tbody") || hall).appendChild(row14);
      var tot14 = hall.querySelector("tr.tot .cash");
      if (tot14) tot14.textContent = "$1180";
    }
    if (!hall.querySelector("[data-wk=\"15\"]")) {
      var row15 = document.createElement("tr");
      row15.setAttribute("data-wk", "15");
      row15.innerHTML = "<td class=\"wk\">Wk 15</td><td class=\"who\" title=\"Mario (Niños Bonitos)\"><span class=\"hrow\"><span class=\"cup\" aria-hidden=\"true\">🏆</span><b class=\"nm\">Mario</b></span><span class=\"tag\">Niños Bonitos</span></td><td class=\"num\">10/16<span class=\"hnote\">won outright</span></td><td class=\"num cash\">$140<span class=\"dim\">7 entries</span></td>";
      placeHallRow(hall, row15, 15);
      var tot15 = hall.querySelector("tr.tot .cash");
      if (tot15) tot15.textContent = "$1320";
    }
    if (!hall.querySelector("[data-wk=\"16\"]")) {
      var row16 = document.createElement("tr");
      row16.setAttribute("data-wk", "16");
      row16.innerHTML = "<td class=\"wk\">Wk 16</td><td class=\"who\" title=\"Andy (Comish)\"><span class=\"hrow\"><span class=\"cup\" aria-hidden=\"true\">🏆</span><b class=\"nm\">Andy</b></span><span class=\"tag\">Comish</span></td><td class=\"num\">10/16<span class=\"hnote\">won outright</span></td><td class=\"num cash\">$100<span class=\"dim\">2 entries</span></td>";
      placeHallRow(hall, row16, 16);
      var tot16 = hall.querySelector("tr.tot .cash");
      if (tot16) tot16.textContent = "$1420";
    }
    Object.keys(BYE_WEEKS).forEach(function (wk) {
      if (hall.querySelector("[data-wk=\"" + wk + "\"]")) return;
      var row = document.createElement("tr");
      row.setAttribute("data-wk", wk);
      row.setAttribute("data-bye", "1");
      row.innerHTML = "<td class=\"wk\">Wk " + wk + "</td><td class=\"who\" title=\"Bye week\"><span class=\"hrow\"><span class=\"cup\" aria-hidden=\"true\">🏈</span><b class=\"nm\">BYE WEEK</b></span><span class=\"tag\">the whole league was on bye</span></td><td class=\"num\">—<span class=\"hnote\">site outage</span></td><td class=\"num\">—<span class=\"dim\">no payout</span></td>";
      var marked = hall.querySelectorAll("tr[data-wk]");
      var before = null;
      for (var i = 0; i < marked.length; i++) {
        if (Number(marked[i].getAttribute("data-wk")) < Number(wk)) { before = marked[i]; break; }
      }
      if (before && before.parentNode) before.parentNode.insertBefore(row, before);
      else {
        var totRow = hall.querySelector("tr.tot");
        if (totRow && totRow.parentNode) totRow.parentNode.insertBefore(row, totRow);
        else (hall.querySelector("tbody") || hall).appendChild(row);
      }
    });
    paintHallCounts(hall);
  }
  function placeHallRow(hall, row, wk) {
    var marked = hall.querySelectorAll("tr[data-wk]");
    var before = null;
    for (var i = 0; i < marked.length; i++) {
      if (Number(marked[i].getAttribute("data-wk")) < Number(wk)) { before = marked[i]; break; }
    }
    if (before && before.parentNode) before.parentNode.insertBefore(row, before);
    else {
      var totRow = hall.querySelector("tr.tot");
      if (totRow && totRow.parentNode) totRow.parentNode.insertBefore(row, totRow);
      else (hall.querySelector("tbody") || hall).appendChild(row);
    }
  }
  // ×N is the number of Hall rows for that champion. Recomputed after any insert so a new week cannot leave the older rows stale.
  function paintHallCounts(hall) {
    var rows = hall.querySelectorAll("tr");
    var champs = [];
    for (var i = 0; i < rows.length; i++) {
      var tr = rows[i];
      if (tr.getAttribute("data-bye") || tr.classList.contains("tot")) continue;
      var nm = tr.querySelector("b.nm");
      if (!nm) continue;
      var name = String(nm.textContent || "").trim();
      if (!name || name === "BYE WEEK") continue;
      champs.push({nm: nm, name: name});
    }
    var counts = {};
    champs.forEach(function (c) { counts[c.name] = (counts[c.name] || 0) + 1; });
    champs.forEach(function (c) {
      var n = counts[c.name];
      var hrow = c.nm.parentNode;
      var badge = hrow ? hrow.querySelector(".xw") : null;
      if (n >= 2) {
        if (!badge) {
          badge = document.createElement("span");
          badge.className = "xw";
          c.nm.insertAdjacentText("afterend", " ");
          c.nm.nextSibling.parentNode.insertBefore(badge, c.nm.nextSibling.nextSibling);
        }
        badge.textContent = "\u00d7" + n;
      } else if (badge) {
        var prev = badge.previousSibling;
        if (prev && prev.nodeType === 3 && !String(prev.textContent).trim()) prev.parentNode.removeChild(prev);
        badge.parentNode.removeChild(badge);
      }
    });
  }
  function syncNav(b) {
    var wk = b && b.week, cur = b && (b.current_week || b.week);
    var label = $("#week-now");
    if (label && wk) label.textContent = BYE_WEEKS[wk] ? ("Week " + wk + " · BYE") : ("Week " + wk);
    var prev = $("#week-prev"), next = $("#week-next");
    if (prev) prev.disabled = !(wk > 1);
    if (next) next.disabled = cur ? !(wk < cur) : !(wk < 30);
    var note = $("#week-note");
    if (!note) return;
    if (b && b.archive) return;
    if (wk && BYE_WEEKS[wk]) { note.hidden = false; note.textContent = BYE_WEEKS[wk] + " (site outage). No champion."; }
    else if (cur && wk && wk !== cur) { note.hidden = false; note.textContent = "Past results. Picks are closed."; }
    else note.hidden = true;
  }
  function boardUrl() {
    var u = URL_;
    if (viewing) u += (u.indexOf("?") < 0 ? "?" : "&") + "week=" + viewing;
    return u;
  }
  function writeUrl(b) {
    var cur = b.current_week;
    var want = (cur && b.week === cur) ? location.pathname : (location.pathname + "?week=" + b.week);
    if (location.pathname + location.search !== want) history.pushState({week: b.week}, "", want);
  }
  function hallRowFor(week) {
    var hall = $(".hall table");
    if (!hall) return null;
    var marked = hall.querySelector("[data-wk=\"" + week + "\"]");
    if (marked && !marked.getAttribute("data-bye")) return marked;
    var rows = hall.querySelectorAll("tr");
    for (var i = 0; i < rows.length; i++) {
      var cell = rows[i].querySelector(".wk");
      if (cell && String(cell.textContent).replace(/\D/g, "") === String(week)) return rows[i];
    }
    return null;
  }
  function showArchive(week) {
    var cur = (applied && applied.current_week) || null;
    viewing = week;
    applied = {week: week, current_week: cur, archive: true, status: {week: week}};
    var row = hallRowFor(week);
    var name = row && row.querySelector(".nm") ? row.querySelector(".nm").textContent : "";
    var score = "";
    if (row) {
      var nums = row.querySelectorAll(".num");
      if (nums[0]) {
        var main = nums[0].childNodes[0] ? String(nums[0].childNodes[0].textContent || "").trim() : "";
        var extra = nums[0].querySelector(".hnote");
        score = main + (extra ? " " + extra.textContent.trim() : "");
      }
    }
    document.title = "Fam Bash Pickems · Week " + week;
    var meta = $(".meta");
    if (meta && meta.childNodes[0] && meta.childNodes[0].nodeType === 3) meta.childNodes[0].textContent = "Week " + week + " · ";
    var eyebrow = $(".eyebrow span:last-child");
    if (eyebrow) eyebrow.textContent = "Week " + week + " · full board not available";
    var card = $("#status-card");
    if (card) { card.setAttribute("data-submit", "closed"); card.setAttribute("data-week", String(week)); }
    var picksHead = document.querySelector("#sec-picks thead tr");
    if (picksHead) {
      var firstTh = picksHead.querySelector("th:not([data-game])");
      while (picksHead.lastChild && picksHead.lastChild !== firstTh) picksHead.removeChild(picksHead.lastChild);
    }
    var stBody = document.querySelector("#standings tbody");
    if (stBody) {
      clearRows(stBody);
      var tr = document.createElement("tr");
      var td = document.createElement("td");
      td.colSpan = 5;
      td.style.cssText = "text-align:center;padding:18px;color:#d6c4a8";
      td.textContent = name ? ("Champion: " + name + (score ? " · " + score : "")) : "Full board not available for this week.";
      tr.appendChild(td);
      stBody.appendChild(tr);
    }
    var picks = document.querySelector("#sec-picks tbody");
    if (picks) {
      clearRows(picks);
      var tr2 = document.createElement("tr");
      var td2 = document.createElement("td");
      td2.colSpan = 8;
      td2.style.cssText = "text-align:center;padding:18px;color:#d6c4a8";
      td2.textContent = "Full board not available for this week.";
      tr2.appendChild(td2);
      picks.appendChild(tr2);
    }
    boardNote("");
    document.body.classList.add("no-board");
    var champ = $("#archive-name"), scoreEl = $("#archive-score");
    if (champ) champ.textContent = name || "—";
    if (scoreEl) scoreEl.textContent = score || "";
    syncNav(applied);
    var note = $("#week-note");
    if (note) {
      note.hidden = false;
      note.textContent = "Full board not available for this week.";
    }
    if (pushNext) { writeUrl(applied); pushNext = false; }
  }
  function boardNote(text) {
    var n = document.getElementById("board-error");
    if (!text) { if (n) n.hidden = true; return; }
    if (!n) {
      n = document.createElement("div");
      n.id = "board-error";
      n.setAttribute("role", "status");
      n.style.cssText = "margin:10px 0;padding:10px 12px;border-radius:10px;background:#3b2416;border:1px solid #f59e0b;color:#fde68a;font-size:14px";
      var card = $("#status-card");
      if (card && card.parentNode) card.parentNode.insertBefore(n, card);
      else document.body.appendChild(n);
    }
    n.textContent = text;
    n.hidden = false;
  }
  function showProblem(asked) {
    var same = applied && (!asked || applied.week === asked);
    if (asked && applied && applied.week !== asked) viewing = applied.week;
    boardNote(asked && !same ? ("Week " + asked + " isn't available. Still showing Week " + applied.week + ".") : (same ? "Scores did not refresh. Showing the last update." : "The board did not load. Refresh the page in a minute."));
  }

  function refresh() {
    if (NO_BOARD[viewing]) { showArchive(viewing); return; }
    if (busy) return;
    busy = true;
    var asked = viewing;
    var gen = reqGen;
    var u = boardUrl() + (boardUrl().indexOf("?") < 0 ? "?" : "&") + "t=" + Date.now();
    fetch(u, {cache: "no-store"})
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (b) {
        if (gen !== reqGen || NO_BOARD[viewing]) return;
        if (asked && viewing !== asked) return;
        if (b && b.status && !b.degraded) {
          applied = b;
          if (!viewing) viewing = b.current_week || b.week;
          boardNote("");
          apply(b);
          if (pushNext) { writeUrl(b); pushNext = false; }
        } else if (b && b.status && b.degraded && !(applied && !applied.archive)) {
          boardNote("Scores are incomplete. Refresh the page in a minute.");
          apply(b);
        } else if (asked && hallRowFor(asked)) {
          showArchive(asked);
        } else showProblem(asked);
      })
      .catch(function () { if (gen === reqGen && !NO_BOARD[viewing]) showProblem(asked); pushNext = false; })
      .then(function () { if (gen === reqGen) busy = false; });
  }
  function go(week) {
    if (!week || week < 1 || week > 30) return;
    reqGen++;
    busy = false;
    pushNext = true;
    viewing = week;
    if (NO_BOARD[week]) { showArchive(week); return; }
    refresh();
  }

  function bindNav() {
    var prev = $("#week-prev"), next = $("#week-next");
    if (prev) prev.addEventListener("click", function () {
      var w = (applied && applied.week) || viewing;
      if (w > 1) go(w - 1);
    });
    if (next) next.addEventListener("click", function () {
      var w = (applied && applied.week) || viewing;
      var cur = applied && applied.current_week;
      if (cur && w < cur) go(w + 1);
    });
    window.addEventListener("popstate", function () {
      viewing = weekFromLocation();
      refresh();
    });
  }
  function start() { if (timer) clearInterval(timer); timer = setInterval(refresh, EVERY); }
  bindNav();
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") { refresh(); start(); }
  });
  if (document.visibilityState !== "hidden") { refresh(); start(); }
  window.PickemsLive = {refresh: refresh, apply: apply};
})();
