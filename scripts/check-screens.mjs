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
import { createRequire } from "node:module";
import { password, files, database, finish, withApp, cleanUp } from "./throwaway-app.mjs";

const PUBLIC = ["/", "/radio", "/episodes", "/episode/1", "/schedule", "/residents", "/editorial", "/latest", "/about", "/about/newsletter", "/submit-mix",
  "/login", "/signup", "/open-calls", "/community", "/submit"];
const STAFF = ["/admin", "/admin/editorial/projects", "/admin/editorial-workflow", "/admin/content-curator",
  "/admin/hero-banners", "/admin/backups", "/admin/settings", "/admin/stats", "/admin/mix-manager", "/admin/radio", "/admin/staff"];
const WIDTHS = [1440, 768, 390, 320];
/** The standard scanner, for what the measurements below do not look at. */
const AXE = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
const AXE_RULES = ["color-contrast", "meta-viewport", "button-name", "link-name", "label", "select-name",
  "aria-input-field-name", "aria-toggle-field-name", "image-alt"];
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
  await page.addScriptTag({ path: AXE });
  const scanned = await page.evaluate(rules => window.axe.run(document, { runOnly: { type: "rule", values: rules } }), AXE_RULES);
  for (const { id, nodes } of scanned.violations) {
    for (const node of nodes.slice(0, 3)) {
      const ratio = node.any[0]?.data?.contrastRatio;
      problems.push(`${at}: ${id}${ratio ? ` ${ratio}:1 ${node.any[0].data.fgColor} on ${node.any[0].data.bgColor}` : ""} ${node.html.slice(0, 120)}`);
    }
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

/** Four minutes of wavering noise at CD rate: long, not music, and nothing like the short tone. */
function noise(seconds = 240) {
  const rate = 44100, data = Buffer.alloc(rate * seconds * 2);
  let seed = 1, low = 0;
  for (let i = 0; i < rate * seconds; i++) {
    seed = (seed * 48271) % 2147483647;
    low += (seed / 2147483647 - 0.5 - low) * 0.08;
    const syllable = Math.max(0, Math.sin((2 * Math.PI * 3 * i) / rate));
    data.writeInt16LE(Math.round(low * syllable * 9000), i * 2);
  }
  const header = Buffer.from(tone(0));
  header.writeUInt32LE(36 + data.length, 4); header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate * 2, 28);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

/**
 * Everything worth knowing when playback goes wrong: what the element reports over three seconds,
 * and, at the same instant, whether a recording played beside it with no application code moves.
 */
const trace = page => page.evaluate(async () => {
  const pause = ms => new Promise(r => setTimeout(r, ms));
  const a = document.querySelector("audio");
  if (!a) return { noAudioElement: true };
  const control = new Audio(a.currentSrc), context = new AudioContext();
  control.volume = 0.05;
  context.resume().catch(() => {});
  const controlPlay = await Promise.race([control.play().then(() => "playing", e => e.name), pause(3000).then(() => "no answer")]);
  const clock = context.currentTime, positions = [], controlPositions = [];
  for (let i = 0; i < 6; i++) { await pause(500); positions.push(+a.currentTime.toFixed(3)); controlPositions.push(+control.currentTime.toFixed(3)); }
  const result = {
    viewport: `${innerWidth}x${innerHeight}`, hidden: document.hidden, src: a.currentSrc, positions, duration: a.duration,
    paused: a.paused, readyState: a.readyState, networkState: a.networkState, muted: a.muted, volume: a.volume, rate: a.playbackRate,
    buffered: Array.from({ length: a.buffered.length }, (_, i) => [+a.buffered.start(i).toFixed(2), +a.buffered.end(i).toFixed(2)]),
    error: a.error && `${a.error.code} ${a.error.message}`, events: window.__events, mounted: window.__mounts,
    sameElement: a === window.__audio,
    control: { play: controlPlay, positions: controlPositions },
    audioClockMoved: +(context.currentTime - clock).toFixed(2), audioContext: context.state,
  };
  control.pause(); context.close();
  return result;
}).catch(error => ({ traceFailed: error.message }));

/** What the audio element is really doing, whatever the buttons say. */
const audioState = page => page.evaluate(() => {
  const all = document.querySelectorAll("audio"), a = all[0];
  return {
    elements: all.length, same: a === window.__audio, src: a.currentSrc, time: a.currentTime,
    paused: a.paused, ready: a.readyState, error: a.error && `${a.error.code} ${a.error.message}`,
    events: window.__events,
  };
});

/** Wait for the position to move on a full second, so a slow machine is not mistaken for a stopped one. */
const advances = (page, from) => page.waitForFunction(
  from => document.querySelector("audio").currentTime > from + 1, from, { timeout: 15_000 },
).then(() => true, () => false);

/** A visitor sends in a recording. Staff can listen to it; nobody signed out can. */
async function checkSubmittedRecording(page, url, width) {
  const problem = what => problems.push(`submitted recording at ${width}px: ${what}`);
  const title = `Sent in at ${width}`;
  const sent = await fetch(`${url}/api/public/mixes/upload`, { method: "POST", body: (() => {
    const form = new FormData();
    form.set("name", "A visitor"); form.set("title", title); form.set("genre", "Soul");
    form.set("file", new Blob([tone()], { type: "audio/wav" }), "set.wav");
    return form;
  })() });
  if (sent.status !== 201) return problem(`sending it answered ${sent.status}`);
  const { id } = await sent.json();
  const outsider = await fetch(`${url}/api/mixes/${id}/audio`);
  if (outsider.status !== 401) problem(`a signed-out request for the file answered ${outsider.status}`);

  await visit(page, url, "/admin/mix-submissions", width);
  const player = page.getByLabel(`Play ${title}`);
  if (!await player.waitFor({ timeout: 8000 }).then(() => true, () => false)) return problem("staff are offered no way to play it");
  await player.evaluate(audio => audio.play());
  const moved = await page.waitForFunction(
    label => document.querySelector(`audio[aria-label="${label}"]`).currentTime > 1, `Play ${title}`, { timeout: 15_000 },
  ).then(() => true, () => false);
  if (!moved) problem(`it does not play: ${await player.evaluate(a => a.error && `${a.error.code} ${a.error.message}`)}`);
  await player.evaluate(audio => audio.pause());
}

/** A recording that will not load says so, and pressing play again tries again. */
async function checkRecovery(page, url, width) {
  const problem = what => problems.push(`failed recording at ${width}px: ${what}`);
  await page.route("**/*.wav", route => route.fulfill({ status: 503, body: "" }));
  await page.goto(url + "/episode/1");
  await page.getByTestId("button-play-pause-controls").click();
  const message = page.getByText("This could not be played");
  if (!await message.waitFor({ timeout: 8000 }).then(() => true, () => false)) problem("nothing says it failed");
  const button = page.getByTestId("button-sticky-play-pause");
  if (await button.getAttribute("title") !== "Play") problem(`the player claims to be playing`);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await button.click();
  if (!await advances(page, 0)) return problem(`pressing play again did not recover. Audio: ${JSON.stringify(await audioState(page).catch(() => null))}`);
  if (await message.count()) problem("the message stays after the recording plays");
  await button.click();
}

/**
 * Start an episode and leave its page. The same recording must carry on from where it was, in the
 * same audio element, without loading again, and the player must say what the audio is doing.
 */
async function checkPlayback(page, url, width, episode = 1, title = "Last bus home") {
  const errors = [], note = message => errors.push(message.slice(0, 200));
  const onConsole = m => { if (m.type() === "error") note(m.text()); }, onError = e => note(e.message);
  page.on("console", onConsole); page.on("pageerror", onError);
  const label = `playback of episode ${episode} at ${width}px`;
  const fail = async what => problems.push(`${label}: ${what}.\n      ${BROWSER} ${browser.version()} ${JSON.stringify({ ...await trace(page), errors })}`);
  try { await follow(); } finally { page.off("console", onConsole); page.off("pageerror", onError); }

  async function follow() {
  await page.goto(url + `/episode/${episode}`);
  await page.getByTestId("button-play-pause-controls").waitFor();
  await page.evaluate(() => {
    window.__audio = document.querySelector("audio");
    window.__events = [];
    window.__mounts = { added: 0, removed: 0 };
    const count = (nodes, key) => nodes.forEach(n => { if (n.nodeName === "AUDIO" || n.querySelector?.("audio")) window.__mounts[key]++; });
    new MutationObserver(records => records.forEach(r => { count(r.addedNodes, "added"); count(r.removedNodes, "removed"); }))
      .observe(document.documentElement, { childList: true, subtree: true });
    for (const name of ["loadstart", "emptied", "playing", "waiting", "stalled", "pause", "ended", "error"]) {
      window.__audio.addEventListener(name, () => window.__events.push(`${name}@${window.__audio.currentTime.toFixed(1)}`));
    }
  });
  await page.getByTestId("button-play-pause-controls").click();
  if (!await advances(page, 0)) return fail("pressing play did not move the recording forward");

  const before = await audioState(page);
  const seen = before.events.length;
  await page.getByTestId("link-back-home").click();
  await page.waitForURL(url + "/");
  // The episode page's own button goes away with the page; the bottom player is what is left
  const player = page.getByTestId("sticky-radio-player"), button = page.getByTestId("button-sticky-play-pause");
  await button.waitFor();
  if (await page.evaluate(() => !window.__audio)) return problems.push(`${label}: leaving the episode reloaded the page`);

  const after = await audioState(page);
  if (after.elements !== 1 || !after.same) await fail("the audio element was replaced or doubled");
  if (after.src !== before.src) await fail("the recording changed");
  if (after.time < before.time) await fail(`the position went back from ${before.time}`);
  if (!await advances(page, after.time)) return fail("the recording stopped moving after leaving the episode");
  const since = (await audioState(page)).events.slice(seen).filter(e => /^(loadstart|emptied|pause|ended|error)@/.test(e));
  if (since.length) await fail(`leaving the episode caused ${since.join(", ")}`);
  if (!await player.getByText(title).count()) await fail("the player does not name the episode");

  // The button must follow the audio, both ways
  const shows = title => page.waitForFunction(
    title => document.querySelector('[data-testid="button-sticky-play-pause"]')?.title === title, title, { timeout: 5_000 },
  ).then(() => true, () => false);
  if (!await shows("Pause")) return fail("the player offers Play while the recording is playing");
  await button.click();
  if (!await shows("Play")) await fail("the player did not change after pressing pause");
  const paused = await audioState(page);
  if (!paused.paused) return fail("pressing pause did not pause the audio");
  await button.click();
  if (!await advances(page, paused.time)) return fail("playing again did not continue the recording");
  if ((await audioState(page)).src !== before.src) await fail("playing again changed the recording");
  if (!await shows("Pause")) await fail("the player offers Play after playing again");
  await button.click();
  }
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
  // No station is connected here, so nothing may claim to be on air
  await expect("/", "Not broadcasting right now");
  if (await page.getByText(/^(on air|live)$/i).and(page.locator("div, span")).count()) problems.push("/: claims to be on air with no station");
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
  // A broadcast still to come, so the home page draws its dates
  await database.query(`insert into schedule (title, host_name, scheduled_at, duration) values
    ('Night bus', 'A host', now() + interval '2 days', 60)`);
  await database.query(`insert into editorial_projects (title, type, status, description) values
    ('A draft essay', 'essay', 'in-review', 'An invented draft.')`);

  await mkdir(path.join(files, "uploads"), { recursive: true });
  await writeFile(path.join(files, "uploads", "none-0.wav"), tone());
  await writeFile(path.join(files, "uploads", "none-1.wav"), noise());

  await withApp(async url => {
    // PLAYBACK_ONLY=5 repeats just the playback checks, for chasing an intermittent failure
    const repeats = Number(process.env.PLAYBACK_ONLY) || 0;
    for (const width of Array.from({ length: repeats || 1 }, () => WIDTHS).flat()) {
      const context = await browser.newContext({ viewport: { width, height: width > 1000 ? 1000 : 844 }, reducedMotion: "reduce" });
      const page = await context.newPage();
      if (repeats) {
        const before = problems.length;
        await checkPlayback(page, url, width);
        await checkPlayback(page, url, width, 2, "Vinyl swap special");
        console.log(`${BROWSER} ${width}px: ${problems.length === before ? "both recordings played" : "FAILED"}`);
        await context.close();
        continue;
      }
      for (const address of PUBLIC) await visit(page, url, address, width);
      const login = await context.request.post(`${url}/api/admin/login`, { data: { username: "smoke-admin", password } });
      assert.equal(login.status(), 200);
      // The app marks this cookie Secure, which WebKit will not send to a plain local address
      await context.addCookies((await context.cookies()).map(cookie => ({ ...cookie, secure: false, sameSite: "Lax" })));
      for (const address of STAFF) await visit(page, url, address, width);
      if (width > 1000) await checkStates(page, url);
      await checkSubmittedRecording(page, url, width);
      await checkRecovery(page, url, width);
      await checkPlayback(page, url, width);
      await checkPlayback(page, url, width, 2, "Vinyl swap special");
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
