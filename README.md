# 广东房价地图

公开版附带可直接使用的静态快照。原始采集缓存、本机研究边界及私有导入数据不随仓库分发。浏览地图无需构建，重新采集和重算需要另备来源数据。运行 `node scripts/site.js` 可生成用于静态托管的 `dist/` 目录。

按城市、街道、村和巷子查找住宅参考价与整租挂牌。Go 负责采集、离线构建与本地服务，浏览器使用 ECharts。随项目提供的快照可离线浏览。

![广州越秀九兜巷的路段与附近小区参考价](assets/screenshot-lane.png)

价格卡片默认按 30㎡ 估算，展开可对照 20、30、50、70、90㎡。总价按单价乘面积，取到 0.1 万元，月租取到 10 元。缺少单价不推算，区县或商圈参考会单独标注。
选择街道后再次点击，或点击详情卡片的查看按钮。已定位的村落、巷道和小区可在同一张地图上浏览，点击图例切换分类。示例路径 `/?street=440306009`（深圳航城街道）。村落按地名点、巷道按代表点落入街道范围筛选，不能据此判断整条巷子的行政归属。点位附近价格仅供对照。

## 先试三个地方

直接打开 [index.html](index.html)，或在项目根目录用 Go 1.23 及以上版本启动服务。

```sh
go run ./cmd/gdhouse serve
```

