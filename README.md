# 房价地图

在一张地图上比较房价和租金。选城市、点区县，再看街镇、小区和村巷。电脑和手机都可以用，无需注册或地图密钥。

**[打开地图 ↗](https://dongdonglog.github.io/house-price/)**　·　[各地区覆盖情况](docs/markets.md)　·　[地图数据说明](docs/regions.md)　·　[本机管理后台](docs/admin.md)　·　[反馈问题](https://github.com/dongdonglog/house-price/issues/new/choose)

[![自动检查](https://github.com/dongdonglog/house-price/actions/workflows/check.yml/badge.svg?branch=main)](https://github.com/dongdonglog/house-price/actions/workflows/check.yml)
[![代码许可 MIT](https://img.shields.io/badge/code-MIT-087869)](LICENSE)
[![Go 1.23+](https://img.shields.io/badge/Go-1.23%2B-007d9c)](go.mod)

[![广东房价地图与城市房价、月租单价排行](docs/map.png)](https://dongdonglog.github.io/house-price/)

## 选一个地区

[广东](https://dongdonglog.github.io/house-price/?region=440000)　·　[北京](https://dongdonglog.github.io/house-price/?region=110000)　·　[上海](https://dongdonglog.github.io/house-price/?region=310000)　·　[浙江](https://dongdonglog.github.io/house-price/?region=330000)　·　[福建](https://dongdonglog.github.io/house-price/?region=350000)　·　[长沙](https://dongdonglog.github.io/house-price/?region=430100)　·　[江苏](https://dongdonglog.github.io/house-price/?region=320000)　·　[四川](https://dongdonglog.github.io/house-price/?region=510000)

**78 个市州 · 70,500 个小区点位 · 16,233 条整租挂牌 · 4,488 个街镇边界**

| 想查什么 | 可以这样试 |
| --- | --- |
| 同一省的租金差多少 | 打开[四川租金地图](https://dongdonglog.github.io/house-price/?region=510000&metric=rent)，点排行表头切换指标或排序 |
| 一个街道有哪些小区和村落 | 打开[深圳航城街道](https://dongdonglog.github.io/house-price/?street=440306009)，点图例切换小区、村落和巷道 |
| 胡同附近的小区多少钱 | 进入[北京](https://dongdonglog.github.io/house-price/?region=110000)，搜索“兵部洼胡同”，点附近小区查看详情 |
| 只有街镇名，找不到边界 | 打开[丽水莲都区](https://dongdonglog.github.io/house-price/?district=331102)，点[紫金街道](https://dongdonglog.github.io/house-price/?street=331102001)定位，或直接选择村落 |

城市和行政区县可跨地区搜索。查小区、街道和村巷时，先选所在地区。北京、上海、长沙从区县开始，长沙仅覆盖长沙市。

<details>
<summary>查看租金地图、街道下钻和胡同定位截图</summary>

![四川租金地图和城市排行](docs/rent.png)
![深圳航城街道的小区、村落和巷道](docs/projects.png)
![北京兵部洼胡同路段与周边小区](docs/hutong.png)

</details>

## 怎么读价格

**2026 年 12 月公开快照**。月度榜单以 2026 年 11 月为主。售价单位为元/㎡，租金单价为元/月/㎡。单套房源的挂牌月租以元/月显示。公开报价可能过期或重复，请勿据此推断实际成交价。

- **看样本**　地图和排行保留缺价区域。详情中的全市参考、区县参考和历史月份会单独标出。仅一套整租样本时不按其他面积推算月租。
- **看范围**　街镇和社区按同区样本点与非官方边界近似匹配。缺边界时使用有依据的地名点或名录。村巷附近楼盘的价格不能代表整条巷子或村内自建房。
- **看覆盖**　广东以外的七个地区共 493 个区县，486 个有本地售价参考，463 个有单位面积租金，462 个两者兼有。26 个区县的售价为历史参考，59 个区县的租金只来自一套整租挂牌。小区报价、商圈价与单套挂牌仅反映局部样本。详见[缺口和补充来源](docs/market-gaps.md)、[分地区行情表](docs/markets.md)、[街镇和村巷覆盖表](docs/regions.md)与[广东数据指南](docs/data.md)。

## 本地运行

可以下载后打开 `index.html`，也可以用 Go 1.23 或更高版本启动本地服务。

```sh
git clone https://github.com/dongdonglog/house-price.git
cd house-price
go run ./cmd/gdhouse serve
```

打开 [localhost:8791](http://127.0.0.1:8791/)。页面仅加载当前地区的数据，查村巷时才加载背景道路。用 Node.js 22 运行 `npm run build:site` 可生成独立的 `dist/` 目录，适合 GitHub Pages 等静态托管服务。

### 可选的价格管理后台

Linux 和 macOS 用户可在另一个终端启动 [PocketBase](https://github.com/pocketbase/pocketbase) 管理界面。

```sh
admin/manage.sh start
```

按终端提示获取首次登录信息。后台支持省、市、区县和市场片区的价格修正、审核、撤回与审计。仅绑定本机回环地址，公开网页不访问数据库。修正通过后需导出并重新发布静态快照，详见[管理指南](docs/admin.md)。

## 开发与贡献

| 命令 | 用途 |
| --- | --- |
| `go test -race ./...` | 检查 Go 服务和广东数据处理 |
| `npm run check:regions` | 离线校验地名索引、区域归属、统计口径和道路 |
| `npm ci && npm run test:regions` | 在本机服务启动后用 Chrome 验证八地区交互及新增区县，支持设置 `CHROME_BIN` 和 `BASE_URL` |
| `npm run test:admin` | 用临时数据库测试登录、审批、导出和撤回 |

公开站展示最近一次人工发布的快照。维护者可用 `npm run refresh:preview` 离线校验，或按[每月更新与预览](docs/refresh.md)配置本机采集和检查。

数据更新按[广东](docs/data.md#开发与复现)、[七地区行情](docs/markets.md#更新快照)和[地理图层](docs/regions.md)分别进行。欢迎[提交修正](CONTRIBUTING.md)。请勿提交私人住址、电话、登录凭据或未经脱敏的原始页面。

## 来源与许可

项目代码使用 [MIT 许可](LICENSE)。地图使用 [Apache ECharts](https://github.com/apache/echarts)，界面图标取自 [Lucide](https://github.com/lucide-icons/lucide)（[许可](vendor/lucide.LICENSE)），地区概览使用 AI 生成的城市插画。

行政区轮廓来自 [DataV.GeoAtlas](https://help.aliyun.com/zh/datav/datav-7-0/user-guide/datav-geoatlas-widgets/)，仅供学习交流。街镇、社区、地名和道路数据来自 [© OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)（ODbL），区划名录使用 [AreaCity](https://github.com/xiangyuecn/AreaCity-JsSpider-StatsGov)。行情来源包括房天下、中国房价行情、聚汇和安居客。第三方组件与数据适用各自许可和使用条件，见[广东来源与许可](docs/data.md#贡献与许可)、[地图来源](docs/regions.md#数据来源和使用范围)和[行情来源](docs/markets.md#口径与来源)。
