# Daily Scheduler (v2)

统一入口：`scripts/run-daily-monitor.sh`  
默认每天执行腾讯+阿里两家，并写日志到 `data/logs/`。

## 1) 手工执行（验证用）

```bash
/bin/bash /opt/vibe_coding-learning/competitive_analysis/scripts/run-daily-monitor.sh
```

可选测试参数（快速验证）：

```bash
LIMIT=1 /bin/bash /opt/vibe_coding-learning/competitive_analysis/scripts/run-daily-monitor.sh
```

## 2) 配置 cron 每日定时

示例：每天北京时间 09:00 执行一次。

```bash
crontab -l 2>/dev/null > /tmp/competitive_analysis_cron.txt || true
echo 'CRON_TZ=Asia/Shanghai' >> /tmp/competitive_analysis_cron.txt
echo '0 9 * * * /bin/bash /opt/vibe_coding-learning/competitive_analysis/scripts/run-daily-monitor.sh >> /opt/vibe_coding-learning/competitive_analysis/data/logs/cron.log 2>&1' >> /tmp/competitive_analysis_cron.txt
crontab /tmp/competitive_analysis_cron.txt
rm -f /tmp/competitive_analysis_cron.txt
```

## 3) 验证是否生效

- 查看任务是否写入：`crontab -l`
- 查看执行日志：`tail -n 50 /opt/vibe_coding-learning/competitive_analysis/data/logs/cron.log`
- 查看产物索引：
  - `data/providers/tencent/runs/tencent-YYYY-MM-DD.json`
  - `data/providers/aliyun/runs/aliyun-YYYY-MM-DD.json`

