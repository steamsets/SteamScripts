# SteamScripts

Userscripts for Steam. Install [Tampermonkey](https://www.tampermonkey.net/) first, then click a link below to open the install page.

- [Craft Booster Packs](https://github.com/SteamSets/SteamScripts/raw/main/CraftBoosterPacks/index.user.js)
- [Grind Sale Items Into Gems](https://github.com/SteamSets/SteamScripts/raw/main/GrindSaleItemsIntoGems/index.user.js)
- [Level Changer](https://github.com/SteamSets/SteamScripts/raw/main/LevelChanger/index.user.js)

Tampermonkey opens the install page only for URLs that end in `.user.js`.

Each `index.js` next to an `index.user.js` is a copy for copies installed before the rename. Their `@downloadURL` still points to `index.js`. That copy points them to `index.user.js` on their next update. Do not edit `index.js`. Delete it after a few releases.
