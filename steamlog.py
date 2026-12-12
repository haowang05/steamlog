import argparse
from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone
import json
import os
from pathlib import Path
import re
import shutil
import struct
import tempfile
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import urlopen
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent
CHINA = timezone(timedelta(hours=8))
UTC = timezone.utc
DAY = timedelta(days=1)
STAMP = r"\[(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})\]\s+"
PROCESS = re.compile(STAMP + r"AppID (\d+) (adding PID|no longer tracking PID) (\d+)\b")


def read_json(path, default):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as file:
        pending = Path(file.name)
        try:
            json.dump(value, file, ensure_ascii=False, separators=(",", ":"))
            file.write("\n")
        except BaseException:
            file.close()
            pending.unlink(missing_ok=True)
            raise
    try:
        pending.replace(path)
    finally:
        pending.unlink(missing_ok=True)


def merge_intervals(rows):
    by_game = defaultdict(list)
    for appid, start, end in rows:
        by_game[appid].append((start, end))
    merged = []
    for appid, spans in sorted(by_game.items()):
        for start, end in sorted(spans):
            if merged and merged[-1][0] == appid and start < merged[-1][2]:
                merged[-1][2] = max(end, merged[-1][2])
            else:
                merged.append([appid, start, end])
    return merged


def import_logs(args):
    source_zone = CHINA if args.timezone == "Asia/Shanghai" else ZoneInfo(args.timezone)
    events = set()
    for path in args.logs:
        with path.open(encoding="utf-8-sig", errors="replace") as file:
            for line in file:
                match = PROCESS.match(line)
                if match:
                    stamp, appid, action, pid = match.groups()
                    instant = datetime.fromisoformat(stamp).replace(tzinfo=source_zone)
                    events.add((int(instant.timestamp()), appid, pid, action == "adding PID"))

    active = {}
    sessions = []
    for instant, appid, pid, started in sorted(events):
        key = (appid, pid)
        if started:
            active[key] = instant
        else:
            start = active.pop(key, None)
            if start is not None and start < instant:
                sessions.append([appid, start, instant])
    if not sessions:
        raise ValueError("没有找到可配对的开始和结束记录。请检查日志路径和格式。")
    path = args.data / "sessions.json"
    merged = merge_intervals(read_json(path, []) + sessions)
    write_json(path, merged)
    print(f"匹配到 {len(sessions)} 条进程记录，合并后共保存 {len(merged)} 次游玩。")


def collect(args):
    key = os.environ.get("STEAM_API_KEY", "").strip()
    steamid = os.environ.get("STEAM_USER_ID", "").strip()
    if not key or not re.fullmatch(r"\d{17}", steamid):
        raise ValueError("请设置 STEAM_API_KEY 和 17 位 STEAM_USER_ID。")
    query = urlencode(dict(key=key, steamid=steamid, include_appinfo=1, include_played_free_games=1))
    endpoint = "https://api.steampowered.com/IPlayerService/GetOwnedGames/v0001/"
    try:
        with urlopen(f"{endpoint}?{query}", timeout=30) as response:
            payload = json.load(response).get("response", {})
    except HTTPError as error:
        raise ValueError(f"Steam API 返回 HTTP {error.code}。") from None
    except (URLError, TimeoutError, json.JSONDecodeError):
        raise ValueError("Steam API 请求失败或返回了无效数据。") from None

    raw_games = payload.get("games")
    if raw_games is None and payload.get("game_count") == 0:
        raw_games = []
    if not isinstance(raw_games, list) or payload.get("game_count") != len(raw_games):
        raise ValueError("Steam 没有返回完整的游戏库。请检查 SteamID、游戏详情和游玩时长的可见性。")
    games = {}
    for game in raw_games:
        appid = str(game["appid"])
        minutes = game.get("playtime_forever")
        if type(minutes) is not int or minutes < 0:
            raise ValueError("Steam 返回了无效的时长。")
        games[appid] = [game.get("name") or f"App {appid}", minutes]

    now = datetime.now(CHINA)
    snapshots = args.data / "snapshots"
    existing = sorted(snapshots.glob("*.json"))
    if not games and existing and read_json(existing[-1], {})["games"]:
        raise ValueError("此次同步返回了空库，已保留上次数据。")
    write_json(snapshots / f"{now:%Y-%m-%dT%H%M%S%f}.json",
               {"at": now.isoformat(timespec="seconds"), "games": games})
    print(f"已记录 {len(games)} 款游戏的累计时长。")


