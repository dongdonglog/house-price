// Region and city codes. Fang city slugs were checked against
// https://www.fang.com/SoufunFamily.htm. A blank response does not imply a zero price.
const rows = [
  [110000,'beijing','北京:bj'],
  [310000,'shanghai','上海:sh'],
  [430100,'hunan','长沙:cs'],
  [320000,'jiangsu','南京:nanjing 无锡:wuxi 徐州:xz 常州:cz 苏州:suzhou 南通:nt 连云港:lyg 淮安:huaian 盐城:yancheng 扬州:yz 镇江:zhenjiang 泰州:taizhou 宿迁:sq'],
  [330000,'zhejiang','杭州:hz 宁波:nb 温州:wz 嘉兴:jx 湖州:huzhou 绍兴:sx 金华:jh 衢州:quzhou 舟山:zhoushan 台州:tz 丽水:ls'],
  [350000,'fujian','福州:fz 厦门:xm 莆田:putian 三明:sanming 泉州:qz 漳州:zhangzhou 南平:nanping 龙岩:longyan 宁德:ningde'],
  [510000,'sichuan','成都:cd 自贡:zigong 攀枝花:panzhihua 泸州:luzhou 德阳:deyang 绵阳:mianyang 广元:guangyuan 遂宁:suining 内江:neijiang 乐山:leshan 南充:nanchong 眉山:meishan 宜宾:yibin 广安:guangan 达州:dazhou 雅安:yaan 巴中:bazhong 资阳:ziyang 阿坝:abazhou 甘孜:ganzi 凉山:liangshan']
];
const sichuan = [1,3,4,5,6,7,8,9,10,11,13,14,15,16,17,18,19,20,32,33,34];
const names = {阿坝:'阿坝藏族羌族自治州',甘孜:'甘孜藏族自治州',凉山:'凉山彝族自治州'};
module.exports = rows.flatMap(([region,pi,list])=>list.split(' ').map((item,i)=>{
  const [city,code] = item.split(':');
  const adcode = region + (!list.includes(' ') ? 0 : (region===510000 ? sichuan[i] : i+1)*100);
  return {region,city,full:names[city]||city+'市',adcode,code,pi};
}));
