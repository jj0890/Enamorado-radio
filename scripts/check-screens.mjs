/**
 * Opens the built app in a real browser on a throwaway database and checks the things that
 * have broken before: text nobody can read, stacked players, pages that scroll sideways, and
 * screens that say nothing when loading fails. Run `npm run build` first, then:
 *
 *   npx playwright install chromium      (once)
 *   SMOKE_DATABASE_URL=postgres://user:password@127.0.0.1:5432/postgres npm run test:screens
 *
 * Set SCREENSHOTS to a folder to keep a picture of every screen. BROWSER=firefox or
 * BROWSER=webkit runs it in those, and DETAIL=1 names what overflows or stacks.
 */
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import * as playwright from "playwright";
import { password, files, database, finish, withApp, cleanUp } from "./throwaway-app.mjs";

const PUBLIC = ["/", "/radio", "/episodes", "/episode/1", "/schedule", "/residents", "/editorial", "/latest", "/about", "/about/newsletter", "/submit-mix"];
const STAFF = ["/admin", "/admin/editorial/projects", "/admin/editorial-workflow", "/admin/content-curator",
  "/admin/hero-banners", "/admin/backups", "/admin/settings", "/admin/stats", "/admin/mix-manager", "/admin/radio", "/admin/staff"];
const WIDTHS = [1440, 768, 390, 320];
/** chromium by default. BROWSER=firefox or BROWSER=webkit runs the same checks in the others. */
const BROWSER = process.env.BROWSER || "chromium";

/** Runs in the page: every piece of visible text on a flat background, with its contrast. */
function measureText() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const rgba = colour => {
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = colour;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const over = (top, under) => [0, 1, 2].map(i => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
  const light = c => {
    const [r, g, b] = c.map(v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };

  const results = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent.trim();
    const element = node.parentElement;
    if (text.length < 2 || !element || element.closest("[aria-hidden=true], [disabled], option, noscript, style")) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const box = range.getBoundingClientRect();
    if (box.width < 4 || box.height < 4) continue;
    const onTop = document.elementFromPoint(box.x + Math.min(box.width, 20) / 2, box.y + box.height / 2);
    if (!onTop || !(element.contains(onTop) || onTop.contains(element))) continue; // covered or off screen

    let opacity = 1, pictured = false;
    const layers = [];
    for (let at = element; at; at = at.parentElement) {
      const style = getComputedStyle(at);
      opacity *= Number(style.opacity);
      if (layers.at(-1)?.[3] === 1) continue;
      if (style.backgroundImage !== "none") pictured = true;
      const background = rgba(style.backgroundColor);
      if (background[3] > 0) layers.push(background);
    }
    if (pictured || opacity < 0.05 || getComputedStyle(element).visibility === "hidden") continue;
    const background = layers.reduceRight((under, layer) => over(layer, under), [255, 255, 255, 1]);
    const colour = rgba(getComputedStyle(element).color);
    const shown = over([colour[0], colour[1], colour[2], colour[3] * opacity], background);
    const [a, b] = [light(shown.slice(0, 3)), light(background.slice(0, 3))].sort((x, y) => y - x);
    const size = parseFloat(getComputedStyle(element).fontSize), weight = Number(getComputedStyle(element).fontWeight);
    const needs = size >= 24 || (size >= 18.66 && weight >= 700) ? 3 : 4.5; // WCAG AA, large text may be lighter
    const hex = c => "#" + c.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, "0")).join("");
    results.push({ text: text.slice(0, 50), ratio: Math.round(((a + 0.05) / (b + 0.05)) * 100) / 100, needs, pair: `${size}px ${hex(shown)} on ${hex(background)}`, cls: String(element.className).slice(0, 160) });
  }
  return results;
}