def cached_games(path, appids):
    data = path.read_bytes()
    # Version 29 stores binary KeyValues field names in a shared string table.
    if len(data) < 16 or data[:4] != bytes.fromhex("29445607"):
        return {}
    table = struct.unpack_from("<Q", data, 8)[0]
    if not 16 <= table <= len(data) - 4:
        return {}
    keys = data[table + 4:].split(b"\0")
    if b"common" not in keys or b"name" not in keys:
        return {}
    common = b"\0" + struct.pack("<I", keys.index(b"common"))
    name_field = b"\1" + struct.pack("<I", keys.index(b"name"))
    marker = common + name_field
    result = {}
    offset = 16
    while offset + 8 <= table:
        appid, size = struct.unpack_from("<II", data, offset)
        end = offset + 8 + size
        if not appid or size < 60 or end > table:
            break
        appid = str(appid)
        if appid in appids:
            start = data.find(marker, offset + 68, end)
            if start >= 0:
                start += len(marker)
                stop = data.find(b"\0", start, end)
                if stop > start:
                    result[appid] = data[start:stop].decode("utf-8", errors="replace")
        offset = end
    return result


def import_names(args):
    sessions = read_json(args.data / "sessions.json", [])
    appids = {appid for appid, _, _ in sessions}
    path = args.data / "game-names.json"
    names = read_json(path, {})
    for library in args.libraries:
        cache = library / "appcache" / "appinfo.vdf"
        if cache.is_file():
            names.update(cached_games(cache, appids))
        for manifest in (library / "steamapps").glob("appmanifest_*.acf"):
            appid = manifest.stem.removeprefix("appmanifest_")
            if appid in appids:
                name = re.search(r'^\s*"name"\s+"(.+)"\s*$', manifest.read_text(encoding="utf-8-sig"), re.M)
                if name:
                    names[appid] = name[1]
    write_json(path, names)
    print(f"已识别 {len(appids & names.keys())}/{len(appids)} 个 AppID 的游戏名称。")


def add_log_days(sessions, days):
    for appid, start, end in merge_intervals(sessions):
        current = datetime.fromtimestamp(start, CHINA)
        finish = datetime.fromtimestamp(end, CHINA)
        while current < finish:
            tomorrow = datetime.combine(current.date() + DAY, time(), CHINA)
            cutoff = min(tomorrow, finish)
            seconds = int((cutoff - current).total_seconds())
            days[current.date().isoformat()]["log"][appid] += seconds
            current = cutoff


def export_daily(args):
    days = defaultdict(lambda: {"log": defaultdict(int)})
    source = args.data / "sessions.json"
    if not source.is_file():
        raise ValueError("找不到本地 sessions.json，已保留已有的每日汇总。")
    add_log_days(read_json(source, []), days)
    write_json(args.data / "daily-history.json", {
        day: entry["log"] for day, entry in sorted(days.items())
    })


def hourly_activity(sessions):
    years = defaultdict(dict)
    weekdays = defaultdict(dict)
    for appid, start, end in merge_intervals(sessions):
        while start < end:
            hour = datetime.fromtimestamp(start, CHINA)
            boundary = int((hour.replace(minute=0, second=0) + timedelta(hours=1)).timestamp())
            cutoff = min(boundary, end)
            bins = years[str(hour.year)].setdefault(appid, [0] * 24)
            bins[hour.hour] += cutoff - start
            grid = weekdays[str(hour.year)].setdefault(appid, [0] * 168)
            grid[hour.weekday() * 24 + hour.hour] += cutoff - start
            start = cutoff
    return years, weekdays


def import_spire(args):
    runs = {}
    for path in sorted(args.profile.rglob("*.run")):
        try:
            run = json.loads(path.read_text(encoding="utf-8-sig"))
            players = run["players"]
            stamp = datetime.fromtimestamp(run["start_time"], CHINA)
            ascension = run["ascension"]
            if not players or type(ascension) is not int or not isinstance(run["win"], bool):
                continue
            player = players[0] if len(players) == 1 else next(
                (player for player in players if str(player.get("id")) == args.profile.name), {}
            )
            outcome = "abandoned" if run.get("was_abandoned") else "won" if run["win"] else "lost"
            runs[(run["start_time"], run.get("seed"))] = {
                "at": stamp.isoformat(), "mode": "coop" if len(players) > 1 else "solo",
                "character": player.get("character", "UNKNOWN").removeprefix("CHARACTER."),
                "ascension": ascension, "outcome": outcome,
            }
        except (ValueError, TypeError, KeyError, OSError, OverflowError, AttributeError):
            continue
    if not runs:
        raise ValueError("未找到可读取的尖塔对局，保留现有汇总。")
    records = sorted(runs.values(), key=lambda run: run["at"], reverse=True)
    summary = {}
    for run in records:
        modes = summary.setdefault(run["at"][:4], {})
        mode = modes.setdefault(run["mode"], {"won": 0, "lost": 0, "abandoned": 0,
                                             "characters": {}, "ascensions": {}})
        mode[run["outcome"]] += 1
        for field, group in (("character", "characters"), ("ascension", "ascensions")):
            key = str(run[field])
            mode[group][key] = mode[group].get(key, 0) + 1
    write_json(args.data / "spire-summary.json", summary)
    write_json(args.data / "spire-runs.json", [
        {"date": run["at"][:10], **{key: value for key, value in run.items() if key != "at"}}
        for run in records
    ])
    write_json(args.data / "spire-runs.local.json", records)
    print(f"已导出 {len(records)} 局，公开记录只保留日期，不含玩家 ID。")


