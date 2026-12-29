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
