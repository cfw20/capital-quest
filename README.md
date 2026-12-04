# Capital Quest

A kid-friendly game for learning world capitals. There is a 67-level campaign across five worlds, plus coins, gems, upgrades, and a shop. Every country still has a study card with a map, pronunciation, a memory hook, and a useful fact.

## Play online

https://cfw20.github.io/capital-quest/

## Play on a computer

1. Unzip this folder (or copy `index.html`, `data.js`, and `levels.js` together).
2. Open `index.html` in a browser.
3. Keep all three files in the same folder.

## How to play

- **Choose a level** to jump to any of the 67 levels — nothing is locked. **Continue** still takes you to the first level you have not starred yet.
- Early levels show the study card first, then ask you to type the capital. Later worlds get harder: mixed countries, no hints, timers, one try, and strict spelling.
- Score well to earn 1–3 stars, coins, and gems. Three-star runs, bosses, and world chests are the main way to earn gems.
- Spend coins and gems in **Shop & upgrades**. There are help items and bundles, ranked upgrades, themes, mascots, auras, card and map styles, titles, celebrations, and sound packs.
- Beat a world’s boss to open a chest with bonus coins, gems, and an unlock.
- **Free practice** is the old sandbox if you just want to revise a pack or region.
- **Revision Run** is a separate 30-question test practice: five rounds of six, each harder (no clock, then 20s, 14s, and 10s). You have 3 hearts. A miss comes back later in the same run, and the end screen reviews only what you got wrong. Close spellings count unless you turn on strict spelling. Its save is separate from the campaign.
- **Leaderboard** saves Revision Run scores on this browser, including runs that run out of hearts. The display name starts as Explorer. Rank is score, then how many of the 30 questions were asked, then the newer run. The list shows the top 20, plus the latest run if it is outside that list.

Close spellings still count, except on strict levels (unless you have bought Lucky Pencil). Famous cities that aren’t the capital get a gentle hint. Your progress is saved in the browser.

## Parent admin

**Admin** is a small link on the home screen. The first visit asks for a 4–6 digit PIN. Only a salted hash is stored, and only in this browser. It keeps a curious child on the same computer out of the parent panel. It is not real security: the site is public, there is no account, and anyone who can open the browser’s saved data can read or clear it.

From Admin a parent can read every saved Revision Run, the current miss list, and a short mastery snapshot; remove a score or clear the board; reset Revision Run review weights and its short run log without touching the campaign; change or clear the PIN; edit the display name; and export or import a JSON backup of the leaderboard and Revision Run review data. The backup does not include campaign progress or the PIN. Runs already stored in `cq-rogue-v1` before the leaderboard existed stay in that short log (visible in Admin) and are not copied onto the board.

If the PIN is forgotten, delete the `cq-admin-v1` value for this site in the browser. That removes the kid-lock and does not wipe the campaign, the leaderboard, or Revision Run review data. Leaving Admin, or refreshing the page, asks for the PIN again.

- `cq-adventure-v1` — campaign coins, stars, and the shop
- `cq-rogue-v1` — Revision Run review weights and the last 12 runs
- `cq-leaderboard-v1` — display name and leaderboard scores
- `cq-admin-v1` — salted hash of the Admin PIN
- `cq-mastery-v2` — practice memory used by Free practice and Revision Run

## Host it for free

Any static host works (GitHub Pages, [Netlify Drop](https://app.netlify.com/drop), [Cloudflare Pages](https://pages.cloudflare.com/)). Upload the folder that contains `index.html`, `data.js`, and `levels.js`.
