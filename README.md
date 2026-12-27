# Capital Quest

A kid-friendly game for learning world capitals. There is a 67-level campaign across five worlds, plus coins, gems, upgrades, and a shop. Every place in the list has a study card with a map, pronunciation, a memory hook, and a useful fact.

## Play online

https://cfw20.github.io/capital-quest/

## Play on a computer

1. Unzip this folder (or keep the files together).
2. Open `index.html` in a browser.
3. Keep `index.html`, `data.js`, `levels.js`, `globe.js`, `flatmap.js`, `assets/`, and `vendor/` in the same folder. The globe and the country-map games need those extra files. If the globe files are missing, capital questions fall back to the simple dotted map. The new map games need the real country outlines in `assets/world.js`.

## How to play

- **Choose a level** to jump to any of the 67 levels — nothing is locked. **Continue** still takes you to the first level you have not starred yet.
- **Name the country** shows a country glowing on a real world map. Pick its name from a short list. **Find it on the map** shows the name; tap that country on the same Natural Earth outlines the globe uses. Both start with one region and big, well-known countries, then move to the whole world, smaller places, and neighbours that sit close together. Tiny places such as Singapore or Vatican City zoom in and get a marker so they stay tappable. Drag to pan; a short tap is an answer.
- Early levels show the study card first, then ask you to type the capital. Later worlds get harder: mixed countries, no hints, timers, one try, and strict spelling.
- Score well to earn 1–3 stars, coins, and gems. Three-star runs, bosses, and world chests are the main way to earn gems.
- Spend coins and gems in **Shop & upgrades**. There are help items and bundles, ranked upgrades, themes, mascots, auras, card and map styles, titles, celebrations, and sound packs.
- Beat a world’s boss to open a chest with bonus coins, gems, and an unlock.
- **Free practice** is the old sandbox if you just want to revise a pack or region. Each question can use an optional timer — 30, 20, 14, or 10 seconds — and it is off by default. The clock starts when you answer, resets on the next question, and running out of time counts as a miss. The last choice is remembered on this computer.
- **Packs** in Free practice: Starter (30), School (81, which includes the starter countries), Challenge (125), and the whole list (206 places). Challenge includes countries and 12 territories, such as Christmas Island, Greenland, and Hong Kong. Revision Run draws from the same list, so those territories can turn up in the harder rounds. Places a parent adds in Admin are included in these counts on this browser.
- **Revision Run** is a separate 30-question test practice: five rounds of six, each harder (no clock, then 20s, 14s, and 10s). You have 3 hearts. A miss comes back later in the same run, and the end screen reviews only what you got wrong. Close spellings count unless you turn on strict spelling. Its save is separate from the campaign. Impossible uses that same spelling choice: it is harder because of the challenge capitals, a clock from the first round (14, 10, 8, 6, then 5 seconds), one try, and 2 hearts, with its scores on their own leaderboard list.
- **Leaderboard** saves Revision Run scores on this browser, including runs that run out of hearts. The same finished runs sync to a shared leaderboard so they can show up on other devices. The display name starts as Explorer. Rank on this computer is score, then how many of the 30 questions were asked, then the newer run. The list shows the top 20, plus the latest run if it is outside that list. The Leaderboard screen is this browser’s list. Everyone’s shared scores are in Admin.

Close spellings still count, except on strict levels (unless you have bought Lucky Pencil). Famous cities that aren’t the capital get a gentle hint. Your progress is saved in the browser.

## Parent admin

**Admin** is a small link on the home screen. It asks for a username and a password before the parent tools open. Those values are fixed in the page. Nothing is saved for the sign-in, and an older `cq-admin-v1` PIN hash left in this browser is ignored. It keeps a curious child on the same computer out of the parent panel. It is not real security: the site is public, there is no account, and anyone who can read the page can see how the check works.

From Admin a parent can read every saved Revision Run, the current miss list, and a short mastery snapshot; remove a score or clear the board; reset Revision Run review weights and its short run log without touching the campaign; edit the display name; and export or import a JSON backup of the leaderboard and Revision Run review data. The backup does not include campaign progress or custom places. Runs already stored in `cq-rogue-v1` before the leaderboard existed stay in that short log (visible in Admin) and are not copied onto the board.

Admin also shows **Everyone’s Leaderboard** and **Everyone’s Recent Runs** from the shared board. Opening the panel loads those scores, Refresh loads them again, and **Sync my local runs** uploads scores already saved on this computer. The same run id updates in place, so a sync does not duplicate it. Recent runs can be filtered by name and mode, opened to see missed capitals, and deleted from the shared board. Deleting a shared run does not remove the copy saved on this computer, and this computer will not upload that run again. If the browser is offline, new runs stay in a small queue and are sent the next time the page can reach the shared board. The campaign, shop, and Free practice stay on this computer.

A signed-in parent can also add, edit, and remove custom places, including islands and territories. A place needs a name and a capital. Pack, region, extra accepted spellings, a flag or 2-letter code, a short fact, and a watch-out note can be left blank. Custom places are saved in this browser and can be exported or imported as JSON for another browser or device. They join Free practice and Revision Run immediately. Campaign levels keep using the built-in list. Removing a custom place leaves campaign progress and leaderboard scores in place.

Back, Lock, or a refresh asks for the username and password again. That does not wipe the campaign, the leaderboard, or Revision Run review data.

- `cq-adventure-v1` — campaign coins, stars, and the shop
- `cq-rogue-v1` — Revision Run review weights and the last 12 runs
- `cq-leaderboard-v1` — display name and leaderboard scores
- `cq-device-id` — anonymous id for this browser, sent with synced runs
- `cq-sync-queue-v1` — Revision Runs waiting to reach the shared leaderboard
- `cq-synced-ids-v1` — run ids the shared leaderboard has already accepted
- `cq-sync-suppress-v1` — run ids deleted from the shared board, so this browser does not upload them again
- `cq-sync-failed-v1` — run ids the shared board rejected
- `cq-custom-places-v1` — custom places added in Admin
- `cq-admin-v1` — leftover from the old PIN, if this browser set one. Admin no longer reads or writes it.
- `cq-mastery-v2` — practice memory used by Free practice and Revision Run
- `cq-practice-timer` — last Free practice timer choice. Missing or off means untimed.

## Host it for free

Any static host works (GitHub Pages, [Netlify Drop](https://app.netlify.com/drop), [Cloudflare Pages](https://pages.cloudflare.com/)). Upload the whole folder, including `index.html`, `data.js`, `levels.js`, `globe.js`, `flatmap.js`, `assets/`, and `vendor/`. Nothing is loaded from a third-party CDN at runtime.
