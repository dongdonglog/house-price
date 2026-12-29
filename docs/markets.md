# 七地区房价和租金快照

北京、上海、浙江、福建、长沙、江苏、四川共 57 个市州、493 个区县。长沙仅含长沙市。浏览地图和运行检查都使用仓库中的静态文件，无需联网采集。

## 本批覆盖

| 地区 | 区县 | 有本地售价 | 有本地租金或整租挂牌 | 可定位的有价小区 | 整租样本 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 北京 | 16 | 16 | 16 | 6,680 | 553 |
| 上海 | 16 | 16 | 16 | 5,921 | 774 |
| 长沙 | 9 | 9 | 9 | 2,572 | 253 |
| 江苏 | 95 | 95 | 95 | 15,076 | 3,130 |
| 浙江 | 90 | 90 | 90 | 10,290 | 2,163 |
| 福建 | 84 | 84 | 83 | 5,412 | 1,332 |
| 四川 | 183 | 176 | 154 | 7,514 | 2,891 |
| 合计 | 493 | 486 | 463 | 53,465 | 11,096 |

462 个区县同时有本地售价参考和租金。售价中有 26 个区县使用历史数据。租金中有 321 个区县采用行情或登记统计，142 个采用整租挂牌，其中 59 个区县仅有一套样本。部分售价只覆盖单个小区、商圈或一套房源。详情页可以核对样本、月份与来源。见[仍缺数据的 31 个区县和补充口径](market-gaps.md)。

本批有 47 个市州收录了可定位的有价小区。莆田、南平、龙岩、自贡、攀枝花、广安、雅安、阿坝、甘孜、凉山缺少可验证的有价小区点位，仍可查看当地已有的行情和整租样本。

## 口径与来源

