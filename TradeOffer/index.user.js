// ==UserScript==
// @name         Trade Offer Fixes
// @namespace    steam
// @version      1.1.1
// @description  Single-click and alt-click item moves, filter-aware "page" and "everything" buttons, collapsed duplicates, undo, and bulk moves that take milliseconds instead of minutes
// @author       Flo4604
// @license MIT
// @match        https://steamcommunity.com/tradeoffer/new/*
// @match        https://steamcommunity.com/tradeoffer/*
// @icon         https://cdn.steamsets.com/logo.ico
// @grant        none
// @run-at       document-idle
// @updateURL    https://github.com/SteamSets/SteamScripts/raw/main/TradeOffer/index.meta.js
// @downloadURL  https://github.com/SteamSets/SteamScripts/raw/main/TradeOffer/index.user.js
// @source       https://github.com/SteamSets/SteamScripts/raw/main/TradeOffer/index.user.js
// @homepage     https://steamsets.com
// @website      https://steamsets.com
// ==/UserScript==

(() => {
  if (typeof g_rgCurrentTradeStatus === "undefined" || typeof GTradeStateManager === "undefined") return;

  const SIDES = {
    me: { user: () => UserYou, verb: "Give", slots: "#your_slots", header: "#trade_yours .offerheader" },
    them: { user: () => UserThem, verb: "Take", slots: "#their_slots", header: "#trade_theirs .offerheader" },
  };

  const assetKey = (a) => `${a.appid}_${a.contextid}_${a.assetid}`;
  const itemKey = (item) => `${item.appid}_${item.contextid}_${item.id}`;
  const sideOf = (item) => (item.is_their_item ? "them" : "me");
  const keysInTrade = (side) => new Set(g_rgCurrentTradeStatus[side].assets.map(assetKey));

  // Valve re-renders every trade slot and re-runs the inventory filter once per
  // moved item, which makes bulk moves quadratic. Mutate the trade once, then
  // let Valve render once.
  function commit() {
    GTradeStateManager.m_bChangesMade = true;
    GTradeStateManager.UpdateTradeStatus();
  }

  function addItems(elItems) {
    const inTrade = { me: keysInTrade("me"), them: keysInTrade("them") };
    let tradeProtected = typeof g_bTradeProtected === "undefined" ? undefined : g_bTradeProtected;
    let added = 0;
    for (const el of elItems) {
      const item = el.rgItem;
      if (!item || item.unknown) continue;
      const side = sideOf(item);
      const key = itemKey(item);
      if (inTrade[side].has(key)) continue;
      const isProtected = IsTradeProtected(item.appid);
      if (tradeProtected === undefined && inTrade.me.size + inTrade.them.size === 0) tradeProtected = isProtected;
      if (tradeProtected !== undefined && isProtected !== tradeProtected) continue;
      g_rgCurrentTradeStatus[side].assets.push({
        appid: item.appid,
        contextid: item.contextid,
        assetid: item.id,
        amount: item.is_stackable ? Number(item.amount) : 1,
      });
      inTrade[side].add(key);
      item.homeElement?.querySelector(".slot_actionmenu_button")?.style.setProperty("display", "none");
      added++;
    }
    if (added) commit();
    return added;
  }

  function removeItems(elItems) {
    const drop = { me: new Set(), them: new Set() };
    for (const el of elItems) {
      const item = el.rgItem;
      if (!item) continue;
      const base = item.parent_item ?? item;
      drop[sideOf(base)].add(itemKey(base));
    }
    let removed = 0;
    for (const side of Object.keys(drop)) {
      if (!drop[side].size) continue;
      const assets = g_rgCurrentTradeStatus[side].assets;
      const kept = assets.filter((a) => !drop[side].has(assetKey(a)));
      removed += assets.length - kept.length;
      g_rgCurrentTradeStatus[side].assets = kept;
    }
    if (!removed) return 0;
    // Send items home before the refresh: Valve compacts surplus slots out of
    // the DOM first, and anything still in them would be deleted with them.
    for (const el of elItems) {
      const item = el.rgItem;
      if (!item) continue;
      const slot = el.closest(".trade_slot");
      if (slot) CleanupSlot(slot);
      if (item.parent_item) {
        UpdateTradeItemStackDisplay(item.parent_item, item, 0);
        el.remove();
      } else if (item.homeElement) {
        item.homeElement.appendChild(el);
      }
    }
    commit();
    for (const el of elItems) el.rgItem?.homeElement?.querySelector(".slot_actionmenu_button")?.style.removeProperty("display");
    Filter.ReApplyFilter();
    return removed;
  }

  function availableItems(pages) {
    const inTrade = { me: keysInTrade("me"), them: keysInTrade("them") };
    const out = [];
    for (const page of pages) {
      for (const holder of page.children) {
        if (holder.filtered) continue;
        const el = holder.querySelector(":scope > .item");
        const item = el?.rgItem;
        if (!item || item.unknown || item.homeElement !== holder) continue;
        // Stacks such as gems need an amount, so they stay single-click only.
        if (item.is_stackable) continue;
        if (inTrade[sideOf(item)].has(itemKey(item))) continue;
        out.push(el);
      }
    }
    return out;
  }

  const scopes = {
    page: () => (g_ActiveInventory?.pageList ? availableItems([g_ActiveInventory.pageList[g_ActiveInventory.pageCurrent]]) : []),
    everything: () => (g_ActiveInventory?.pageList ? availableItems(g_ActiveInventory.pageList) : []),
  };

  const copyKey = (item) => `${item.appid}_${item.classid}_${item.instanceid}`;
  const slotItems = (side) => [...document.querySelectorAll(`${SIDES[side].slots} .item`)].filter((el) => el.rgItem);

  function snapshot() {
    return { me: g_rgCurrentTradeStatus.me.assets.map((a) => ({ ...a })), them: g_rgCurrentTradeStatus.them.assets.map((a) => ({ ...a })) };
  }

  function restore(snap) {
    for (const side of Object.keys(SIDES)) {
      const want = new Set(snap[side].map(assetKey));
      const now = keysInTrade(side);
      removeItems(slotItems(side).filter((el) => !want.has(itemKey(el.rgItem.parent_item ?? el.rgItem))));
      const user = SIDES[side].user();
      addItems(snap[side].filter((a) => !now.has(assetKey(a))).map((a) => user.findAssetElement(a.appid, a.contextid, a.assetid)).filter(Boolean));
    }
  }

  const toast = document.createElement("div");
  toast.className = "tof_toast";
  toast.innerHTML = `<span class="tof_toast_text"></span><a href="javascript:void(0)" class="tof_undo">Undo</a>`;
  let toastTimer = 0;
  let undoSnapshot = null;
  toast.querySelector(".tof_undo").addEventListener("click", () => {
    const snap = undoSnapshot;
    hideToast();
    if (snap) restore(snap);
  });
  function hideToast() {
    toast.classList.remove("tof_toast_visible");
    undoSnapshot = null;
    clearTimeout(toastTimer);
  }

  // Bulk actions are one click and can throw away a large selection, so each
  // one offers a single-step undo.
  function bulk(fn) {
    const before = snapshot();
    const count = () => g_rgCurrentTradeStatus.me.assets.length + g_rgCurrentTradeStatus.them.assets.length;
    const n0 = count();
    fn();
    const delta = count() - n0;
    if (!delta) return;
    const n = Math.abs(delta);
    toast.querySelector(".tof_toast_text").textContent = `${delta > 0 ? "Added" : "Removed"} ${n.toLocaleString()} item${n === 1 ? "" : "s"}.`;
    undoSnapshot = before;
    toast.classList.add("tof_toast_visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, 8000);
  }

  const style = document.createElement("style");
  style.textContent = `
    .tof_bar { display: flex; justify-content: flex-end; gap: 8px; margin-top: 10px; }
    .tof_bar .btn_small > span { padding: 0 12px; }
    .tof_count { color: #66c0f4; margin-left: 4px; }
    .tof_bar button:disabled { opacity: 0.45; cursor: default; }
    .tof_side { clear: both; display: flex; justify-content: flex-end; gap: 12px; padding-top: 6px; font-size: 12px; color: #8f98a0; }
    #inventories .item, .trade_slot .item { cursor: pointer; }
    #trade_yours .trade_item_box, #trade_theirs .trade_item_box { box-sizing: border-box; max-height: 60vh; overflow-y: auto; scrollbar-width: none; }
    #trade_yours .trade_item_box::-webkit-scrollbar, #trade_theirs .trade_item_box::-webkit-scrollbar { display: none; }
    .tof_fade { display: none; position: sticky; bottom: 0; height: 28px; margin-top: -28px; pointer-events: none; background: linear-gradient(transparent, #000); }
    .tof_overflowing .tof_fade { display: block; }
    .tof_remove_copies {
      display: none; position: absolute; left: 4px; right: 4px; bottom: 4px; z-index: 11; padding: 2px 0; border-radius: 2px; text-align: center;
      background: rgba(0, 0, 0, 0.85); color: #c6d4df; font-size: 12px;
    }
    .tof_remove_copies:hover { color: #fff; background: #a33; }
    .trade_slot[data-tof-copies]:hover .tof_remove_copies { display: block; }
    .trade_slot { position: relative; }
    .trade_slot.tof_copy { display: none !important; }
    .trade_slot[data-tof-copies]::after {
      content: attr(data-tof-copies); position: absolute; top: 4px; right: 4px; z-index: 10; pointer-events: none;
      padding: 1px 5px; border-radius: 2px; background: rgba(0, 0, 0, 0.8); color: #fff; font-size: 12px; font-weight: 700;
    }
    .tof_toast {
      position: fixed; left: 50%; bottom: 24px; z-index: 1000; display: flex; gap: 16px; align-items: center;
      padding: 10px 16px; border-radius: 3px; background: #171a21; border: 1px solid #3a4b5d; box-shadow: 0 4px 16px rgba(0, 0, 0, 0.6);
      color: #c6d4df; font-size: 14px; opacity: 0; pointer-events: none; transform: translate(-50%, 8px); transition: opacity 150ms, transform 150ms;
    }
    .tof_toast.tof_toast_visible { opacity: 1; pointer-events: auto; transform: translate(-50%, 0); }
    .tof_undo { color: #66c0f4; }
    .tof_undo:hover { color: #fff; }
  `;
  document.head.appendChild(style);
  document.body.appendChild(toast);

  const bar = document.createElement("div");
  bar.className = "tof_bar";
  bar.innerHTML = `
    <button type="button" class="btn_darkblue_white_innerfade btn_small" data-scope="page"><span><span class="tof_label"></span> page<span class="tof_count"></span></span></button>
    <button type="button" class="btn_darkblue_white_innerfade btn_small" data-scope="everything"><span><span class="tof_label"></span> everything<span class="tof_count"></span></span></button>
  `;
  document.querySelector(".filter_ctn")?.after(bar);
  bar.addEventListener("click", (e) => {
    const button = e.target.closest("button[data-scope]");
    if (button) bulk(() => addItems(scopes[button.dataset.scope]()));
  });

  const sideHeaders = {};
  for (const [side, cfg] of Object.entries(SIDES)) {
    const header = document.querySelector(cfg.header);
    if (!header) continue;
    const el = document.createElement("div");
    el.className = "tof_side";
    el.innerHTML = `<span class="tof_side_count"></span><a href="javascript:void(0)" class="whiteLink">Remove all</a>`;
    el.querySelector("a").addEventListener("click", () => bulk(() => removeItems(slotItems(side))));
    header.append(el);
    const box = document.querySelector(SIDES[side].slots)?.parentNode;
    if (box) {
      const fade = document.createElement("div");
      fade.className = "tof_fade";
      box.append(fade);
    }
    sideHeaders[side] = el;
  }

  // Identical items (same description) collapse into the first slot with a
  // count badge. Valve still holds one slot per asset underneath.
  function collapseCopies() {
    for (const side of Object.keys(SIDES)) {
      const firstSlot = new Map();
      const copies = new Map();
      const slots = [...document.querySelectorAll(`${SIDES[side].slots} > .trade_slot`)];
      const hidden = new Set();
      for (const slot of slots) {
        const item = slot.querySelector(".slot_inner > .item")?.rgItem;
        if (!item || item.parent_item || item.is_stackable) continue;
        const key = copyKey(item);
        if (firstSlot.has(key)) {
          hidden.add(slot);
          copies.set(key, copies.get(key) + 1);
        } else {
          firstSlot.set(key, slot);
          copies.set(key, 1);
        }
      }
      const badges = new Map();
      for (const [key, n] of copies) if (n > 1) badges.set(firstSlot.get(key), `×${n}`);
      const box = document.querySelector(SIDES[side].slots)?.parentNode;
      box?.classList.toggle("tof_overflowing", box.scrollHeight > box.clientHeight + 1);
      // Write only what changed: touching every slot invalidates style for all of them.
      for (const slot of slots) {
        if (slot.classList.contains("tof_copy") !== hidden.has(slot)) slot.classList.toggle("tof_copy", hidden.has(slot));
        const badge = badges.get(slot);
        if (slot.dataset.tofCopies !== badge) {
          if (badge) slot.dataset.tofCopies = badge;
          else delete slot.dataset.tofCopies;
          let button = slot.querySelector(":scope > .tof_remove_copies");
          if (badge && !button) {
            button = document.createElement("a");
            button.href = "javascript:void(0)";
            button.className = "tof_remove_copies";
            slot.append(button);
          }
          if (button) button.textContent = badge ? `Remove ${badge}` : "";
        }
      }
      const header = sideHeaders[side];
      if (header) {
        const n = g_rgCurrentTradeStatus[side].assets.length;
        header.querySelector(".tof_side_count").textContent = `${n.toLocaleString()} item${n === 1 ? "" : "s"}`;
        header.querySelector("a").style.display = n ? "" : "none";
      }
    }
  }

  let refreshQueued = false;
  function refreshBar() {
    if (refreshQueued) return;
    refreshQueued = true;
    requestAnimationFrame(() => {
      refreshQueued = false;
      const side = g_ActiveInventory?.owner === UserThem ? "them" : "me";
      for (const button of bar.querySelectorAll("button[data-scope]")) {
        const n = scopes[button.dataset.scope]().length;
        button.querySelector(".tof_label").textContent = SIDES[side].verb;
        button.querySelector(".tof_count").textContent = ` (${n.toLocaleString()})`;
        button.disabled = n === 0;
      }
    });
  }

  const after = (obj, name, fn) => {
    const original = obj[name];
    if (typeof original !== "function") return;
    obj[name] = function (...args) {
      const result = original.apply(this, args);
      fn();
      return result;
    };
  };
  after(window, "RefreshTradeStatus", () => { collapseCopies(); refreshBar(); });
  after(Filter, "ApplyFilter", refreshBar);
  after(CInventory.prototype, "SetActivePage", refreshBar);
  after(window, "TradePageSelectInventory", refreshBar);
  collapseCopies();
  refreshBar();

  // Valve only toggles on double-click. One click toggles here, and the native
  // dblclick is swallowed so a double-click does not toggle twice.
  let down = null;
  document.addEventListener("mousedown", (e) => { down = { x: e.clientX, y: e.clientY }; }, true);
  document.addEventListener("dblclick", (e) => {
    if (e.target.closest?.("#inventories .item, .trade_slot .item")) e.stopImmediatePropagation();
  }, true);
  let lastClicked = null;
  document.addEventListener("click", (e) => {
    const removeCopies = e.target.closest?.(".tof_remove_copies");
    if (removeCopies) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const item = removeCopies.closest(".trade_slot")?.querySelector(".slot_inner > .item")?.rgItem;
      if (item) {
        const key = copyKey(item);
        bulk(() => removeItems(slotItems(sideOf(item)).filter((el) => copyKey(el.rgItem) === key)));
      }
      return;
    }
    if (e.button !== 0 || typeof g_bReadOnly !== "undefined" && g_bReadOnly) return;
    if (e.target.closest(".slot_actionmenu_button, .item_market_actions, a[href]:not(.inventory_item_link)")) return;
    const elItem = e.target.closest("#inventories .item, .trade_slot .item");
    if (!elItem?.rgItem) return;
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.detail > 1) return;

    const inTrade = elItem.closest(".trade_slot");
    const item = elItem.rgItem;
    if (e.altKey && !item.is_stackable && !item.parent_item) {
      const key = copyKey(item);
      if (inTrade) bulk(() => removeItems(slotItems(sideOf(item)).filter((el) => copyKey(el.rgItem) === key)));
      else bulk(() => addItems(scopes.everything().filter((el) => copyKey(el.rgItem) === key)));
      lastClicked = null;
      return;
    }
    if (e.shiftKey && lastClicked?.rgItem?.homeElement && !inTrade) {
      const all = scopes.everything();
      const holders = g_ActiveInventory.pageList.flatMap((p) => [...p.children]).filter((h) => !h.filtered);
      const a = holders.indexOf(lastClicked.rgItem.homeElement);
      const b = holders.indexOf(item.homeElement);
      if (a !== -1 && b !== -1) {
        const range = new Set(holders.slice(Math.min(a, b), Math.max(a, b) + 1));
        bulk(() => addItems(all.filter((el) => range.has(el.rgItem.homeElement))));
        lastClicked = elItem;
        return;
      }
    }
    lastClicked = inTrade ? null : elItem;
    OnDoubleClickItem(e, elItem);
  }, true);

  // The bench harness and the console use these.
  window.__tradeBulk = { add: addItems, remove: removeItems };
})();
