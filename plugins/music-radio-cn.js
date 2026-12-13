// Bundled plugin from andyplayer (helper scripts merged in front; logic unchanged).
// Uses third-party public APIs that are unstable and may stop working at any time.
// Use at your own responsibility; see plugins/README.md.
// Domestic live FM. REST/signature protocols follow the explorer's live-verified public sources.
function nowMs(){return Date.now();} // Overridable by offline tests.
var RADIO_HEADERS={'User-Agent':'MmPlayer/1.0'};
var RADIO_PROVINCES=[
  ['110000','北京',3],['120000','天津',5],['130000','河北',7],['140000','山西',19],['150000','内蒙古',31],
  ['210000','辽宁',44],['220000','吉林',59],['230000','黑龙江',69],['310000','上海',83],['320000','江苏',85],
  ['330000','浙江',99],['340000','安徽',111],['350000','福建',129],['360000','江西',139],['370000','山东',151],
  ['410000','河南',169],['420000','湖北',187],['430000','湖南',202],['440000','广东',217],['450000','广西',239],
  ['460000','海南',254],['500000','重庆',257],['510000','四川',259],['520000','贵州',281],['530000','云南',291],
  ['540000','西藏',308],['610000','陕西',316],['620000','甘肃',327],['630000','青海',342],['640000','宁夏',351],['650000','新疆',357]
];
var QT_GENRES=[{id:433,title:'资讯台'},{id:442,title:'音乐台'},{id:429,title:'交通台'},{id:439,title:'经济台'},{id:432,title:'文艺台'}];
var RADIO_BROWSER_MIRRORS=['https://de1.api.radio-browser.info','https://fi1.api.radio-browser.info','https://nl1.api.radio-browser.info'];
function radioQuery(params){return Object.keys(params||{}).sort().map(function(key){return encodeURIComponent(key)+'='+encodeURIComponent(String(params[key]));}).join('&');}
function radioHttps(value){return String(value||'').replace(/^\/\//,'https://').replace(/^http:/,'https:');}
function radioUrl(value){var url=String(value||'');if(url.indexOf('//')===0)url='https:'+url;return /^https?:\/\/[^\s/]+(?:\/|$)/i.test(url)?url:null;}
function radioProvince(code){var p=RADIO_PROVINCES.filter(function(p){return p[0]===String(code);})[0];return p?p[1]:String(code||'');}
function radioGet(url,headers,timeout){
  var response=http.get(url,headers||RADIO_HEADERS,{timeoutMs:timeout||2500});
  if(response.status!==200)throw new Error('电台接口 HTTP '+response.status);
  return JSON.parse(response.body);
}
function radioCached(key,loader,ttl,force){
  var saved=storage.get('radio.cache.'+key);
  if(!force&&saved&&nowMs()-saved.time<ttl)return saved.value;
  try{var value=loader();storage.set('radio.cache.'+key,{time:nowMs(),value:value});return value;}
  catch(error){if(saved&&nowMs()-saved.time<ttl){console.warn('接口暂不可用，使用短期缓存',key);return saved.value;}throw error;}
}
function radioOptional(key,loader,fallback){try{return radioCached(key,loader,3600000,false);}catch(error){console.warn('电台目录降级',key,String(error));return fallback;}}
function radioRemember(items){
  var cached=storage.get('radio.local')||[],byId={};cached.concat(items).forEach(function(item){byId[item.id]=item;});
  var result=Object.keys(byId).map(function(id){return byId[id];}).slice(-500);
  while(result.length&&JSON.stringify(result).length>850000)result.shift();
  storage.set('radio.local',result);return items;
}
function radioSong(source,id,title,region,artwork,program,extra){
  var labels={qt:'蜻蜓',xm:'喜马拉雅',yt:'云听',rb:'Radio Browser',static:'央广',url:'网址'};
  return {id:source+':'+id,title:String(title||'').trim(),artist:(labels[source]||source)+' · '+(region||'国内电台'),artwork:radioHttps(artwork),album:program||'',duration:0,live:true,extra:extra};
}
function qtApi(path,params,catalog){var data=radioGet('https://rapi.qtfm.cn'+path+(params?'?'+radioQuery(params):''),RADIO_HEADERS,catalog?2000:2500);if(data.Success!=='ok')throw new Error('蜻蜓接口不可用');return data.Data;}
function qtMap(item,region){
  var id=item.content_id||item.id,area=(item.region&&item.region.title)||region||(item.categories&&item.categories[0]&&item.categories[0].title)||'电台';
  return radioSong('qt',id,item.title,area,item.cover||item.imgUrl,item.nowplaying&&(item.nowplaying.title||item.nowplaying.name),{source:'qt',stationId:String(id),description:String(item.description||item.desc||'').slice(0,300)});
}
function qtLiveSource(id){
  if(!/^\d+$/.test(String(id)))throw new Error('蜻蜓电台 ID 无效');
  var path='/live/'+id+'/64k.mp3',ts=(Math.floor(nowMs()/1000)+3600).toString(16);
  var message='app_id=web&path='+encodeURIComponent(path)+'&ts='+ts;
  var sign=crypto.hmacMd5('Lwrpu$K5oP',message),tail=path+'?app_id=web&ts='+ts+'&sign='+sign;
  return {url:'https://lhttp.qtfm.cn'+tail,headers:RADIO_HEADERS,backupUrls:['https://lhttp.qingting.fm'+tail],mime:'audio/mpeg'};
}
function qtSearch(keyword,page){
  var data=radioGet('https://search.qingting.fm/v3/search?'+radioQuery({k:keyword,page:page,pagesize:30,include:'channel_live',k_src:'direct'}));
  if(data.errcode!==0)throw new Error('蜻蜓搜索不可用');var body=data.data&&data.data.data||{},docs=(body.docs||[]).filter(function(item){return !!item.id&&(!item.type||item.type==='channel_live');});
  return {items:docs.map(function(item){return qtMap(item,'搜索');}),hasMore:page*30<Number(body.numFound||0)};
}
function xmApi(path,params,catalog){var result=radioGet('https://live.ximalaya.com/live-web'+path+(params?'?'+radioQuery(params):''),RADIO_HEADERS,catalog?2000:2500);if(result.ret!==0)throw new Error('喜马拉雅电台接口不可用');return result.data||{};}
function xmUrls(play){return [play&&play.aac64,play&&play.ts64,play&&play.aac24,play&&play.ts24].map(radioHttps).filter(function(url,index,all){return !!radioUrl(url)&&all.indexOf(url)===index;});}
function xmMap(item,region){return radioSong('xm',item.id,item.name,region||radioProvince(item.provinceCode)||'电台',item.coverLarge||item.coverSmall,item.programName,{source:'xm',stationId:String(item.id),playUrl:item.playUrl||{}});}
function ytSign(params,timestamp){
  var raw=Object.keys(params||{}).sort().map(function(key){return key+'='+String(params[key]);}).join('&');
  return crypto.md5((raw?raw+'&':'')+'timestamp='+timestamp+'&key=f0fc4c668392f9f9a447e48584c214ee').toUpperCase();
}
function ytApi(path,params,catalog){
  var timestamp=String(nowMs()),headers={'User-Agent':'MmPlayer/1.0','Content-Type':'application/json',equipmentId:'0000',platformCode:'WEB',timestamp:timestamp,sign:ytSign(params||{},timestamp)};
  var value=radioGet('https://ytmsout.radio.cn'+path+(params?'?'+radioQuery(params):''),headers,catalog?2000:2500);if(value.code!==0)throw new Error('云听电台接口不可用：'+value.code);return value.data||[];
}
function ytUrls(item){return [item.playUrlHigh,item.playUrlLow,item.playUrlMulti,item.mp3PlayUrlHigh,item.mp3PlayUrlLow].map(radioUrl).filter(function(url,index,all){return !!url&&all.indexOf(url)===index;});}
function ytMap(item,province,category){return radioSong('yt',item.contentId,item.title,String(province)==='0'?'国家台':radioProvince(province),item.image,item.subtitle,{source:'yt',stationId:String(item.contentId),provinceCode:String(province),categoryId:String(category||0),playUrls:ytUrls(item)});}
function ytList(province,category,force){return radioCached('yt.'+province+'.'+category,function(){return ytApi('/web/appBroadcast/list',{categoryId:category,provinceCode:province},false);},300000,force);}
function radioStatic(){return [
  radioSong('static','zgzs','中国之声','国家台','','',{source:'static',url:'https://ngcdn001.cnr.cn/live/zgzs/index.m3u8'}),
  radioSong('static','jjzs','经济之声','国家台','','',{source:'static',url:'https://ngcdn002.cnr.cn/live/jjzs/index.m3u8'})
];}
function ytStaticFallback(title){if(String(title).indexOf('中国之声')>=0)return radioStatic()[0].extra.url;if(String(title).indexOf('经济之声')>=0)return radioStatic()[1].extra.url;return null;}
function rbMap(item,server){return radioSong('rb',item.stationuuid,item.name,item.state||'中国',item.favicon,'',{source:'rb',stationId:item.stationuuid,url:item.url_resolved||item.url,server:server,hls:!!item.hls});}
function rbSearch(keyword,page){
  var last;
  for(var i=0;i<RADIO_BROWSER_MIRRORS.length;i++)try{
    var params={countrycode:'CN',hidebroken:true,order:'clickcount',reverse:true,limit:30,offset:(page-1)*30};if(keyword)params.name=keyword;
    var rows=radioGet(RADIO_BROWSER_MIRRORS[i]+'/json/stations/search?'+radioQuery(params),RADIO_HEADERS,2500);
    if(!Array.isArray(rows))throw new Error('Radio Browser 返回格式错误');
    var server=RADIO_BROWSER_MIRRORS[i],items=rows.filter(function(item){return String(item.name||'').trim()&&radioUrl(item.url_resolved||item.url)&&!/(?:h264|hevc|video|avc)/i.test(item.codec||'');}).map(function(item){return rbMap(item,server);});
    return {items:items,hasMore:rows.length===30};
  }catch(error){last=error;console.warn('Radio Browser 镜像失败',RADIO_BROWSER_MIRRORS[i]);}
  throw new Error('Radio Browser 目录不可用：'+String(last));
}
// 从直播流 URL 推断 mime。集中处理，供 radioSourceUrls 与 HLS 兜底复用。
function radioMime(url){
  var value=String(url||'');
  if(/\.m3u8(?:[?#]|$)/i.test(value))return 'application/x-mpegURL';
  if(/\.mp3(?:[?#]|$)/i.test(value))return 'audio/mpeg';
  if(/\.aac(?:[?#]|$)/i.test(value))return 'audio/aac';
  if(/\.m4a(?:[?#]|$)/i.test(value))return 'audio/mp4';
  if(/\.ogg(?:[?#]|$)/i.test(value))return 'audio/ogg';
  if(/\.ts(?:[?#]|$)/i.test(value))return 'video/mp2t';
  if(/\.flv(?:[?#]|$)/i.test(value))return 'video/x-flv';
  return null;
}
function radioSourceUrls(urls){
  var valid=urls.map(radioUrl).filter(function(url,index,all){return !!url&&all.indexOf(url)===index;});if(!valid.length)throw new Error('电台没有可用直播地址');
  return {url:valid[0],headers:RADIO_HEADERS,backupUrls:valid.slice(1,9),mime:radioMime(valid[0])};
}
var plugin={
  id:'mm.music.radio-cn',name:'国内电台',version:'1.0.0',author:'AndyPlayer',description:'国内直播电台聚合：蜻蜓FM、喜马拉雅、云听（中国之声/经济之声等国家台）三个源，外加 Radio Browser 中国电台与央广静态流；按来源/省份/类别浏览分类，也可粘贴自定义直播流地址解析。无配置、无 Cookie，匿名即用。怪癖与限制：全是直播流，无试听/完整之分；搜索主要靠蜻蜓+Radio Browser，喜马拉雅/云听只命中本地缓存；云听接口失效时国家台降级为央广静态流；目录结果本地缓存最多 500 条供离线复用。',type:'music',searchTypes:['song'],
  getRecommendCategories:function(){
    var qtGenres=radioOptional('qt.genres',function(){return qtApi('/categories',{type:'channel'},true);},QT_GENRES);
    var qtRegions=radioOptional('qt.regions',function(){return qtApi('/regions',null,true);},RADIO_PROVINCES.map(function(p){return {id:p[2],title:p[1]};}));
    var xmHome=radioOptional('xm.home',function(){return xmApi('/v5/homepage',null,true);},{categories:[]});
    var ytProvinces=radioOptional('yt.provinces',function(){return ytApi('/web/appProvince/list/all',null,true);},RADIO_PROVINCES.map(function(p){return {provinceCode:p[0],provinceName:p[1]};}));
    var ytGenres=radioOptional('yt.genres',function(){return ytApi('/web/appCategory/list/all',null,true);},[]);
    return [
      {id:'source.qt',name:'蜻蜓FM',children:qtGenres.map(function(c){return {id:'qt:cid:'+c.id,name:c.title};}).concat(qtRegions.map(function(p){return {id:'qt:cid:'+p.id,name:p.title+'（省份）'};}))},
      {id:'source.xm',name:'喜马拉雅',children:[{id:'xm:national',name:'国家台'},{id:'xm:network',name:'网络台'}].concat((xmHome.categories||[]).map(function(c){return {id:'xm:category:'+c.id,name:c.name};}),RADIO_PROVINCES.map(function(p){return {id:'xm:province:'+p[0],name:p[1]};}))},
      {id:'source.yt',name:'云听',children:[{id:'yt:province:0',name:'国家台'}].concat(ytProvinces.filter(function(p){return String(p.provinceCode)!=='0';}).map(function(p){return {id:'yt:province:'+p.provinceCode,name:p.provinceName};}),ytGenres.map(function(c){return {id:'yt:category:'+c.id,name:c.categoryName+'（国家台分类）'};}))},
      {id:'source.rb',name:'Radio Browser (CN)',children:[{id:'rb:cn',name:'中国电台'}]}
    ];
  },
  recommend:function(page,categoryId){
    var id=categoryId||'qt:cid:442',parts=id.split(':'),items=[],hasMore=false;
    if(parts[0]==='qt'){
      var qt=qtApi('/categories/'+encodeURIComponent(parts[2]||442)+'/channels',{with_total:true,page:page,pagesize:30},false);
      items=(qt.items||[]).map(function(item){return qtMap(item);});hasMore=page*30<Number(qt.total||0);
    }else if(parts[0]==='xm'){
      var params={pageNum:page,pageSize:30},path='/v2/radio/'+parts[1],region=parts[1]==='national'?'国家台':parts[1]==='network'?'网络台':'';
      if(parts[1]==='category')params.categoryId=parts[2];if(parts[1]==='province'){params.provinceCode=parts[2];region=radioProvince(parts[2]);}
      var xm=xmApi(path,params,false);items=(xm.data||[]).filter(function(item){return xmUrls(item.playUrl||{}).length;}).map(function(item){return xmMap(item,region);});hasMore=page*30<Number(xm.totalSize||0);
    }else if(parts[0]==='yt'){
      var province=parts[1]==='province'?parts[2]:'0',category=parts[1]==='category'?parts[2]:'0';
      try{var list=ytList(province,category,false);if(!list.length&&String(province)==='0'&&String(category)==='0')items=page===1?radioStatic():[];else items=list.slice((page-1)*30,page*30).map(function(item){return ytMap(item,province,category);});hasMore=page*30<list.length;}
      catch(error){if(String(province)!=='0'||String(category)!=='0')throw error;console.warn('云听目录降级央广静态直播',String(error));items=page===1?radioStatic():[];}
    }else if(parts[0]==='rb'){var browser=rbSearch('',page);items=browser.items;hasMore=browser.hasMore;}
    else throw new Error('请选择电台来源与分类');
    return {items:radioRemember(items.filter(function(item){return !!item.title;})),hasMore:hasMore};
  },
  search:function(keyword,page){
    var result=[],hasMore=false,failed=0;
    try{var qt=qtSearch(keyword,page);result=result.concat(qt.items);hasMore=hasMore||qt.hasMore;}catch(error){failed++;console.warn('蜻蜓搜索失败',String(error));}
    try{var browser=rbSearch(keyword,page);result=result.concat(browser.items);hasMore=hasMore||browser.hasMore;}catch(error){failed++;console.warn('Radio Browser 搜索失败',String(error));}
    if(page===1){var query=String(keyword||'').toLowerCase();result=result.concat((storage.get('radio.local')||[]).filter(function(item){return item.extra&&(item.extra.source==='xm'||item.extra.source==='yt')&&(item.title+' '+item.artist+' '+item.album).toLowerCase().indexOf(query)>=0;}));}
    var unique={};result.forEach(function(item){unique[item.id]=item;});result=Object.keys(unique).map(function(id){return unique[id];});
    if(!result.length&&failed===2)throw new Error('电台搜索接口当前不可用，先浏览云听/喜马拉雅省份以建立本地缓存');
    return {items:result,hasMore:hasMore};
  },
  resolveUrl:function(text){var url=radioUrl(String(text||'').trim());if(!url)throw new Error('请输入有效的 HTTP/HTTPS 直播流地址');return {kind:'song',song:radioSong('url',crypto.md5(url),'自定义电台','直播流','','',{source:'url',url:url})};},
  getMediaSource:function(song){
    var extra=song.extra||{};
    if(extra.source==='qt')return qtLiveSource(extra.stationId);
    if(extra.source==='xm')return radioSourceUrls(xmUrls(extra.playUrl||{}));
    if(extra.source==='yt'){
      var urls=[],fallback=ytStaticFallback(song.title);
      try{var fresh=ytList(extra.provinceCode||'0',extra.categoryId||'0',true).filter(function(item){return String(item.contentId)===String(extra.stationId);})[0];if(fresh)urls=ytUrls(fresh);}
      catch(error){console.warn('云听刷新失败',String(error));}
      if(fallback)urls.push(fallback);return radioSourceUrls(urls);
    }
    if(extra.source==='rb'){
      var rbUrls=[extra.url];
      if(extra.stationId)try{var clicked=radioGet((extra.server||RADIO_BROWSER_MIRRORS[0])+'/json/url/'+encodeURIComponent(extra.stationId));if(clicked.ok&&radioUrl(clicked.url))rbUrls.unshift(clicked.url);}catch(error){console.warn('Radio Browser 播放链接刷新失败',String(error));}
      var result=radioSourceUrls(rbUrls);if(extra.hls&&!result.mime)result.mime='application/x-mpegURL';return result;
    }
    if(extra.source==='static'||extra.source==='url')return radioSourceUrls([extra.url]);
    throw new Error('未知电台来源');
  }
};
