const byId = (id) => document.getElementById(id);
const dayMillis = 86_400_000;
const utcDay = (value) => new Date(value + "T00:00:00Z");
const dayKey = (value) => value.toISOString().slice(0, 10);
const sum = (values) => values.reduce((total, value) => total + value, 0);
const duration = (seconds) => {
  if (seconds > 0 && seconds < 60) return "<1 分钟";
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? hours + " 小时 " + (minutes % 60) + " 分" : minutes + " 分钟";
};

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function summarize(entry, gameId = "") {
  if (!entry) return null;
  const logs = entry.log;
  const api = entry.api?.seconds ?? {};
  const appIds = gameId ? [gameId] : new Set([...Object.keys(logs), ...Object.keys(api)]);
  const games = [...appIds].map((id) => {
    const logged = logs[id] ?? 0;
    const estimated = api[id] ?? 0;
    return { id, seconds: Math.max(logged, estimated), source: logged >= estimated ? "日志" : "快照估算" };
  });
  const played = games.filter((game) => game.seconds > 0);
  const sources = [...new Set(played.map((game) => game.source))];
  const seconds = sum(games.map((game) => game.seconds));
  const complete = !gameId && entry.api?.complete;
  if (!seconds && !complete) return null;
  return { seconds, games: played, label: sources.join("、") || "Steam 快照" };
}

function gameArtwork(id, name) {
  const artwork = element("span", undefined, "game-art");
  artwork.append(element("span", name));
  if (/^\d+$/.test(id)) {
    const img = element("img");
    img.alt = "";
    img.loading = "lazy";
    img.addEventListener("error", () => img.remove(), { once: true });
    img.src = "https://cdn.akamai.steamstatic.com/steam/apps/" + id + "/library_600x900.jpg";
    artwork.append(img);
  }
  return artwork;
}

function renderRhythm(year, data, gameId) {
  const games = data.hours?.[year] ?? {};
  const rows = gameId ? [games[gameId] ?? []] : Object.values(games);
  const hours = Array.from({ length: 24 }, (_, hour) => sum(rows.map((row) => row[hour] ?? 0)));
  const total = sum(hours);
  byId("play-rhythm").hidden = !total;
  if (!total) return;
  const windows = hours.map((value, hour) => value + hours[(hour + 1) % 24] + hours[(hour + 2) % 24]);
  const peak = windows.indexOf(Math.max(...windows));
  const clock = (hour) => String(hour % 24).padStart(2, "0") + ":00";
  byId("peak-slot").textContent = clock(peak) + "–" + clock(peak + 3);
  const game = gameId ? data.games[gameId] ?? "App " + gameId : "全部游戏";
  byId("peak-caption").textContent = year + " 年 · " + game + " · 最活跃的连续 3 小时，占本机记录的 " +
    Math.round(100 * windows[peak] / total) + "%。北京时间。";
  byId("hour-detail").textContent = "选择柱形查看该时段的累计时长。";
  const max = Math.max(...hours);
  byId("hour-chart").replaceChildren(...hours.map((seconds, hour) => {
    const label = clock(hour) + "–" + clock(hour + 1) + " · " + duration(seconds);
    const button = element("button", undefined, "hour");
    button.type = "button";
    button.title = label;
    button.setAttribute("aria-label", label);
    const bar = element("span", undefined, "hour-bar");
    const fill = element("i", undefined, (hour - peak + 24) % 24 < 3 ? "peak" : "");
    fill.style.height = (100 * seconds / max) + "%";
    bar.append(fill);
    button.append(bar, element("span", hour % 6 === 0 || hour === 23 ? String(hour).padStart(2, "0") : ""));
    button.addEventListener("click", () => { byId("hour-detail").textContent = label; });
    return button;
  }));
  const grid = data.weekdayHours?.[year] ?? {};
  const gridRows = gameId ? [grid[gameId] ?? []] : Object.values(grid);
  const cells = Array.from({ length: 168 }, (_, i) => sum(gridRows.map((row) => row[i] ?? 0)));
  const top = Math.max(...cells);
  byId("weekday-panel").hidden = !top;
  if (!top) return;
  const chart = byId("weekday-heat");
  const dayNames = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
  byId("weekday-detail").textContent = "北京时间 · 选择色块查看累计时长。";
  chart.replaceChildren(element("span"), ...hours.map((_, hour) =>
    element("span", hour % 6 === 0 ? clock(hour).slice(0, 2) : "")));
  for (const [day, name] of dayNames.entries()) {
    chart.append(element("span", name));
    for (let hour = 0; hour < 24; hour++) {
      const seconds = cells[day * 24 + hour];
      const level = seconds ? Math.ceil(4 * seconds / top) : 0;
      const label = name + " " + clock(hour) + "–" + clock(hour + 1) + " · " + duration(seconds);
      const cell = element("button", undefined, "level-" + level);
      cell.type = "button";
      cell.title = label;
      cell.setAttribute("aria-label", label);
      cell.addEventListener("click", () => { byId("weekday-detail").textContent = label; });
      chart.append(cell);
    }
  }
}

