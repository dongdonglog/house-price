'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {previousMonth,compare,summarize}=require('./refresh-report');
const {directory,monthlyQuotes}=require('./markets/directory');
const {parse}=require('./markets/alternate');

test('Shanghai month ends at local midnight, including New Year',()=>{
  assert.equal(previousMonth(new Date('2026-12-31T15:59:59Z')),'2026-11');
  assert.equal(previousMonth(new Date('2026-12-31T16:00:00Z')),'2026-12');
  assert.equal(previousMonth(new Date('2027-02-01T08:30:00+08:00')),'2027-01');
});

test('directory identifies candidates only in the named city',()=>{
  const html='<title>丽水房价数据_鸥维数据</title><td class="nm"><a href="/house/3351">遂昌县</a></td>';
  assert.deepEqual(directory(html,'丽水'),[{id:'3351',name:'遂昌县'}]);
  assert.throws(()=>directory(html,'杭州'));
});

test('verify district name, parent, unit, series and period independently',()=>{
  const data=['新房均价','二手房均价'].map((name,i)=>({name,unit:'元/㎡',labels:['2026-06','2026-11','2026-12'],data:i?[8000,9200,9300]:[11000,12000,12500]}));
  const html='<title>峨边县房价查询_历年房价数据</title><a href="https://fangjia.gotohui.com/fjdata-309">乐山房价</a>var chartDatasets = '+JSON.stringify(data)+';';
  const d={name:'峨边彝族自治县',city:'乐山',parent:'309'};
  const url='https://fangjia.gotohui.com/fjdata-2962';
  assert.deepEqual(monthlyQuotes(html,d,'2026-11',url),[{name:d.name,price:9200,source:'gotohui',month:'2026-11',sourceUrl:url}]);
  const [old]=monthlyQuotes(html,d,['2026-09','2026-06'],url);
  assert(old.historical&&old.month==='2026-06'&&old.price===8000);
  assert.deepEqual(monthlyQuotes(html,d,'2026-07',url),[]);
  assert.deepEqual(monthlyQuotes(html.replaceAll('元/㎡','元/月'),d,'2026-11',url),[]);
  assert.throws(()=>monthlyQuotes(html,{...d,parent:'310'},'2026-11',url));
  assert.throws(()=>monthlyQuotes(html,{...d,name:'荣县'},'2026-11',url));
});

test('source and whole-unit filters reject cross-city, shared and unpriced listings',()=>{
  function product(host,mode='整租',price=1200){
    return {url:'https://'+host+'.zu.anjuke.com/fangyuan/123',offers:{priceCurrency:'CNY',price,description:'元/月'},
      additionalProperty:[{name:'房屋亮点',value:mode},{name:'所属区域',value:'云和 云和城区'},{name:'面积',value:'65平米'}]};
  }
  const page='<script type="application/ld+json">'+JSON.stringify({name:'丽水租房',itemListElement:[
    product('li'),product('ab'),product('li','合租'),product('li','整租',0)]})+'</script>';
  const rows=parse(page,'丽水');
  assert.equal(rows.length,1);
  assert.equal(rows[0].district,'云和');
  assert.equal(rows[0].sqm,18.5);
  assert.throws(()=>parse(page,'阿坝'));
});

test('flag lost districts, missing cities, wrong month and per-city volume drops',()=>{
  const row={saleMonth:'2026-11',rentMonth:'2026-11',listings:10,projects:20,gaps:['云和县/租金']};
  const changed={...row,projects:16,listings:8,gaps:[]};
  const before={'330000/丽水':row};
  const report=compare(before,{'330000/丽水':changed},'2026-11');
  assert.deepEqual(report,{problems:[],filled:['330000/丽水/云和县/租金']});
  assert.equal(compare(before,{},'2026-11').problems.length,1);
  const bad={...changed,listings:7,projects:15,gaps:['遂昌县/售价'],rentMonth:'2026-10'};
  assert.equal(compare(before,{'330000/丽水':bad},'2026-11').problems.length,4);
  const gd={'440000/广州':row};
  assert.equal(compare(gd,gd,'2026-12',false).problems.length,0);
  assert.equal(compare(gd,gd,'2026-12').problems.length,2);
});

test('read all eight regions offline, without evaluating market scripts',()=>{
  const cities=summarize(require('node:path').join(__dirname,'../data'));
  assert.equal(Object.keys(cities).length,78);
  assert(cities['330000/丽水'].sale>0&&cities['510000/广元'].rent>0);
});

const {applyReviewed,batch,kinmen,rentalRecord,saleRecord}=require('./markets/reviewed');
const {stats}=require('./markets/build');

test('reviewed quotes preserve units, median, provenance and the observation period',()=>{
  const quote=batch.sale.find(r=>r.name==='理县');
  const sale=saleRecord(quote);
  assert.equal(sale.price,4075);
  assert.equal(sale.samples.length,2);
  assert.match(sale.sourceLabel,/小区报价中位数/);
  assert.throws(()=>saleRecord({...quote,month:'2026-05'}));
  assert.throws(()=>saleRecord({...quote,samples:[quote.samples[0],quote.samples[0]]}));
  assert.throws(()=>saleRecord({...quote,url:'https://anjuke.com.example.org/'}));
  const pair=kinmen();
  assert.equal(pair.sale.price,13683);
  assert.equal(pair.rent.unitPrice,23.5);
  assert(pair.sale.historical&&pair.rent.historical);
  assert.equal(pair.rent.month,'2026-10');
});

test('two listings on one page remain separate and the low rent exception is local',()=>{
  const records=batch.rent.filter(x=>x.name==='宝兴县');
  const [a,b]=records.map(rentalRecord);
  assert.equal(a.url,b.url);
  assert.notEqual(a.id,b.id);
  assert.equal(stats([a,b]).sqm,6.9);
  assert.throws(()=>rentalRecord({...records[0],city:'凉山'}));
  assert.throws(()=>rentalRecord({...records[0],name:'汉源县'}));
  assert.throws(()=>rentalRecord({...records[0],area:0}));
  assert.throws(()=>rentalRecord({...records[0],updated:'2026-12-31'}));
});

test('reviewed samples fill only local gaps, once, without affecting citywide statistics',()=>{
  const prices={districts:[]},cp={districtsByName:{}},rows=[];
  const fang={districts:[],rent:{districtByName:{},districtByCode:{},rawListings:0,city:{sqm:22}}};
  const apply=(city,names,month=batch.target)=>applyReviewed({city},names.map(name=>({properties:{name}})),prices,cp,fang,rows,stats,month);
  apply('雅安',['宝兴县'],'2026-12');
  apply('成都',['宝兴县']);
  apply('甘孜',['新龙县','得荣县']);
  assert.equal(fang.references.length,2);
  assert.equal(prices.districts.length,0);
  assert.equal(rows.length,0);
  apply('雅安',['宝兴县']);
  apply('雅安',['宝兴县']);
  assert.equal(prices.districts.length,1);
  assert.equal(rows.length,2);
  assert.equal(fang.rent.city.sqm,22);
  assert.equal(fang.rent.districtByName.宝兴县.samples,2);
  fang.districts.push({geoName:'理县',code:'d',price:8000});
  fang.rent.districtByCode.d={samples:2,sqm:25};
  apply('阿坝',['理县']);
  assert.equal(prices.districts.length,1);
  assert.equal(rows.length,2);
  assert.equal(fang.rent.districtByCode.d.sqm,25);
});
