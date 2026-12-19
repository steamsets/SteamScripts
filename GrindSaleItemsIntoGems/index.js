// ==UserScript==
// @name         Grind Sale Items Into Gems
// @namespace    steam
// @version      1.3.3
// @description  Choose how many and what sale items you want to grind into gems in few clicks
// @author       Flo4604, original by Lutymane
// @license MIT
// @match        https://steamcommunity.com/*/*/inventory*
// @match        https://steamcommunity.com/*/*/inventory/
// @icon         https://cdn.steamsets.com/logo.ico
// @updateURL    https://github.com/SteamSets/SteamScripts/raw/main/GrindSaleItemsIntoGems/index.meta.js
// @downloadURL  https://github.com/SteamSets/SteamScripts/raw/main/GrindSaleItemsIntoGems/index.user.js
// @source       https://github.com/SteamSets/SteamScripts/raw/main/GrindSaleItemsIntoGems/index.user.js
// @homepage     https://steamsets.com
// @website      https://steamsets.com
// ==/UserScript==

const sales = {
  2017: {
    summer: 639900,
    winter: 762800,
  },
  2018: {
    summer: 876740,
    winter: 991980,
  },
  2019: {
    summer: null,
    winter: 1195670,
  },
  2020: {
    summer: 1343890,
    winter: 1465680,
  },
  2021: {
    summer: 1658760,
    winter: 1797760,
  },
  2022: {
    summer: 2021850,
    winter: 2243720,
  },
  2023: {
    summer: 2459330,
    winter: 2640280,
  },
  2024: {
    summer: 2861690,
    winter: 2861720,
  },
  2025: {
    summer: 3558920,
    winter: 3558940,
  },
  2026: {
    summer: 4761370,
    winter: 5612210,
  },
};

const timeout = 225; // ms (Changed by Nivq & Flo, works fine for 350k+ inventory)
const retryDelay = 5000; // ms to wait after Steam answers 429 Too Many Requests
const maxRetries = 3;

let assetIDsToGrind = [];
let salesToGrind = [];
let modal = null;

const timeUnits = [
  { div: 3600000, label: "h" },
  { div: 60000, label: "min" },
  { div: 1000, label: "sec" },
  { div: 1, label: "ms" },
];

