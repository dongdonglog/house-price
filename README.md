# 广东房价地图

在地图上点选广东 21 市的区县、街镇和小区，查看每平方米参考售价与整租挂牌。也可以直接搜村名或巷名，对照附近小区的报价与距离。

**[打开地图 ↗](https://dongdonglog.github.io/house-price/)**　·　[深圳航城街道](https://dongdonglog.github.io/house-price/?street=440306009)　·　[数据与计算方法](docs/data.md)　·　[反馈问题](https://github.com/dongdonglog/house-price/issues/new/choose)

[![自动检查](https://github.com/dongdonglog/house-price/actions/workflows/check.yml/badge.svg?branch=main)](https://github.com/dongdonglog/house-price/actions/workflows/check.yml)
[![代码许可 MIT](https://img.shields.io/badge/code-MIT-087869)](LICENSE)
[![Go 1.23+](https://img.shields.io/badge/Go-1.23%2B-007d9c)](go.mod)

[![广东省房价与租金地图，左侧点选城市，右侧查看价格和租金](docs/map.png)](https://dongdonglog.github.io/house-price/)

## 试试这三个地方

| 地点 | 操作 | 可以看到什么 |
| --- | --- | --- |
| 深圳 · 航城街道 | [进入街道地图](https://dongdonglog.github.io/house-price/?street=440306009)，点底部图例 | 在同一张图里切换小区、村落和巷道 |
| 广州 · 九兜巷 | 搜索 `广州 九兜巷`，选择巷道 | 高亮路段，查看附近小区的报价与距离 |
| 阳江 · 江城区 | [打开区县](https://dongdonglog.github.io/house-price/?district=441702)，选择街镇 | 区分已收录的地图边界和仅有名录的街镇 |

<details>
<summary>查看巷道定位、街镇与社区截图</summary>

![九兜巷与附近小区](assets/screenshot-lane.png)

| 街镇下钻 | 社区边界 |
| --- | --- |
| ![广州天河](assets/screenshot-street.png) | ![深圳福田](assets/screenshot-subcommunities.png) |

</details>

## 怎么读价格

**2026 年 12 月公开快照** · 17,035 个小区点位 · 5,137 条整租挂牌 · 853 个街镇边界 · 539 个社区或村边界。价格榜单对应 2026 年 11 月，网站不会实时同步挂牌。

- **看来源**　小区样本不足时，卡片会标明商圈或区县参考。单条整租挂牌仅展示原房源，不按面积外推。
- **看距离**　村巷卡片会列出附近小区。附近楼盘的单价不能当作村内自建房或整条巷子的行情。
- **看覆盖**　各地数据密度不同。可查看[逐街镇覆盖表](data/street-report.csv)，空值表示缺少样本。所有价格仅作参考，实际成交价可能不同。

## 本地运行

下载仓库后可直接用浏览器打开 `index.html`。也可使用 Go 1.23 或更高版本启动本地服务，无需配置地图密钥。

```sh
git clone https://github.com/dongdonglog/house-price.git
cd house-price
go run ./cmd/gdhouse serve
```

打开 [localhost:8791](http://127.0.0.1:8791/)。需要静态部署时，用 Node.js 22 运行 `node scripts/site.js`，将生成的 `dist/` 目录发布到静态托管服务。

## 开发与贡献

- [开发指南](docs/data.md#开发与复现) 包含 Go 构建、浏览器测试和按月更新说明。公开仓库不附带原始采集缓存、本机研究图层或私人导入记录。
- [贡献指南](CONTRIBUTING.md) 说明如何报告边界错误、补充样本和提交代码。请勿公开电话、精确门牌或未脱敏的房源信息。

源代码采用 [MIT 许可](LICENSE)。行政区轮廓来自 DataV.GeoAtlas，街镇和地名数据来自 [© OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)（ODbL）。价格来源包括房天下和中国房价行情。第三方数据与组件适用各自许可，详见[来源与许可](docs/data.md#贡献与许可)。