def build(args):
    snapshots = [read_json(path, {}) for path in sorted((args.data / "snapshots").glob("*.json"))]
    daily = {}
    names = read_json(args.data / "game-names.json", {})
    for snapshot in snapshots:
        instant = datetime.fromisoformat(snapshot["at"]).astimezone(CHINA)
        # Keep the sample nearest the start of each day. Later manual runs still update the ranking.
        daily.setdefault(instant.date(), (instant, snapshot["games"]))
        names.update({appid: game[0] for appid, game in snapshot["games"].items()
                      if game[0] != f"App {appid}"})
    days = defaultdict(lambda: {"log": defaultdict(int), "api": None})
    intervals = []
    for (start, before), (end, after) in zip(daily.values(), list(daily.values())[1:]):
        common = before.keys() & after.keys()
        differences = {appid: (after[appid][1] - before[appid][1]) * 60 for appid in common}
        valid = {appid: seconds for appid, seconds in differences.items() if seconds >= 0}
        increases = {appid: seconds for appid, seconds in valid.items() if seconds}
        complete = before.keys() == after.keys() and len(valid) == len(after)
        if end.date() - start.date() == DAY and start.hour < 2 and end.hour < 2:
            if valid or complete:
                days[start.date().isoformat()]["api"] = {
                    "seconds": increases, "complete": complete,
                }
        elif increases:
            intervals.append({"start": start.isoformat(), "end": end.isoformat(),
                              "seconds": sum(increases.values())})
    session_file = args.data / "sessions.json"
    sessions = []
    if session_file.exists():
        sessions = read_json(session_file, [])
        add_log_days(sessions, days)
    else:
        for day, games in read_json(args.data / "daily-history.json", {}).items():
            days[day]["log"].update(games)
    latest = snapshots[-1] if snapshots else None
    result = {
        "days": dict(sorted(days.items())),
        "intervals": intervals,
        "games": names,
        "totals": {appid: game[1] for appid, game in latest["games"].items()} if latest else {},
        "updated": latest["at"] if latest else None,
        "today": datetime.now(CHINA).date().isoformat(),
    }
    if sessions:
        result["hours"], result["weekdayHours"] = hourly_activity(sessions)
    result["spire"] = read_json(args.data / "spire-summary.json", {})
    local_runs = args.data / "spire-runs.local.json"
    if local_runs.is_file():
        result["spireRuns"] = read_json(local_runs, [])
    else:
        result["spireRuns"] = read_json(args.data / "spire-runs.json", [])
    shutil.copytree(ROOT / "site", args.output, dirs_exist_ok=True)
    write_json(args.output / "dashboard.json", result)
    print(f"已生成 {args.output}，包含 {len(days)} 天的记录。")


def main():
    parser = argparse.ArgumentParser(description="Steam 游玩时长看板")
    parser.add_argument("--data", type=Path, default=ROOT / "data")
    commands = parser.add_subparsers(dest="command", required=True)
    importer = commands.add_parser("import-logs")
    importer.add_argument("logs", type=Path, nargs="+", help="同一设备的游戏进程日志，可包含轮换文件")
    importer.add_argument("--timezone", default="Asia/Shanghai", help="原日志的时区")
    metadata = commands.add_parser("import-names")
    metadata.add_argument("libraries", type=Path, nargs="+", help="Steam 客户端和游戏库目录")
    commands.add_parser("collect")
    commands.add_parser("export-daily")
    spire = commands.add_parser("import-spire")
    spire.add_argument("profile", type=Path, help="SlayTheSpire2/steam 下的账号目录")
    builder = commands.add_parser("build")
    builder.add_argument("--output", type=Path, default=ROOT / "dist")
    args = parser.parse_args()
    try:
        commands_by_name = {"import-logs": import_logs, "import-names": import_names,
                            "collect": collect, "export-daily": export_daily,
                            "import-spire": import_spire, "build": build}
        commands_by_name[args.command](args)
    except (ValueError, OSError, KeyError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