function msToTimeStr(totalMs) {
  let rest = totalMs;
  const parts = [];
  for (const { div, label } of timeUnits) {
    const value = Math.floor(rest / div);
    rest %= div;
    if (value > 0 || parts.length > 0) {
      parts.push(`${value} ${label}`);
    }
  }
  return parts.join(" ") || "0 ms";
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function progressHtml(done, total, errored) {
  return (
    `Grinding items: <span style="color:#b698cc;">${done}</span>/<span style="color: lightseagreen;">${total}</span>` +
    (errored ? `<br>Failed: <span style="color:#d25d67;">${errored}</span>` : "")
  );
}

async function grindOne({ appId, assetId }) {
  for (let attempt = 0; ; attempt++) {
    try {
      const data = await $J.post(`${g_strProfileURL}/ajaxgrindintogoo/`, {
        sessionid: g_sessionID,
        appid: appId,
        assetid: assetId,
        contextid: 6,
        goo_value_expected: 100,
      });
      return Boolean(data?.success);
    } catch (xhr) {
      if (xhr?.status === 429 && attempt < maxRetries) {
        await sleep(retryDelay);
        continue;
      }
      console.log(xhr);
      return false;
    }
  }
}

async function grindItems(items) {
  const startTime = Date.now();
  let grinded = 0;
  let errored = 0;

  modal = ShowBlockingWaitDialog(
    "Grinding",
    `<div id="grind_progress" style="display: inline-block;margin-left: 20px;">${progressHtml(0, items.length, 0)}</div>`,
  );

  for (const item of items) {
    const requestStart = Date.now();
    if (await grindOne(item)) {
      grinded += 1;
    } else {
      errored += 1;
    }
    $J("#grind_progress").html(progressHtml(grinded + errored, items.length, errored));
    await sleep(Math.max(0, timeout - (Date.now() - requestStart)));
  }

  modal.Dismiss();
  const percent = Math.round((grinded / items.length) * 10000) / 100;
  modal = ShowConfirmDialog(
    "Completed!",
    `Successfully grinded: <span style="color: lightseagreen;">${grinded} item${grinded === 1 ? "" : "s"}</span>
              <br>Gems earned: <span style="color: lightseagreen;">${grinded * 100}</span>
              <br>Time passed: <span style="color: lightseagreen;">${msToTimeStr(Date.now() - startTime)}</span>
              <br>Percentage of successful requests: <span style="color: lightseagreen;">${percent}%</span>${
                errored
                  ? `<br><br><span style="color:#d25d67;">Failed ${errored} request${errored === 1 ? "" : "s"}. Check console log for more info`
                  : ""
              }`,
    "OK",
    "Close",
    "Made by Luty, modified by Flo4604",
  ).done((btn_type) => {
    if (btn_type === "SECONDARY") {
      location.href = "https://github.com/Flo4604";
    }
  });
}

let batch = 1;

function FetchAssetIDs(start = 0) {
  modal = ShowBlockingWaitDialog(
    "Processing inventory",
    `Batch: <span style="color:#b698cc;">${batch}</span>`,
  );

  $J.get(`/inventory/${g_steamID}/753/6?count=2000&start_assetid=${start}`)
    .done((inventory) => {
      const assetIds = {};

      for (const a of inventory.assets) {
        if (!assetIds[a.classid]) {
          assetIds[a.classid] = [];
        }

        assetIds[a.classid].push(a.assetid);
      }

      for (const d of inventory.descriptions) {
        if (!salesToGrind.includes(d.market_fee_app)) {
          continue;
        }

        if (!d?.owner_actions?.some((a) => a.name === "Turn into Gems...")) {
          continue;
        }

        if (!assetIds[d.classid]) {
          continue;
        }

        const allowedItemClasses = [
          "item_class_3", // Backgrounds
          "item_class_4", // Emoticon
        ];

        // check if the tags array has a internal_name that is in the allowedItemClasses array
        if (!d.tags.some((t) => allowedItemClasses.includes(t.internal_name))) {
          delete assetIds[d.classid];
          continue;
        }

        for (const assetId of assetIds[d.classid]) {
          assetIDsToGrind.push({
            assetId,
            appId: d.market_fee_app,
          });
        }

        delete assetIds[d.classid];
      }

      if (inventory.more_items) {
        modal.Dismiss();

        batch += 1;

        FetchAssetIDs(inventory.last_assetid);
      } else {
        batch = 1;

        modal.Dismiss();
        modal = ShowConfirmDialog(
          "Items fetched",
          `Found <span style="color:#b698cc;">${assetIDsToGrind.length}</span> sale items!` +
            "<br><br>Limit grinding" +
            `<input type="number" id="items_limit" min="0" max="${assetIDsToGrind.length}" value="${assetIDsToGrind.length}" style="margin-left: 20px;"><br><br>`,
          assetIDsToGrind.length > 0 ? "Start" : "OK",
          "Exit",
        ).done(() => {
          const limit = Math.min(
            Number.parseInt(limitInput.val(), 10) || 0,
            assetIDsToGrind.length,
          );
          if (limit > 0) {
            grindItems(assetIDsToGrind.slice(0, limit));
          }
        });
        const limitInput = $J("#items_limit");
      }
    })
    .fail((data) => {
      console.log(data);
      alert("Error loading the inventory!");
    });
}

const buttonIdSelector = "grind_sale";
const buttonHtml = `<div class="btn_darkred_white_innerfade btn_medium" id="${buttonIdSelector}" style="margin-right: 12px;"><span>Grind Sale Items</span></div>`;

let years = "";

for (const y of Object.keys(sales)) {
  years += `<option>${y}</option>`;
}

years += "<option>All Years & Seasons</option>";

const modalMenu = `
<div>
    <select id="year" class="checkout_content_box gray_bevel dynInput" style="width:130px;height:32px;margin-right: 12px;">
        ${years}
    </select>
    Year
</div>
<div>
    <select id="season" class="checkout_content_box gray_bevel dynInput" style="width:130px;height:32px;margin-right: 12px;">
        <option value="summer">Summer</option>
        <option value="winter">Winter</option>
    </select>
    Season
</div>
`;

$J(() => {
  $J(".inventory_rightnav").prepend(buttonHtml);

  $J(`#${buttonIdSelector}`).click(() => {
    let year = null;
    let season = null;

    modal = ShowConfirmDialog(
      "Select Sale",
      modalMenu,
      "Check Items",
      "Exit",
    ).done(() => {
      if (year.val() === "All Years & Seasons") {
        salesToGrind = Object.values(sales)
          .map((seasons) => Object.values(seasons).map((db) => db))
          .flat(2)
          .flat(1)
          .filter((x) => x !== null && x !== undefined);
      } else {
        const db = sales[year.val()][season.val()];

        if (db === null) {
          ShowAlertDialog(
            "Hold up!",
            "This event didn't have any grindable items!",
          );
          return;
        }

        salesToGrind = [db];
      }

      assetIDsToGrind = [];

      FetchAssetIDs();
    });

    year = $J("#year");
    season = $J("#season");
  });
});