function renderSpire(year, data, gameId) {
  const modes = data.spire?.[year];
  const visible = gameId === "2868840" && Boolean(modes);
  byId("spire-panel").hidden = !visible;
  if (!visible) return;
  const characters = {IRONCLAD: "铁甲战士", SILENT: "静默猎手", NECROBINDER: "亡灵契约师",
    DEFECT: "故障机器人", REGENT: "储君", UNKNOWN: "未知角色"};
  const name = (key) => characters[key] ?? key;
  const modeName = {solo: "单人", coop: "联机"};
  byId("spire-summary").replaceChildren(...["solo", "coop"].flatMap((id) => {
    const mode = modes[id];
    if (!mode) return [];
    const finished = mode.won + mode.lost;
    const rate = finished ? Math.round(100 * mode.won / finished) + "%" : "—";
    const card = element("div", undefined, "spire-card");
    const heading = element("div", undefined, "spire-heading");
    heading.append(element("strong", modeName[id]), element("b", rate));
    card.append(heading, element("p", mode.won + " 胜 · " + mode.lost + " 负 · " + mode.abandoned + " 退出", "muted"));
    const detail = element("details");
    detail.append(element("summary", "角色与进阶分布"));
    const breakdown = (values, label) => Object.entries(values).map(([key, count]) =>
      label(key) + " ×" + count).join(" · ");
    detail.append(element("p", breakdown(mode.characters, name)),
      element("p", breakdown(mode.ascensions, (level) => "A" + level)));
    card.append(detail);
    return [card];
  }), element("p", "通关率按已结束对局计算，退出单列。", "muted"));
  const runs = (data.spireRuns ?? []).filter((run) => (run.at ?? run.date).startsWith(year + "-"));
  byId("spire-local").hidden = !runs.length;
  const outcome = {won: "通关", lost: "失败", abandoned: "退出"};
  byId("spire-runs").replaceChildren(...runs.map((run) => element("li",
    (run.at ? run.at.slice(0, 16).replace("T", " ") : run.date) + " · " + modeName[run.mode] + " · " +
    name(run.character) + " · A" + run.ascension + " · " + outcome[run.outcome])));
}

