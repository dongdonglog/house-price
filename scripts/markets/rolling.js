// The public mobile summary offers rolling intervals for thin markets. Match
// the full place name, city, unit and effective period before accepting a row.
const {codes}=require('./creprice');
const {getGaps}=require('./history');
const {acquire,work}=require('./cache');
const month=process.env.MONTH||'2026-11';
const links=Object.fromEntries((
  '房山:FS 灌云:GY 响水:XS 宝应:BY 高邮:GY 淳安:CA 建德:JD 平阳:PY 泰顺:TS 武义:WY 浦江:PJ 常山:CS 嵊泗:SS 三门:SM 天台:TT 缙云:JY 松阳:SY 庆元:QY '+
  '罗源:LY 平潭:PT 宁化:NH 大田:DT 永春:YC 诏安:ZA 平和:PH 华安:HA 顺昌:SC 浦城:PC 上杭:SH 连城:LC 漳平:ZP 福安:FA '+
  '邛崃:QL 贡井:GJ 大安:DA 沿滩:YT 纳溪:NX 泸县:LX 合江:HJ 叙永:XY 什邡:SF 绵竹:MZ 盐亭:YT 北川:BC 沙湾:SW 五通桥:WTQ 井研:JY 南部:NB 营山:YS 蓬安:PA 西充:XC 阆中:LZ 洪雅:HY 青神:QS 珙县:GX 屏山:PS 前锋:QF 华蓥:HY 宣汉:XH 万源:WY 通江:TJ 平昌:PC 乐至:LZ 马尔康:MEK '+
  '金湖:JH 文成:WC 磐安:PA 开化:KH 仙居:XJ 玉环:YH 青田:QT 遂昌:SC 云和:YH 景宁:JN 龙泉:LQ 闽清:MQ 永泰:YT '+
  '明溪:MX 清流:QL 尤溪:YX 将乐:JL 泰宁:TN 建宁:JN 永安:YA 云霄:YX 南靖:NJ 光泽:GZ 松溪:SX 政和:ZH 永定:YD 武平:WP 古田:GT 屏南:PN 寿宁:SN 周宁:ZN 柘荣:ZR '+
  '蒲江:PJ 荣县:RX 盐边:YB 古蔺:GL 罗江:LJ 梓潼:ZT 平武:PW 昭化:ZH 朝天:CT 旺苍:WC 青川:QC 剑阁:JG 苍溪:CX 蓬溪:PX 金口河:JKH 夹江:JJ 沐川:MC 峨边:EB 马边:MB 仪陇:YL 丹棱:DL 南溪:NX 长宁:CN 筠连:JL 武胜:WS 开江:KJ 荥经:YJ 汉源:HY 石棉:SM 天全:TQ 宝兴:BX 芦山:LS 恩阳:EY 南江:NJ '+
  '汶川:WC 理县:LX 茂县:MX 松潘:SP 九寨沟:JZG 金川:JC 小金:XJ 黑水:HS 壤塘:RT 阿坝:AB 若尔盖:REG 红原:HY 康定:KD 泸定:LD 丹巴:DB 九龙:JL 雅江:YJ 道孚:DF 炉霍:LH 甘孜:GZ 新龙:XL 德格:DG 白玉:BY 石渠:SQ 色达:SD 理塘:LT 巴塘:BT 乡城:XC 稻城:DC 得荣:DR 木里:ML 盐源:YY 德昌:DC 会理:HL 会东:HD 宁南:NN 普格:PG 布拖:BT 金阳:JY 昭觉:ZJ 喜德:XD 冕宁:MN 越西:YX 甘洛:GL 美姑:MG 雷波:LB'
).split(' ').map(row=>row.split(':')));
function parse(s,{name,city,type,url,id}){
  const rent=type==='rent';
  const variable=rent?'房租':'房价';
  const title=id?name+'最新'+variable+'_'+city:city+variable;
  if(!s.includes('<title>'+title) || !s.includes(name+variable+'<span>（住宅）'))return [];
  const item=s.match(/<p>平均房[租价]<span class="cont_tim"[^>]*>（近(\d+)个月）<span title="(\d{4})年(\d+)月~(\d{4})年(\d+)月（挂牌）"[^>]*><\/span><\/span><\/p>\s*<div class="fl">\s*<span[^>]+>([\d,.]+)<\/span>(元(?:\/月)?\/㎡)/);
  if(!item)return [];
  const [,range,y1,m1,y2,m2,raw,unit]=item;
  if(unit!==(rent?'元/月/㎡':'元/㎡')||y2+'-'+m2.padStart(2,'0')!==month)return [];
  if((Number(y2)-Number(y1))*12+Number(m2)-Number(m1)+1!==Number(range))return [];
  const unitPrice=Number(raw.replaceAll(',',''));
  if(!(unitPrice>0))return [];
  const common={month,dateRange:Number(range),fromMonth:y1+'-'+m1.padStart(2,'0'),sourceUrl:url,rolling:true};
  return [rent?{cityName:city,distName:id?name:undefined,unitPrice,...common}:{name,price:unitPrice,...common}];
}
async function main(){
  const jobs=[...['甘孜','阿坝'].map(city=>({name:city,city,type:'rent'}))];
  const gaps=process.argv.includes('--cities-only')?[]:getGaps(5);
  for(const j of gaps.filter(row=>!row.city))for(const name of j.names){
    const short=name.length===2?name:name.replace(/(畲族自治县|羌族自治县|彝族自治县|藏族自治县|县|市|区)$/,'');
    if(links[short])jobs.push({id:links[short],city:j.c.city,name,type:j.type});
  }
  await work(jobs,async j=>{
    const {city,name,type,id}=j;
    const ci=codes[city];
    const slug=id?'district/'+id+'.html?city='+ci:'city/'+ci+'.html';
    const url='https://m.creprice.cn/'+slug+(type==='rent'?(id?'&':'?')+'type=lease':'');
    const data=await acquire(['rolling',month,city,type,name].join('/'),url,s=>parse(s,{...j,url}),950);
    console.log(city,name,type,data[0]?.unitPrice||data[0]?.price||'--');
  },2);
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});
