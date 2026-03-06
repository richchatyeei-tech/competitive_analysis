# 项目结构（v2，已重构）

```text
competitive_analysis/
├── config/
│   └── providers/
│       ├── tencent.yaml                # 腾讯云 provider 配置
│       └── aliyun.yaml                 # 阿里云 provider 配置
├── data/
│   └── providers/
│       ├── tencent/
│       │   ├── raw/{date}/{id}/raw.html|meta.json
│       │   ├── clean/{date}/{id}/clean.json|normalized.json
│       │   ├── discovered/
│       │   │   ├── hierarchy-tencent.json
│       │   │   ├── targets-tencent-{date}.json
│       │   │   └── history/hierarchy-tencent-{date}.json
│       │   ├── diff/{date}/overview-list-diff-tencent.json
│       │   ├── diff/{date}/interfaces-diff-tencent.json
│       │   └── runs/tencent-{date}.json
│       └── aliyun/
│           ├── raw/{date}/{id}/raw.html|meta.json
│           ├── clean/{date}/{id}/clean.json|normalized.json
│           ├── discovered/
│           │   ├── hierarchy-aliyun.json
│           │   ├── targets-aliyun-{date}.json
│           │   └── history/hierarchy-aliyun-{date}.json
│           ├── diff/{date}/overview-list-diff-aliyun.json
│           ├── diff/{date}/interfaces-diff-aliyun.json
│           └── runs/aliyun-{date}.json
├── docs/
│   ├── MVP-PRD.md
│   ├── API-DOC-CRAWL.md
│   ├── DATA-STRUCTURE.md
│   ├── MULTI-PROVIDER-ARCH.md
│   └── PROJECT-STRUCTURE.md
├── logs/
└── scripts/
    └── run-monitor-v2.js               # 统一入口（多厂商）
```

## 常用查看路径

- 腾讯云当日概览增减：`data/providers/tencent/diff/{date}/overview-list-diff-tencent.json`
- 腾讯云当日接口差异：`data/providers/tencent/diff/{date}/interfaces-diff-tencent.json`
- 阿里云当日概览增减：`data/providers/aliyun/diff/{date}/overview-list-diff-aliyun.json`
- 阿里云当日接口差异：`data/providers/aliyun/diff/{date}/interfaces-diff-aliyun.json`
- 单次运行索引（产物总入口）：`data/providers/{provider}/runs/{provider}-{date}.json`