| 数据 | 取值 | 来源 |
| --- | --- | --- |
| 市州住宅售价、租金 | 元/㎡、元/月/㎡ | [中国房价行情](https://www.creprice.cn/rank/index.html)住宅公开榜单。阿坝、甘孜的二手房均价来自[聚汇阿坝](https://fangjia.gotohui.com/fjdata-318)、[聚汇甘孜](https://fangjia.gotohui.com/fjdata-319)，租金来自中国房价行情[阿坝](https://m.creprice.cn/city/ab.html?type=lease)、[甘孜](https://m.creprice.cn/city/ganzi.html?type=lease)近三个月的挂牌统计 |
| 区县售价 | 元/㎡ | [房天下查房价](https://fangjia.fang.com/)、中国房价行情、[聚汇二手房均价](https://fangjia.gotohui.com/) |
| 区县租金 | 元/月/㎡ | 中国房价行情和整租挂牌样本。少于五条样本时尝试补充[移动版行情](https://m.creprice.cn/)的多月统计 |
| 商圈、小区 | 元/㎡ | 房天下公开房价地图中的参考价。只发布有价格、可定位的小区，每个城市按楼盘 ID 去重 |
| 整租挂牌 | 元/月、元/月/㎡ | [房天下租房](https://zu.fang.com/)，另用安居客[阿坝](https://ab.zu.anjuke.com/)与[丽水](https://li.zu.anjuke.com/)公开整租列表 |

本批主行情统计期为 **2026-11**，房天下地图和整租列表于 **2026-12-28** 采集。12 月 29 日补查了安居客、58 同城、鸥维数据等来源，部分挂牌和报价来自 12 月，历史数据另标实际月份。价格仅供了解大致行情。挂牌可能撤销、重复发布或包含特殊户型，不能当作实际成交记录。榜单、区域均价与楼盘挂牌的样本范围不同。

- `month` 为行情统计期。`rolling: true` 表示从 `fromMonth` 至 `month` 的多月统计，`dateRange` 记录月数。历史补缺保留 `historical: true` 和实际月份或季度。仅查前五个月及最近一个完整季度。聚汇只读取二手房均价序列中的已结束月份。城市榜单漏列的区县会通过[鸥维区县目录](https://www.oweidata.com/house/47)寻找候选编号，再回到聚汇核对所属城市、区县名称、统计期和单位。
- `asOf` 是北京时间采集日，不能用来推断首次挂牌日期或成交日期。`listingFetchedAt` 和 `fetchedAt` 使用 UTC 时间戳。月报、挂牌、行政区划可独立更新。
- 城市挂牌最多取前三页。区县首轮不足五条时另取该区县列表，核对区县代码并去重。补充样本进入区县、商圈和小区统计，不改变全市首轮样本的中位数。自动采集只保留 10–600 ㎡、500–150000 元/月、4–600 元/月/㎡的整租样本。人工补入的宝兴县两套 400 元/月房源单独核验，仅进入该县统计。对月租和逐条单位面积租金分别取中位数。样本只有一条时仅能参考该套房源。
- 房天下地图点从 BD-09 转换为 GCJ-02，再与本项目的区县边界做空间匹配。落在所属城市外的小区予以排除。开发区或旧地名与当前区县冲突时保留 `sourceDistrictName`，并把空间匹配结果写入 `districtGeoName`。商圈坐标越界时清空坐标。行政边界简化、定位误差以及重名小区仍可能影响结果。
- 区县缺价保持空缺。街镇和村级聚合另由 `scripts/regions_prices.js` 生成。上级区域行情、附近楼盘不计入本区县或村巷的直接覆盖数。

## 离线检查

需要 Node.js 22 或更高版本。以下命令在仓库根目录运行。

```sh
node scripts/markets/verify.js
node scripts/markets/verify.js --gaps
```

检查按区域列出售价、租金、两者兼有、历史补缺、小区和整租样本数量。区县租金覆盖数包含只有一条整租挂牌的区县。`--gaps` 另列出缺失的区县。检查还会核对城市代码、价格单位对应的字段、日期、房源链接、重复 ID、小区坐标与区县归属。

## 更新快照

推荐使用[隔离预览和定时采集](refresh.md)。以下为手动分步构建方式。

第三方站点的数据、商标和使用条款独立于仓库的代码许可。更新前确认访问与再发布权限。仅使用允许公开访问的页面和已获授权的本地资料。遇到权限、限流或验证提示请停止并检查来源。原始页面、个人联系方式、密钥和缓存不得提交。仓库内只保留统计字段、规范化地名、定位信息、房源链接和从字段拼出的简短标题。

```sh
set -eu
export MONTH=2026-11
export MARKET_CACHE="$(mktemp -d)"
export MARKET_STAGE="$MARKET_CACHE/output"

node scripts/markets/creprice.js
node scripts/markets/rentals.js
node scripts/markets/fang.js
node scripts/markets/districts.js
node scripts/markets/west.js
node scripts/markets/rolling.js --cities-only
node scripts/markets/build.js
node scripts/markets/supplement.js
node scripts/markets/build.js
node scripts/markets/history.js
node scripts/markets/rolling.js
node scripts/markets/build.js
node scripts/markets/verify.js --gaps
```

`MONTH` 选择已结束的月份。每次刷新请使用新的缓存目录。同一批次中可以复用 `MARKET_CACHE`，中断后重新执行对应命令会跳过已缓存的结果。可选环境变量 `ABA_HTML` 可指向已获授权的阿坝整租列表本地 HTML，采集时间取文件修改时间。丽水对应变量为 `LISHUI_HTML`，仅补没有本地租金的区县。未提供时跳过相应列表。网页内容会变化，重新采集可能得到不同样本。要复现同批输出，请保留原始规范化缓存并单独运行 `build.js`。

多次构建的目的是依次发现缺价区县、补充当期来源、最后选择可用的历史记录。在检查统计期、缺口清单及覆盖变化后，才把暂存文件复制进仓库并更新街镇、村级聚合。

```sh
cp "$MARKET_STAGE"/*.js data/markets/
unset MARKET_STAGE
node scripts/markets/verify.js
node scripts/regions_prices.js
node scripts/regions_test.js
```

每个 `data/markets/<区域代码>.js` 依次给 `window.GD_PRICES`、`window.GD_RENT`、`window.GD_FANG` 和 `window.GD_LISTINGS` 赋值，沿用广东版的浏览器数据结构。独立构建时若省略 `MARKET_STAGE`，输出位置默认为仓库的 `data/markets/`。