function renderYear(year, data, days, selectedDays, selectedGame) {
  renderRhythm(year, data, selectedGame);
  renderSpire(year, data, selectedGame);
  const months = Array.from({ length: 12 }, () => ({ seconds: 0, days: 0 }));
  const games = new Map();
  for (const [date, day] of Object.entries(selectedDays)) {
    if (!day || !date.startsWith(year + "-")) continue;
    const month = months[Number(date.slice(5, 7)) - 1];
    month.seconds += day.seconds;
    month.days++;
  }
  for (const [date, day] of Object.entries(days)) {
    if (!day || !date.startsWith(year + "-")) continue;
    for (const game of day.games) games.set(game.id, (games.get(game.id) ?? 0) + game.seconds);
  }
  const max = Math.max(1, ...months.map((month) => month.seconds));
  const detail = byId("month-detail");
  detail.textContent = "选择月份查看已记录时长和覆盖天数。";
  byId("monthly").replaceChildren(...months.map((month, index) => {
    const label = (index + 1) + "月";
    const description = label + " · " + (month.days ? duration(month.seconds) + " · 有 " + month.days + " 天的数据" : "缺记录");
    const button = element("button", undefined, "month");
    button.type = "button";
    button.title = description;
    button.setAttribute("aria-label", description);
    const track = element("span", undefined, month.days ? "month-track" : "month-track unknown");
    const fill = element("span");
    fill.style.height = (month.seconds ? Math.max(3, 100 * month.seconds / max) : 0) + "%";
    track.append(fill);
    button.append(track, element("span", label));
    button.addEventListener("click", () => { detail.textContent = description; });
    return button;
  }));

  const ranked = [...games].sort((a, b) => b[1] - a[1]);
  const total = sum(ranked.map(([, seconds]) => seconds));
  const highlight = byId("year-highlight");
  highlight.replaceChildren(element("strong", year + " 年"));
  if (ranked.length) {
    const [favorite] = ranked[0];
    highlight.append(" · " + games.size + " 款游戏 · 已记录 " + duration(total),
      element("span", "最常玩 " + (data.games[favorite] ?? "App " + favorite)));
  } else {
    highlight.append(" · 暂无游玩记录");
  }
  byId("game-shelf").hidden = !ranked.length;
  byId("game-wall").replaceChildren(...ranked.map(([id, seconds]) => {
    const item = element("li");
    const gameName = data.games[id] ?? "App " + id;
    const button = element("button", undefined, "game-card");
    button.type = "button";
    button.setAttribute("aria-pressed", String(selectedGame === id));
    button.append(gameArtwork(id, gameName), element("strong", gameName), element("span", duration(seconds), "muted"));
    button.addEventListener("click", () => {
      const filter = byId("game-filter");
      filter.value = id;
      filter.dispatchEvent(new Event("change"));
      byId("trend-title").focus();
    });
    item.append(button);
    return item;
  }));
  const gameName = data.games[selectedGame] ?? "App " + selectedGame;
  byId("trend-title").textContent = selectedGame ? gameName + " · 月度趋势" : "月度游玩时长";
  byId("game-records").hidden = !selectedGame;
  byId("game-detail").classList.toggle("split", Boolean(selectedGame));
  const records = Object.entries(selectedDays)
    .filter(([date, day]) => date.startsWith(year + "-") && day?.seconds > 0)
    .sort(([a], [b]) => b.localeCompare(a));
  byId("record-list").replaceChildren(...records.map(([date, day]) => {
    const row = element("li");
    row.append(element("time", date), element("span", duration(day.seconds)), element("span", day.label, "muted"));
    return row;
  }));
  if (selectedGame && !records.length) byId("record-list").append(element("li", "该年暂无游玩记录。"));
}

function renderHeatmap(year, data, days) {
  const grid = byId("heatmap");
  const months = byId("months");
  grid.replaceChildren();
  months.replaceChildren();
  byId("day-detail").textContent = "选择日期查看时长和来源。";
  byId("day-games").replaceChildren();
  const first = utcDay(year + "-01-01");
  const next = utcDay((year + 1) + "-01-01");
  const offset = (first.getUTCDay() + 6) % 7;
  const weeks = Math.ceil(((next - first) / dayMillis + offset) / 7);
  for (const row of [months, grid]) row.style.gridTemplateColumns = "repeat(" + weeks + ", 14px)";
  let selected;
  for (let stamp = +first; stamp < +next; stamp += dayMillis) {
    const current = new Date(stamp);
    const key = dayKey(current);
    const index = (stamp - first) / dayMillis + offset;
    const column = Math.floor(index / 7) + 1;
    if (current.getUTCDate() === 1) {
      const month = element("span", (current.getUTCMonth() + 1) + "月");
      month.style.gridColumn = column;
      months.append(month);
    }
    if (key > data.today) continue;
    const day = days[key];
    const minutes = (day?.seconds ?? 0) / 60;
    const level = [0, 30, 120, 240].filter((threshold) => minutes > threshold).length;
    const title = key + " · " + (day ? duration(day.seconds) + " · " + day.label : "缺记录");
    const button = element("button", undefined, "cell " + (day ? "level-" + level : "unknown"));
    button.type = "button";
    button.style.gridColumn = column;
    button.style.gridRow = index % 7 + 1;
    button.title = title;
    button.setAttribute("aria-label", title);
    button.setAttribute("aria-pressed", "false");
    button.addEventListener("click", () => {
      selected?.setAttribute("aria-pressed", "false");
      selected = button;
      button.setAttribute("aria-pressed", "true");
      byId("day-detail").textContent = title;
      byId("day-games").replaceChildren(...(day?.games ?? [])
        .sort((a, b) => b.seconds - a.seconds)
        .map(({ id, seconds, source }) => element("li", (data.games[id] ?? "App " + id) + " · " + duration(seconds) + " · " + source)));
    });
    grid.append(button);
  }
}

