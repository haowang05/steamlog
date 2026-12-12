# Steam 游玩记录

本地导入 Steam 日志，生成每日活动和游玩打卡。GitHub Actions 把已提交的逐日汇总部署到 GitHub Pages。

## 在 Windows 预览

需要 Python 3.10 或更高版本。以下命令在 PowerShell 运行。

```powershell
Set-Location G:\steamlog
python steamlog.py build
python -m http.server 8000 --bind 127.0.0.1 --directory dist
```

打开 [本地看板](http://127.0.0.1:8000)。首次运行会看到空白状态，导入或同步后重新运行 build 即可更新。

## 补录旧日志

到 Steam **客户端的安装目录**找 logs 文件夹。Windows 常见位置是 `C:\Program Files (x86)\Steam\logs`，也可以从任务管理器打开 Steam 进程所在位置。游戏库目录通常只有游戏文件。用实际路径替换下面的示例。

```powershell
python steamlog.py import-logs "C:\Program Files (x86)\Steam\logs\gameprocess_log.txt"
python steamlog.py import-names "C:\Program Files (x86)\Steam" "G:\SteamLibrary"
python steamlog.py build
```

同一设备的轮换日志可以作为多个参数一起传入，便于配对跨文件的启动和退出记录。不同设备分开运行。再次导入同一批文件不会重复计时，同一游戏的重叠进程时段按并集计算。默认按北京时间解释日志；其他地区导入时可传 `--timezone Asia/Tokyo` 等 IANA 时区名，Windows 若缺少相应时区数据可运行 `python -m pip install tzdata`。

导入结果在 `data/sessions.json`，含 AppID 和起止时间。历史日志可能包含多位用户的会话，请使用自己的日志。日志里只剩一个端点的会话无法恢复。

`import-names` 从 Steam 安装清单和支持的本地缓存读取已有会话的游戏名称，保存到 `data/game-names.json`。可以按实际安装位置调整示例中的目录。后续 Steam API 同步也会提供名称。暂时无法匹配的游戏显示为 AppID。

## 部署到 GitHub Pages

1. 运行 `python steamlog.py export-daily`，把旧会话转换为按天、按游戏汇总的时长。将代码、`data/daily-history.json` 和 `data/game-names.json` 提交到 GitHub 的 `main` 分支。`data/sessions.json` 已加入 Git 忽略规则。
2. 在 **Settings → Pages** 将 Source 设置为 **GitHub Actions**。推送汇总后触发发布，也可以通过 **Actions → Steam dashboard → Run workflow** 手动重新发布。
3. 本地日志更新后，重新运行 `import-logs`、`import-names` 和 `export-daily`，再推送 `data/daily-history.json` 和 `data/game-names.json`。当前工作流只负责发布。

默认 Pages 站点公开，`dashboard.json` 中的游戏名、时长及日期也可被访问。公开仓库中的逐日汇总和 API 快照同样公开。原始日志和含精确起止时间的 `data/sessions.json` 保存在本地。

## 时长口径

- 累计排行用最后一份 Steam 快照，既有游玩时长在首次同步后即可看到。
- 日历把相邻两个凌晨快照的差值近似归到前一个日期。连续快照中缺失、新增或时长倒退的游戏会使当天统计不完整。漏采或在白天手动采集导致的较大区间单独显示，避免分摊到具体日期。
- 每日活动按游戏取本地日志和 Steam 估算中较大的值，以避免把重叠记录相加。部分设备日志和 Steam 离线回传都可能导致估算偏差。只在完整且增量为零的快照区间显示零分钟，其他没有记录的日期显示缺记录。
- Steam Replay 历年统计可在 [官方回顾](https://store.steampowered.com/replay/) 查看。当前版本通过日志补录逐日数据。