访问 [本地地图](http://127.0.0.1:8791/)。端口已占用时，可运行 `GD_PORT=8792 go run ./cmd/gdhouse serve`。也可以使用 `npm start`，服务端只依赖 Go 标准库。

| 搜索词 | 在哪里看 | 能回答什么 |
|---|---|---|
| 九兜巷 | 主搜索框输入「广州 九兜巷」，选择巷道 | 橙色线标出广州越秀的巷道，侧栏列出附近小区参考单价。45,104 元/㎡属于同名小区 |
| 北街九巷 | 巷名挂牌 | 佛山黎涌上村一条 90 ㎡整租挂牌报价 1,250 元/月，可打开原链接核对 |
| 永一村 | 村界 → 查看地图 | 中山坦洲镇的样本无法定位到村内，村卡片保留空值 |
| 石楼二村 | 村界 → 查看地图 | 查看广州番禺村界内可匹配的小区与参考价中位数 |

选中街道后，再点一次该街道、顶部街道名或详情卡按钮，即可进入社区和村界。没有社区边界时优先进入街道内小区，其次进入商圈。点击顶部街道名可返回街道图。

巷名、村名经常重复。先按城市筛选，再核对区镇、路段和数据类型。点击复位可离开地名定位。地图主搜索支持上下键与回车。

| 街镇下钻 | 社区边界 |
|---|---|
| ![广州天河](assets/screenshot-street.png) | ![深圳福田](assets/screenshot-subcommunities.png) |

## 价格从哪里来

**2026 年 12 月快照**包含广东 21 市、853 个街镇边界、539 个非官方社区或村边界、873 个商圈、17,035 个小区点位、5,137 条有效整租挂牌。中国房价行情榜单月份为 2026 年 11 月。挂牌可能重复或已经撤下，页面不提供成交价格。

| 数据层 | 计算与限制 |
|---|---|
| 城市、区县与片区 | 房天下区县参考价优先，缺失时补充中国房价行情榜单。城市参考价按收录区县简单平均。东莞和中山使用镇街片区 |
| 街镇、商圈 | 街镇售价与租金分别按同区、边界内至少 5 个小区取中位数，租金先按小区汇总。样本不足时使用商圈点位参考，排除零报价。商圈专属租金优先使用至少两条整租的中位数，再参考走势和其他样本。上级参考会标明来源 |
| 社区、村 | 按同区且点位落入边界的小区匹配。售价取有效小区参考价中位数，租金取各小区挂牌单价中位数的中位数。两项各自至少需 5 个小区，缺样本不回填区县价格。商圈中心点无法证明其所有挂牌位于村内 |
| 核验行情 | 只使用自行导入的已核验地址。每套按村汇总，有巷名的也计入该巷。自建房、公寓、商品房须填写不同类型。整租、合租、出售分别统计 |
| 巷名挂牌与村名线索 | 从挂牌标题、小区名、页面地点关键词提取 139 条线索，其中 6 条含巷名。17 条未通过主整租筛选，标为待核验。文字匹配不进入核验行情 |
| 巷道、村落点 | 40,943 个 OSM village 或 hamlet 节点、3,098 个命名巷道路段，另从未成面的关系中恢复 139 个中心或标注点，按同城同名同坐标去重后补入 32 个。路段数不等于独立巷子数 |

项目按原链接去重。主整租筛选范围为每月 500–150,000 元、面积 10–600 ㎡、单价 4–600 元/月/㎡。低价单间和合租可能被排除。小区关联键由城市、商圈键和去空白小区名组成。112 个标为村的多边形中，目前 4 个满足小区售价展示门槛，暂无村满足小区租金门槛。商品房样本无法代表村内自建房。

道路背景按需加载，详细路网仅覆盖广州越秀、棠下、岑村和佛山魁奇附近的四个试点窗口。其他区域仍可定位已收录的巷道。OSM 坐标从 WGS84、房天下点位从 BD-09 转到 GCJ-02。村落点按区域多边形归属，巷道按中间点归属。地名点和巷道路段优先显示 500 米内最多 4 个小区，缺少时扩大到 2 公里，标明距离。附近小区距离以定位点估算，非步行距离。边界简化、邻区重叠、坐标误差和数据缺漏会影响结果。

## 导入有明确地址的租售记录

复制 [表头模板](data/verified.example.csv) 为 `data/verified.csv`，使用 UTF-8 并保留列顺序。当前快照没有内置人工核验数据。

| 列 | 填写方式 |
|---|---|
| city, district, town, village, lane | 城市简称如广州、区县、街镇、村和巷。只允许 lane 为空 |
| kind, market | 统一房屋类型名称，交易类型限整租、合租、出售 |
| unit | 同城同交易类型唯一的匿名房源编号。重复将中断构建 |
| date, area, price | 日期用 YYYY-MM-DD，面积单位为㎡，租金用元/月，出售填写总价元 |

```sh
go run ./cmd/gdhouse places
```

刷新页面查看「村巷查价 → 核验行情」。不足 5 套仅展示明细，5–19 套显示中位数与样本较少提示，20 套以上增加最小值到最大值区间。租赁按月租统计，出售按每套总价除以面积后取中位数。这些是展示阈值，无法保证样本具有代表性。导入前应自行核实地址、来源、重复发布和时间窗口，程序会合并文件内的所有日期。

**发布前检查**　原始 CSV 已加入忽略列表，Go 服务不会直接提供该文件。构建后的 `data/places.js` 会包含地点、日期、面积与报价明细，匿名编号不会写入。仅导入可公开的数据，不填写姓名、电话或精确门牌。需要恢复纯公开快照时，将 CSV 移出项目后重新构建。

## 开发与复现

```sh
go run ./cmd/gdhouse build
go run ./cmd/gdhouse accuracy 广州 深圳
go test -race -cover ./...
go vet ./...
```

全量构建从 `data/raw/` 重建所有浏览器数据文件，先写临时目录，输入校验失败时保留原有成品。发布阶段逐文件重命名。面积检查输出 OSM 街镇面积之和与 DataV 区面积的近似比值，重叠会使比例超过 100%。

- [cmd/gdhouse](cmd/gdhouse) 提供命令入口、本地静态文件服务与退出处理。
- [internal/housing](internal/housing) 实现各来源解析、坐标转换、多边形拼接、去重及统计。
- [assets/app.js](assets/app.js) 控制地图和层级筛选，[assets/places.js](assets/places.js) 控制村巷搜索与定位。
- [scripts](scripts) 提供浏览器回归测试和可选的 Playwright 网页缓存工具。

浏览器测试需要 Node.js、Chrome 和正在运行的本地服务。可用环境变量 `BASE_URL` 和 `CHROME_BIN` 指定地址及浏览器路径。桌面与手机测试会更新截图。

```sh
npm ci
npm run test:cities
npm run test:districts
npm run test:layers
npm run test:street
npm run test:places
npm run test:mobile
npm run test:ui
```

[持续集成](.github/workflows/check.yml) 检查格式、静态分析、竞态、离线构建和浏览器回归。基准数量绑定当前快照，更新数据时应核对变化原因并同步测试。

## 单独更新价格

第一次运行或修改边界、道路、村巷、地名、区划归属后执行 `./gdhouse build`。只变动房源和价格时，更新相应的本地原始缓存后执行 `./gdhouse update-prices` 或 `npm run update:prices`，刷新页面即可。此操作离线重算房价、租金、挂牌和村巷价格线索，不下载新房源，也不重新绘制边界。需要最新核对表时再执行 `node scripts/street_report.js`，本机补充层加 `--local`。

街镇、社区和本地补充层用固定六位小数的 TopoJSON 差分坐标，浏览器以 [topojson-client 3.1.0](https://github.com/topojson/topojson-client) 按需还原几何（[ISC 许可](vendor/topojson-client.LICENSE)）。构建器保留原始精度，不进行额外简化。各层的 JSON 保存静态 GeoJSON，价格移到同名 `_prices.json`，按 `osmId` 或 `localId` 关联。静态点位和路段位于 `gazetteer.js`，动态挂牌线索与核验组位于 `places.js`。静态部署第一次升级需要完整替换 index.html、assets、vendor 和构建产物，之后仅更新价格时可保留所有静态图层。使用本机研究数据时遵循下文的分发限制。

## 可选的来源更新

只有 `fetch` 和可选的浏览器采集工具需要联网。更新操作会写入原始缓存。使用前备份需要保留的版本，并确认来源允许相关使用。以下命令按需单独执行，更新完成后再运行 `build`。

```sh
go build -o gdhouse ./cmd/gdhouse
./gdhouse fetch -source places
./gdhouse fetch -source roads
./gdhouse fetch -source parse -city 广州 -pages 8
./gdhouse build
```

| -source | 内容和参数 |
|---|---|
| geo, towns | DataV 省市区边界、OSM 镇街点 |
| streets, communities | OSM 行政等级 8 或 10 的索引和分块几何 |
| places, roads | OSM 村落点及巷道、四个背景路网窗口 |
| prices, rent | 中国房价行情售价榜单或租金排行，附加 `-city 广州 -month 2026-11` |
| map, projects, trends, mobile | 房天下片区及商圈、小区、租金走势、移动端样本，附加 `-city 广州`。更新小区前先检查商圈索引 |
| listings, parse | 联网获取整租搜索页或合并本地 HTML，附加 `-city 广州 -pages 8`。本地解析保留没有对应网页的既有记录 |

刷新依赖随附的城市代码与各源缓存结构。部分平台可能限流、要求验证或更改格式，空页和解析错误应先检查来源。可选的 `node scripts/fetch_fang_rent_playwright.js data/raw/fang_rent_pw_jobs.json` 只缓存任务清单中的网页，随后按城市运行 parse。遇到访问限制请停止并使用授权数据。

## 贡献与许可

提交前参阅 [贡献指南](CONTRIBUTING.md)。源代码使用 [MIT](LICENSE)。第三方数据、衍生成果及打包的 ECharts 受各自条款约束。请在分发数据前单独核对许可和署名要求。

地理数据来自 [DataV.GeoAtlas](https://datav.aliyun.com/portal/school/atlas/area_selector) 与 [© OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)（ODbL 1.0）。价格和租金来自 [房天下查房价](https://fangjia.fang.com/)、[房天下租房](https://zu.fang.com/) 与 [中国房价行情](https://www.creprice.cn/)。可视化使用 [Apache ECharts](https://echarts.apache.org/)。

### 街镇核对与缺口

[AreaCity 四级名录](https://github.com/xiangyuecn/AreaCity-JsSpider-StatsGov/releases/tag/2025.251231.260403) 取 ok_data_level4.csv 中广东记录，保留在本机 data/raw/areacity/，许可见 licenses/AreaCity.LICENSE。边界沿用 [OpenStreetMap](https://www.openstreetmap.org/copyright) 贡献者数据（ODbL）。名录只用于核对名称和上级，不提供街镇边界。若同市唯一同名街镇与原归属冲突，仅在外环抽样点过半落入候选区县时改归属。没有原区县时才尝试跨市唯一匹配。东莞、中山按市直辖处理。

运行 `./gdhouse build` 后执行 `node scripts/street_report.js` 更新 [街镇价格和缺口表](data/street-report.csv)。未匹配可能来自别名、区划调整或边界缺失。表中空值不代表零元，不含上级回退价。商圈参考按中心点归属，不能证明每套挂牌均在该街镇。

### 地图范围与缺口

区县层以 DataV 区县轮廓为底图，街镇与社区使用本地 [polygon-clipping 0.15.7](https://github.com/mfogel/polygon-clipping)（[MIT](vendor/polygon-clipping.LICENSE.md)）裁剪到上级显示范围。浅蓝色表示缺少下级边界，灰色表示已有边界但缺少对应价格。裁剪只影响显示及地图点击，不重写源数据，简化边界和实际行政界线可能存在差异。东莞、中山在城市轮廓内展示已收录镇街，不按最近的点推断整片区域归属。

### 可选的本机街镇补充层

打开 `/?district=441702` 可直接检查阳江市江城区。构建程序默认仅使用基础边界。若存在 `data/private/street-gaps.json`，会将它作为独立图层处理。输入是 GeoJSON Feature 数组，使用 GCJ-02 Polygon 或 MultiPolygon，属性包含 city（城市简称）、districtGeoName、name、directoryCode（九位字符串）、cp（标注点）和 villageParts（村级图形数）。输入须先裁剪到区县，扣除已有边界及重复部分。构建时按 AreaCity 名录复核市、区县、街镇和代码，跳过已有代码，独立重算参考价。执行 `node scripts/street_report.js --local` 生成含补充层的本机核对表。

本地研究采用 [China Village Boundaries v2026.06](https://github.com/thedavidweng/china-village-boundaries/releases/tag/v2026.06) 的广东省 GeoParquet。按同市同县同街镇合并，部分别名另核对编码。年代混合，无法反映所有区划调整。[上游说明](https://github.com/thedavidweng/china-village-boundaries#readme) 声明原始权利状态不明，整理者的 CC0 声明仅及其整理工作。保留来源标识，勿将本地研究层随公开仓库或静态部署分发。公开部署从不带 data/private 的干净检出重新构建，避免直接复制本机 data 目录。

### 缺口与查价

主搜索支持未定位小区的整租挂牌，按城市、商圈及小区键分组，只展示原房源。单条整租不按面积外推。村巷卡片分别查找同市 2 公里内的售价和整租参考，附近样本不代表村巷自身行情。使用街镇地图时，同名村优先匹配当前边界内的地名点。

基础版缺少边界时，区县列表保留街镇名录入口，点击可看区县参考。更换 AreaCity 名录后运行 `node scripts/directory.js`。房天下原始网页、本机研究层和抓取日志不纳入发布。ECharts 5.5.1 的许可及声明见 vendor/echarts.LICENSE 和 vendor/echarts.NOTICE。公开分发前另行核查各数据源的使用范围。

### 按月更新（Linux 用户服务）

编译 `go build -o gdhouse ./cmd/gdhouse` 后执行 `scripts/install-refresh.sh`。每月 12 日北京时间 09:15 尝试逐市更新整租挂牌及上月的售价、租金榜单。依赖用户 systemd、flock 和 Node，错过任务将在用户服务恢复后补跑。停止可执行 `systemctl --user disable --now gd-house-refresh.timer`。移动项目或更换 Node 路径后重新安装。

手动试跑单市用 `flock -n .refresh.lock node scripts/refresh.js 清远`。更新时先复制数据，按城市和来源隔离异常，保留失败项旧值。重新计算后逐文件替换，地图几何不变。退出码 0 表示全部成功，2 表示部分成功，1 表示失败。查看 refresh-report.json 和 `journalctl --user -u gd-house-refresh.service` 核对实际结果。未更新的来源仍可能属于此前月份。运行期间不要同时手工修改数据。小区坐标及房天下楼盘售价仍需单独更新 map 和 projects。

### 街镇别名与挂牌地点

街镇匹配保留 OSM 原名，同时支持名录写法。别名逐条限定 relation ID、原名、城市、区县和名录代码，见 internal/housing/directory.go。名录匹配不改变边界形状。核对表的街镇列沿用地图原名，可按名录代码关联。

无小区名称的房源只有在同城手机版链接编号、区县、出租方式、租金和面积均匹配时才补充标题中的地点线索。placeHint 仅供搜索，不参与价格关联和坐标推断。运行 node scripts/test_names.js 检查别名和地点搜索。