function renderPeriod(data, days, anchor, period) {
  const year = anchor.getUTCFullYear();
  const month = anchor.getUTCMonth();
  const monday = +anchor - ((anchor.getUTCDay() + 6) % 7) * dayMillis;
  const start = period === "week" ? monday : Date.UTC(year, period === "month" ? month : 0, 1);
  const end = period === "week" ? monday + 7 * dayMillis :
    period === "month" ? Date.UTC(year, month + 1, 1) : Date.UTC(year + 1, 0, 1);
  byId("period-range").textContent = dayKey(new Date(start)) + " 至 " + dayKey(new Date(end - dayMillis));
  const groups = [];
  const active = [];
  const calendar = [];
  const perGame = new Map();
  let covered = 0;
  let group;
  for (let stamp = start; stamp < end; stamp += dayMillis) {
    const date = new Date(stamp);
    const key = dayKey(date);
    if (period !== "year" || date.getUTCDate() === 1) {
      group = { label: period === "year" ? key.slice(0, 7) : key, days: 0, seconds: 0, games: new Map() };
      groups.push(group);
    }
    const day = days[key];
    calendar.push([key, key <= data.today ? day : null]);
    if (!day || key > data.today) continue;
    group.days++;
    covered++;
    group.seconds += day.seconds;
    if (day.seconds > 0) active.push([key, day]);
    for (const game of day.games) {
      perGame.set(game.id, (perGame.get(game.id) ?? 0) + game.seconds);
      group.games.set(game.id, (group.games.get(game.id) ?? 0) + game.seconds);
    }
  }
  const total = sum(groups.map(({ seconds }) => seconds));
  const ranked = [...perGame].sort((a, b) => b[1] - a[1]);
  const colors = new Map(ranked.slice(0, 4).map(([id], index) => [id, ["#ff762e", "#ececec", "#a9a9a9", "#ad562d"][index]]));
  const peak = Math.max(1, ...groups.map(({ seconds }) => seconds));
  const detail = byId("period-detail");
  detail.textContent = "有记录 " + covered + " 天。选择柱形查看明细。";
  const chart = byId("period-chart");
  chart.style.setProperty("--columns", groups.length);
  chart.replaceChildren(...groups.map((bucket, index) => {
    const label = bucket.label + " · " + (bucket.days ? duration(bucket.seconds) : "缺记录");
    const column = element("button", undefined, "period-column");
    column.type = "button";
    column.title = label;
    column.setAttribute("aria-label", label);
    const track = element("span", undefined, bucket.days ? "period-bar" : "period-bar unknown");
    const stack = element("span", undefined, "period-stack");
    stack.style.height = (100 * bucket.seconds / peak) + "%";
    for (const [id, seconds] of bucket.games) {
      const fill = element("i");
      fill.style.flexGrow = seconds;
      fill.style.background = colors.get(id) ?? "#686868";
      stack.append(fill);
    }
    const showLabel = period !== "month" || index % 5 === 0;
    track.append(stack);
    column.append(track, element("span", showLabel ? bucket.label.slice(-2) : ""));
    column.addEventListener("click", () => {
      const games = [...bucket.games].sort((a, b) => b[1] - a[1]).slice(0, 3);
      detail.textContent = [label, ...games.map(([id, seconds]) =>
        (data.games[id] ?? "App " + id) + " " + duration(seconds))].join(" · ");
    });
    return column;
  }));
  const longest = active.reduce((best, row) => !best || row[1].seconds > best[1].seconds ? row : best, null);
  const favorite = ranked[0];
  const visits = new Map();
  const weekdays = [];
  const weekends = [];
  for (const [date, day] of active) {
    const weekday = utcDay(date).getUTCDay();
    (weekday === 0 || weekday === 6 ? weekends : weekdays).push(day.seconds);
    for (const game of day.games) visits.set(game.id, (visits.get(game.id) ?? 0) + 1);
  }
  const returned = [...visits].sort((a, b) => b[1] - a[1] || perGame.get(b[0]) - perGame.get(a[0]))[0];
  const multiple = active.filter(([, day]) => day.games.length > 1).length;
  const median = (values) => {
    if (!values.length) return "—";
    values.sort((a, b) => a - b);
    return duration((values[Math.floor((values.length - 1) / 2)] + values[Math.floor(values.length / 2)]) / 2);
  };
  const cards = [
    ["已记录时长", covered ? duration(total) : "—", active.length + " 个游玩日 · " + ranked.length + " 款游戏"],
    ["最常玩", favorite ? data.games[favorite[0]] ?? "App " + favorite[0] : "—",
      favorite ? duration(favorite[1]) + " · 占 " + Math.round(100 * favorite[1] / total) + "%" : "暂无游戏时长"],
    ["最活跃的一天", longest ? longest[0] : "—", longest ? duration(longest[1].seconds) : "暂无活动记录"],
    ["多游戏日", multiple + " 天", active.length
      ? "占 " + active.length + " 个游玩日的 " + Math.round(100 * multiple / active.length) + "%"
      : "暂无游玩日"],
    ["最常回访", returned ? data.games[returned[0]] ?? "App " + returned[0] : "—",
      returned ? returned[1] + " 个游玩日 · " + duration(perGame.get(returned[0])) : "暂无游戏记录"],
    ["平日／周末", median(weekdays) + " ／ " + median(weekends),
      "每个活跃日的中位时长 · 样本 " + weekdays.length + "／" + weekends.length + " 天"],
  ];
  byId("period-insights").replaceChildren(...cards.map(([label, value, note]) => {
    const card = element("div", undefined, "insight");
    card.append(element("span", label, "muted"), element("strong", value), element("span", note, "muted"));
    return card;
  }));
  byId("journal-count").textContent = active.length + " 天";
  const journal = byId("period-journal");
  journal.classList.toggle("weekly-journal", period === "week");
  const entries = period === "week" ? calendar : [...active].reverse();
  journal.replaceChildren(...entries.map(([date, day]) => {
    const entry = element("article", undefined, "journal-entry");
    const heading = element("div", undefined, "journal-heading");
    const games = day?.games ?? [];
    const dateLabel = period === "week"
      ? date.slice(5) + " · " + ["日", "一", "二", "三", "四", "五", "六"][utcDay(date).getUTCDay()]
      : date;
    const dateNode = element("time", dateLabel);
    dateNode.dateTime = date;
    heading.append(dateNode, element("span", games.length
      ? games.length + " 款 · " + duration(day.seconds)
      : date > data.today ? "尚未到来" : day ? "0 分钟" : "缺记录"));
    const list = element("ul");
    for (const game of [...games].sort((a, b) => b.seconds - a.seconds)) {
      const row = element("li");
      const name = data.games[game.id] ?? "App " + game.id;
      const button = element("button", undefined, "journal-game");
      button.type = "button";
      button.append(gameArtwork(game.id, name), element("strong", name),
        element("span", duration(game.seconds) + " · " + game.source, "muted"));
      button.addEventListener("click", () => {
        byId("year").value = date.slice(0, 4);
        const filter = byId("game-filter");
        filter.value = game.id;
        filter.dispatchEvent(new Event("change"));
        byId("trend-title").focus();
      });
      row.append(button);
      list.append(row);
    }
    entry.append(heading, list);
    return entry;
  }));
  if (!entries.length) journal.append(element("p", "这个周期暂无游玩记录。", "muted"));
}