/** Runs in the page: bars pinned to the bottom of the window. */
function bottomBars() {
  const found = Array.from(document.querySelectorAll("body *")).filter(el => {
    const style = getComputedStyle(el), box = el.getBoundingClientRect();
    return style.position === "fixed" && style.visibility !== "hidden" && style.display !== "none"
      && box.height > 30 && box.width > innerWidth * 0.5 && box.height < innerHeight * 0.6
      && Math.abs(box.bottom - innerHeight) < 3
      && el.textContent.trim() !== ""; // the empty notification area is not a bar
  });
  const outer = found.filter(el => !found.some(other => other !== el && other.contains(el)));
  return outer.length > 1 ? outer.map(el => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 90)} "${el.textContent.trim().slice(0, 40)}"`) : outer;
}

const shots = process.env.SCREENSHOTS;
const problems = [];

async function visit(page, url, address, width) {
  // Outside fonts and images must not hang the run. Firefox under test now and then stalls on a
  // navigation while the server is healthy, so one more try, and say that it happened.
  const open = () => page.goto(url + address, { waitUntil: "domcontentloaded", timeout: 15_000 });
  await open().catch(error => {
    console.log(`retrying ${address} at ${width}px: ${error.message.split("\n")[0]}`);
    return open();
  });
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(600);
  const at = `${address} at ${width}px`;
  for (const { text, ratio, needs, pair, cls } of await page.evaluate(measureText)) {
    if (ratio < needs) problems.push(`${at}: text too faint (${ratio}:1, needs ${needs}:1, ${pair}) "${text}"${process.env.DETAIL ? ` .${cls}` : ""}`);
  }
  const bars = await page.evaluate(bottomBars);
  if (bars.length > 1) problems.push(`${at}: ${bars.length} bars stacked at the bottom`);
  if (bars.length > 1 && process.env.DETAIL) console.log(at, bars);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (wide > 1) problems.push(`${at}: the page scrolls sideways by ${wide}px`);
  if (wide > 1 && process.env.DETAIL) console.log(at, await page.evaluate(() => Array.from(document.querySelectorAll("body *"))
    .filter(el => { if (el.getBoundingClientRect().right <= document.documentElement.clientWidth + 1) return false;
      for (let at = el.parentElement; at && at !== document.body; at = at.parentElement) if (getComputedStyle(at).overflowX !== "visible") return false; return true; })
    .filter((el, _, all) => !all.some(other => other !== el && el.contains(other))).slice(0, 4)
    .map(el => `${el.tagName.toLowerCase()} "${String(el.className).slice(0, 70)}" [${el.textContent.trim().slice(0, 30)}] parent "${String(el.parentElement.className).slice(0, 70)}"`)));
  if (address.startsWith("/admin") && await page.getByRole("button", { name: "Dismiss announcement" }).count()) {
    problems.push(`${at}: the public announcement ticker is showing`);
  }
  if (shots) await page.screenshot({ path: path.join(shots, `${address.replaceAll("/", "_") || "_home"}__${width}.jpg`), type: "jpeg", quality: 70 });
}

/** Thirty seconds of a quiet tone, so there is something real to play. */
function tone(seconds = 30) {
  const rate = 8000, data = Buffer.alloc(rate * seconds * 2);
  for (let i = 0; i < rate * seconds; i++) data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 800), i * 2);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0); header.writeUInt32LE(36 + data.length, 4); header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate * 2, 28); header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34); header.write("data", 36); header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

/** Start an episode, leave its page, and it should still be playing in the one player. */
async function checkPlayback(page, url) {
  // Keep a note of what the audio did, so a failure on a machine we cannot open says why
  await page.addInitScript(() => {
    window.__audio = [];
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (!this.__watched) {
        this.__watched = true;
        for (const name of ["playing", "pause", "error", "stalled", "ended", "emptied", "abort"]) {
          this.addEventListener(name, () => window.__audio.push(
            `${name} at ${this.currentTime.toFixed(1)}s${this.error ? ` (error ${this.error.code}: ${this.error.message})` : ""}`));
        }
      }
      return play.call(this);
    };
  });
  await page.goto(url + "/episode/1");
  await page.getByTestId("button-play-pause-controls").click();
  const playing = () => page.getByRole("button", { name: "Pause this episode" }).first().waitFor({ timeout: 8000 });
  if (!await playing().then(() => true, () => false)) return problems.push("/episode/1: pressing play did not start the episode");
  await page.getByTestId("link-back-home").click();
  await page.waitForTimeout(1500);
  const player = page.getByTestId("button-sticky-play-pause");
  if (await player.getAttribute("title") !== "Pause") problems.push(`leaving the episode page stopped playback. Audio: ${(await page.evaluate(() => window.__audio)).join("; ")}`);
  if (!await page.getByTestId("sticky-radio-player").getByText("Last bus home").count()) problems.push("the player does not name the episode that is playing");
}

/** What each screen says when the server has nothing, or fails. */
async function checkStates(page, url) {
  const answer = (pattern, status, body) => page.route(pattern, route => route.fulfill({ status, json: body }));
  const expect = async (address, text) => {
    await page.goto(url + address);
    await page.getByText(text).first().waitFor({ timeout: 8000 })
      .catch(() => problems.push(`${address}: expected to read "${text}"`));
    await page.unrouteAll();
  };
  await answer("**/api/editorial/projects", 500, { error: "boom" });
  await expect("/admin/editorial/projects", "Projects could not be loaded");
  await answer("**/api/nowplaying-enhanced", 500, { error: "boom" });
  await expect("/radio", "OFF AIR");
  await answer("**/api/nowplaying-enhanced", 200, { track: { title: "A song", artist: "An artist" } });
  await expect("/radio", "ON AIR");
  await expect("/admin/community", "not saying there are no members");
  await expect("/admin/hero-banners", "no public page shows them yet");
  await expect("/about/newsletter", "nothing is collected here");
  await answer("**/api/latest**", 500, { error: "boom" });
  await expect("/latest", "could not be loaded");
  await answer("**/api/published-content", 500, { error: "boom" });
  await expect("/editorial", "Stories could not be loaded");
  const list = "**/api/episodes";
  await answer(list, 200, []);
  await expect("/episodes", "No episodes yet");
  await answer(list, 500, { error: "boom" });
  await expect("/episodes", "Episodes could not be loaded");
  await answer("**/api/episodes/1", 500, { error: "boom" });
  await expect("/episode/1", "could not be loaded");
  await expect("/episode/999999", "Episode Not Found");
  await page.route(list, async route => { await new Promise(r => setTimeout(r, 4000)); await route.abort(); });
  await page.goto(url + "/episodes");
  await page.getByRole("status").first().waitFor({ timeout: 3000 }).catch(() => problems.push("/episodes: nothing shows while loading"));
  await page.unrouteAll({ behavior: "ignoreErrors" });
}

if (shots) await mkdir(shots, { recursive: true });
const browser = await playwright[BROWSER].launch();
try {
  const release = await finish("npm", ["run", "release"]);
  assert.equal(release.code, 0, release.output);
  for (const [i, title] of ["Last bus home", "Vinyl swap special"].entries()) {
    await database.query(`insert into episodes (title, host_name, series_title, description, air_date, duration, audio_url, genre, tags, tracklist)
      values ($1, 'A host', 'A series', 'An invented episode.', now(), 3600, $2, 'Soul', '{soul,oldies}', $3)`,
      [title, `/uploads/none-${i}.wav`, JSON.stringify([{ artist: "An artist", title: "A song", timestamp: 0 }])]);
  }
  await database.query(`insert into editorial_projects (title, type, status, description) values
    ('A draft essay', 'essay', 'in-review', 'An invented draft.')`);

  await mkdir(path.join(files, "uploads"), { recursive: true });
  await writeFile(path.join(files, "uploads", "none-0.wav"), tone());

  await withApp(async url => {
    for (const width of WIDTHS) {
      const context = await browser.newContext({ viewport: { width, height: width > 1000 ? 1000 : 844 }, reducedMotion: "reduce" });
      const page = await context.newPage();
      for (const address of PUBLIC) await visit(page, url, address, width);
      const login = await context.request.post(`${url}/api/admin/login`, { data: { username: "smoke-admin", password } });
      assert.equal(login.status(), 200);
      // The app marks this cookie Secure, which WebKit will not send to a plain local address
      await context.addCookies((await context.cookies()).map(cookie => ({ ...cookie, secure: false, sameSite: "Lax" })));
      for (const address of STAFF) await visit(page, url, address, width);
      if (width > 1000) await checkStates(page, url);
      await checkPlayback(page, url);
      await context.close();
    }
  });
} finally {
  await browser.close();
  await cleanUp();
}

if (problems.length) {
  console.error(`\n${problems.length} problem(s):\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log(`Screen checks passed: ${(PUBLIC.length + STAFF.length) * WIDTHS.length} screens in ${BROWSER}.`);
