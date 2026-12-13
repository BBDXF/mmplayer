// Unofficial Radio Browser plugin (api.radio-browser.info; anonymous, no cookie, User-Agent required).
// Uses third-party public APIs that are unstable and may stop working at any time.
// Use at your own responsibility; see plugins/README.md.
var RB_UA='mmplayer/1.2 online=recommendation';
// de1/fi1 are the mirrors known to answer; at1/nl1 may not resolve everywhere and then fail fast.
var RB_MIRRORS=['https://de1.api.radio-browser.info','https://fi1.api.radio-browser.info','https://at1.api.radio-browser.info','https://nl1.api.radio-browser.info'];
var RB_LIMIT=50,RB_BUDGET_MS=12500;
function rbQuery(params){return Object.keys(params||{}).sort().map(function(key){return encodeURIComponent(key)+'='+encodeURIComponent(String(params[key]));}).join('&');}
function rbUrl(value){var url=String(value||'').trim();if(url.indexOf('//')===0)url='https:'+url;return /^https?:\/\/[^\s/]+(?:\/|$)/i.test(url)?url:null;}
// One call = at most ~12.5 s across mirrors (host budget 15 s); a mirror that fails fast hands over.
function rbGet(path){
  var deadline=Date.now()+RB_BUDGET_MS,last=null;
  for(var i=0;i<RB_MIRRORS.length;i++){
    var left=deadline-Date.now();
    if(i>0&&left<3500)break;
    try{
      var response=http.get(RB_MIRRORS[i]+path,{'User-Agent':RB_UA},{timeoutMs:Math.min(9000,Math.max(3000,left))});
      if(response.status!==200)throw new Error('HTTP '+response.status);
      return JSON.parse(response.body);
    }catch(error){last=error;console.warn('radio-browser 镜像失败',RB_MIRRORS[i],String(error));}
  }
  throw new Error('Radio Browser 接口不可用：'+String(last));
}
function rbMime(url,codec){
  if(/\.m3u8(?:[?#]|$)/i.test(url))return 'application/x-mpegURL';
  if(/\.mp3(?:[?#]|$)/i.test(url))return 'audio/mpeg';
  if(/\.aac(?:[?#]|$)/i.test(url))return 'audio/aac';
  var upper=String(codec||'').toUpperCase();
  if(upper==='MP3')return 'audio/mpeg';
  if(upper==='OGG'||upper==='VORBIS')return 'audio/ogg';
  return null;
}
function rbMap(item){
  var tags=String(item.tags||'').split(',').map(function(tag){return tag.trim();}).filter(function(tag){return !!tag;});
  var hint=tags.slice(0,2).join(' / ');
  return {id:String(item.stationuuid),title:String(item.name||'').trim()+(hint?' · '+hint:''),artist:tags[0]||'',album:String(item.language||'').trim(),artwork:rbUrl(item.favicon)||'',duration:0,live:true,
    extra:{source:'rb',stationId:String(item.stationuuid),url:rbUrl(item.url_resolved||item.url)||'',codec:String(item.codec||''),bitrate:Number(item.bitrate)||0,hls:Number(item.hls)===1,lastcheckok:Number(item.lastcheckok)}};
}
// 按点击量热门的公共查询参数（推荐 / 搜索共用）。
function rbBaseParams(page){
  var p=Math.max(1,Number(page)||1);
  return {limit:RB_LIMIT,offset:(p-1)*RB_LIMIT,hidebroken:true,order:'clickcount',reverse:true};
}
// 一次 stations/search：拉取→过滤视频编码→去重→映射。search 与 recommend 共用。
function rbList(params){
  var rows=rbGet('/json/stations/search?'+rbQuery(params));
  if(!Array.isArray(rows))throw new Error('Radio Browser 返回格式错误');
  var seen={},items=[];
  rows.forEach(function(item){
    var id=String(item.stationuuid||''),name=String(item.name||'').trim(),url=rbUrl(item.url_resolved||item.url);
    if(!id||!name||!url||seen[id])return;
    if(/(?:h264|hevc|video|avc)/i.test(String(item.codec||'')))return;
    seen[id]=1;items.push(rbMap(item));
  });
  return {items:items,hasMore:rows.length>=RB_LIMIT};
}
var plugin={
  id:'mm.music.radio-browser',name:'Radio Browser',version:'1.1.0',author:'AndyPlayer',description:'radio-browser.info 国际电台目录：推荐（按点击量热门台）+ 标签 / 国家分类浏览 + 按台名搜索（中英文均可），返回直播流。无配置、无 Cookie，匿名全可用；de1/fi1 等镜像自动故障转移，播放前会刷新最新可用地址并带备用地址。限制：直播流无试听/完整之分；视频类流（h264/hevc）被过滤；目录为社区维护，单个电台质量参差。',type:'music',searchTypes:['song'],
  getRecommendCategories:function(){
    // 两组分类独立抓取：一组失败只少一组，两组都失败返回 []（宿主隐藏分类，推荐仍可用）。
    var groups=[];
    try{
      var tags=rbGet('/json/tags?'+rbQuery({limit:30,order:'stationcount',reverse:true}));
      if(Array.isArray(tags)){
        var seenTag={},tagChildren=[];
        tags.forEach(function(tag){
          var name=String(tag.name||'').trim(),count=Number(tag.stationcount)||0,id='rb:tag:'+name;
          if(!name||!count||seenTag[id])return;
          seenTag[id]=1;tagChildren.push({id:id,name:name+'（'+count+'）'});
        });
        if(tagChildren.length)groups.push({id:'rb:tags',name:'标签',children:tagChildren});
      }
    }catch(error){console.warn('radio-browser 标签分类获取失败',String(error));}
    try{
      var countries=rbGet('/json/countries?'+rbQuery({limit:40,order:'stationcount',reverse:true}));
      if(Array.isArray(countries)){
        var seenCountry={},countryChildren=[];
        countries.forEach(function(country){
          var code=String(country.iso_3166_1||'').trim().toUpperCase(),name=String(country.name||'').trim(),count=Number(country.stationcount)||0,id='rb:country:'+code;
          if(!code||!name||!count||seenCountry[id])return;
          seenCountry[id]=1;countryChildren.push({id:id,name:name+'（'+count+'）'});
        });
        if(countryChildren.length)groups.push({id:'rb:countries',name:'国家 / 地区',children:countryChildren});
      }
    }catch(error){console.warn('radio-browser 国家分类获取失败',String(error));}
    return groups;
  },
  recommend:function(page,categoryId){
    // 空 / 未知分类 = 热门（按点击量）；rb:tag:<标签> / rb:country:<代码> 走对应过滤。
    var params=rbBaseParams(page),parts=String(categoryId||'').split(':');
    if(parts[0]==='rb'&&parts[1]==='tag'&&parts[2])params.tag=parts.slice(2).join(':');
    else if(parts[0]==='rb'&&parts[1]==='country'&&parts[2])params.countrycode=parts[2].toUpperCase();
    return rbList(params);
  },
  search:function(keyword,page){
    var params=rbBaseParams(page);
    var kw=String(keyword||'').trim();if(kw)params.name=kw;
    return rbList(params);
  },
  getMediaSource:function(song){
    var extra=(song&&song.extra)||{},id=String(extra.stationId||(song&&song.id)||''),fresh=null;
    if(id)try{
      var rows=rbGet('/json/stations/byuuid/'+encodeURIComponent(id));
      if(Array.isArray(rows)&&rows.length&&rows[0])fresh=rows[0];
    }catch(error){console.warn('radio-browser 播放地址刷新失败',String(error));}
    var cands=[];
    if(fresh){var freshUrl=rbUrl(fresh.url_resolved||fresh.url);if(freshUrl)cands.push({url:freshUrl,ok:Number(fresh.lastcheckok)===1});}
    var cachedUrl=rbUrl(extra.url);if(cachedUrl)cands.push({url:cachedUrl,ok:Number(extra.lastcheckok)===1});
    if(!cands.length)throw new Error('电台没有可用的直播地址');
    var pick=cands[0];
    for(var i=0;i<cands.length;i++)if(cands[i].ok){pick=cands[i];break;}
    var backups=[];
    for(i=0;i<cands.length;i++)if(cands[i].url!==pick.url)backups.push(cands[i].url);
    var codec=fresh&&fresh.codec?String(fresh.codec):String(extra.codec||'');
    return {url:pick.url,headers:{'User-Agent':RB_UA},quality:{id:'radio',label:'电台'},backupUrls:backups.slice(0,8),mime:rbMime(pick.url,codec)};
  }
};