function render(data) {
  const today = utcDay(data.today);
  const days = Object.fromEntries(Object.entries(data.days).map(([key, entry]) => [key, summarize(entry)]));
  const picker = byId("period-date");
  picker.max = data.today;
  picker.value = Object.keys(days).filter((key) => days[key] && key <= data.today).sort().at(-1) ?? data.today;
  let period = "week";
  const controls = [...document.querySelectorAll("[data-period]")];
  const showPeriod = () => renderPeriod(data, days, utcDay(picker.value || data.today), period);
  for (const button of controls) button.addEventListener("click", () => {
    period = button.dataset.period;
    for (const control of controls) control.setAttribute("aria-pressed", String(control === button));
    showPeriod();
  });
  picker.addEventListener("change", showPeriod);
  showPeriod();
  const totals = Object.entries(data.totals);
  const active = Object.values(days).filter((day) => day?.seconds > 0);
  const recent = Array.from({ length: 7 }, (_, index) => days[dayKey(new Date(+today - index * dayMillis))]).filter(Boolean);
  byId("status").textContent = data.updated || active.length
    ? "每日图表来自设备日志和 Steam 快照。每款游戏每天取两种来源中较大的时长，避免重复计算。"
    : "暂无游玩数据。导入旧日志或完成首次 Steam 同步后，这里会显示记录。";
  if (data.updated) {
    byId("updated").textContent = "更新于 " + data.updated.slice(0, 16).replace("T", " ") + " · 北京时间";
    byId("lifetime").textContent = duration(sum(Object.values(data.totals)) * 60);
  }
  byId("active").textContent = Object.values(days).some(Boolean) ? active.length + " 天" : "—";
  byId("recent").textContent = recent.length ? duration(sum(recent.map((day) => day.seconds))) : "—";

  const availableYears = [...new Set([today.getUTCFullYear(), ...Object.keys(days).map((key) => Number(key.slice(0, 4)))])];
  const selector = byId("year");
  for (const year of availableYears.sort((a, b) => b - a)) {
    const choice = element("option", year + " 年");
    choice.value = year;
    selector.append(choice);
  }
  selector.value = Object.keys(days).filter((key) => days[key]).sort().at(-1)?.slice(0, 4) ?? today.getUTCFullYear();
  const filter = byId("game-filter");
  const gameIds = [...new Set(Object.values(days).flatMap((day) => day?.games.map(({ id }) => id) ?? []))];
  const name = (id) => data.games[id] ?? "App " + id;
  for (const id of gameIds.sort((a, b) => name(a).localeCompare(name(b), "zh-CN"))) {
    const option = element("option", name(id));
    option.value = id;
    filter.append(option);
  }
  const updateYear = () => {
    const year = Number(selector.value);
    const selectedDays = filter.value
      ? Object.fromEntries(Object.entries(data.days).map(([key, entry]) => [key, summarize(entry, filter.value)]))
      : days;
    renderYear(year, data, days, selectedDays, filter.value);
    renderHeatmap(year, data, selectedDays);
  };
  selector.addEventListener("change", updateYear);
  filter.addEventListener("change", updateYear);
  updateYear();

  const hasLifetimeData = totals.some(([, minutes]) => minutes > 0);
  byId("lifetime-panel").hidden = !hasLifetimeData;
  if (hasLifetimeData) {
    for (const [id, minutes] of totals.filter(([, minutes]) => minutes > 0).sort((a, b) => b[1] - a[1]).slice(0, 10)) {
      const item = element("li");
      const content = element("div", undefined, "rank-item");
      content.append(element("span", data.games[id] ?? "App " + id), element("span", duration(minutes * 60)));
      item.append(content);
      byId("ranking").append(item);
    }
  }
  if (data.intervals.length) {
    byId("gap-panel").hidden = false;
    for (const interval of data.intervals.slice().reverse()) {
      byId("intervals").append(element("li", interval.start.slice(0, 10) + " 至 " + interval.end.slice(0, 10) + " · " + duration(interval.seconds)));
    }
  }
}

fetch("dashboard.json")
  .then((response) => {
    if (!response.ok) throw new Error("无法读取看板数据");
    return response.json();
  })
  .then(render)
  .catch(() => { byId("status").textContent = "无法读取看板数据。请确认已生成站点，并通过 HTTP 打开页面。"; });
