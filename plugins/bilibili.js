// Bundled plugin from andyplayer (helper scripts merged in front; logic unchanged).
// Uses third-party public APIs that are unstable and may stop working at any time.
// Use at your own responsibility; see plugins/README.md.
// Internal cookie helper; used by built-ins, not an independent importable plugin.
var configTools={mergeCookies:function(base,user){
  var pairs={},order=[];
  [base,user].forEach(function(value){String(value||'').replace(/^Cookie:\s*/i,'').replace(/[\r\n]+/g,';').split(';').forEach(function(raw){
    var part=raw.trim(),at=part.indexOf('=');if(at<=0)return;var key=part.slice(0,at).trim();if(!Object.prototype.hasOwnProperty.call(pairs,key))order.push(key);pairs[key]=part.slice(at+1).trim();
  });});
  return order.map(function(key){return key+'='+pairs[key];}).join('; ');
}};
// 独立实现，接口流程参考 AprDeci/bili-music；仅访问公开数据，不绕过付费/登录权限。
var BILI_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
var BILI_MIXIN_TAB = [46,47,18,2,53,8,23,32,15,50,10,31,58,3,45,35,27,43,5,49,33,9,42,19,29,28,14,39,12,38,41,13,37,48,7,16,24,55,40,61,26,17,0,1,60,51,30,4,22,25,54,21,56,59,6,63,57,62,11,36,20,34,44,52];

// ES5 UTF-8 MD5 回退；正常 Android 主机优先使用 crypto.md5。
function biliMd5(text) {
  var data = unescape(encodeURIComponent(String(text))), length = data.length;
  var padded = (((length + 8) >>> 6) + 1) * 16, words = [], i, j;
  for (i = 0; i < padded; i++) words[i] = 0;
  for (i = 0; i < length; i++) words[i >>> 2] |= data.charCodeAt(i) << ((i % 4) * 8);
  words[length >>> 2] |= 128 << ((length % 4) * 8);
  words[padded - 2] = (length * 8) | 0; words[padded - 1] = Math.floor(length / 536870912);
  var state = [0x67452301, -0x10325477, -0x67452302, 0x10325476];
  var shifts = [[7,12,17,22],[5,9,14,20],[4,11,16,23],[6,10,15,21]];
  for (i = 0; i < words.length; i += 16) {
    var a = state[0], b = state[1], c = state[2], d = state[3];
    for (j = 0; j < 64; j++) {
      var f, g, round = j >>> 4;
      if (round === 0) {f = (b & c) | (~b & d); g = j;}
      else if (round === 1) {f = (d & b) | (~d & c); g = (5*j+1)%16;}
      else if (round === 2) {f = b ^ c ^ d; g = (3*j+5)%16;}
      else {f = c ^ (b | ~d); g = (7*j)%16;}
      var sum = (a + f + words[i+g] + (Math.floor(Math.abs(Math.sin(j+1))*4294967296)|0))|0;
      var shift = shifts[round][j%4], rotated = (sum << shift) | (sum >>> (32-shift));
      a = d; d = c; c = b; b = (b + rotated)|0;
    }
    state[0] = (state[0]+a)|0; state[1] = (state[1]+b)|0; state[2] = (state[2]+c)|0; state[3] = (state[3]+d)|0;
  }
  var out = '';
  for (i = 0; i < 4; i++) for (j = 0; j < 4; j++) out += ('0'+((state[i] >>> (j*8))&255).toString(16)).slice(-2);
  return out;
}
function biliMixin(img, sub) {
  var key = img + sub, result = '';
  for (var i=0;i<BILI_MIXIN_TAB.length;i++) result += key.charAt(BILI_MIXIN_TAB[i]);
  return result.slice(0,32);
}
function biliSign(params, img, sub, now) {
  var signed = {}, keys = [], k;
  for (k in params) if (Object.prototype.hasOwnProperty.call(params,k) && k !== 'w_rid' && k !== 'wts') signed[k] = params[k];
  signed.wts = now === undefined ? Math.floor(Date.now()/1000) : now;
  for (k in signed) keys.push(k);
  keys.sort();
  var query = keys.map(function(key){return encodeURIComponent(key)+'='+encodeURIComponent(String(signed[key]).replace(/[!'()*]/g,''));}).join('&');
  var digest = typeof crypto !== 'undefined' && typeof crypto.md5 === 'function' ? crypto.md5(query+biliMixin(img,sub)) : biliMd5(query+biliMixin(img,sub));
  return query + '&w_rid=' + digest;
}
function biliQuery(params) {
  return Object.keys(params||{}).sort().map(function(key){return encodeURIComponent(key)+'='+encodeURIComponent(String(params[key]));}).join('&');
}
function biliHeaders(cookie) {
  var headers = {'User-Agent':BILI_UA, Referer:'https://www.bilibili.com/', Origin:'https://www.bilibili.com'};
  if (cookie) headers.Cookie = cookie;
  return headers;
}
function biliRead(path, query, cookie, allowAnonymousNav) {
  var response = http.get('https://api.bilibili.com'+path+(query?'?'+query:''), biliHeaders(cookie));
  if (response.status !== 200) {
    var httpError = new Error('哔哩哔哩 HTTP '+response.status+'，可能受到地区或风控限制');
    httpError.risk = response.status === 403; throw httpError;
  }
  var value;
  try {value = JSON.parse(response.body);} catch(e) {throw new Error('哔哩哔哩返回非 JSON 响应');}
  if (value.code !== 0 && !(allowAnonymousNav && value.code === -101 && value.data && value.data.wbi_img)) {
    var apiError = new Error('哔哩哔哩 '+value.code+'：'+(value.message||value.msg||'请求失败'));
    apiError.risk = value.code === -352 || value.code === -403; throw apiError;
  }
  return value.data;
}
function biliCookie(force) {
  var saved = !force && storage.get('buvid');
  if (!saved || !saved.b3 || !saved.b4) {
    var data = biliRead('/x/frontend/finger/spi','',null,false);
    if (!data || !data.b_3 || !data.b_4) throw new Error('无法获取 buvid3/buvid4');
    saved = {b3:data.b_3,b4:data.b_4}; storage.set('buvid',saved);
  }
  return configTools.mergeCookies('buvid3='+saved.b3+'; buvid4='+saved.b4,env.get('cookie'));
}
function biliStem(url) {return String(url).split('?')[0].split('/').pop().split('.')[0];}
function biliWbi(force) {
  var saved = !force && storage.get('wbi');
  if (!saved || Date.now()-saved.time > 6*60*60*1000 || !saved.img || !saved.sub) {
    var data = biliRead('/x/web-interface/nav','',biliCookie(false),true);
    saved = {img:biliStem(data.wbi_img.img_url),sub:biliStem(data.wbi_img.sub_url),time:Date.now()};
    if (saved.img.length !== 32 || saved.sub.length !== 32) throw new Error('WBI 密钥格式错误');
    storage.set('wbi',saved);
  }
  return saved;
}
var biliAccountCache=null;
function biliAccount() {
  var signature=crypto.md5(env.get('cookie')||'');
  if(biliAccountCache&&biliAccountCache.signature===signature&&Date.now()-biliAccountCache.time<60000)return biliAccountCache.account;
  var data=biliRead('/x/web-interface/nav','',biliCookie(false),true),account=null;
  if(data.wbi_img){var img=biliStem(data.wbi_img.img_url),sub=biliStem(data.wbi_img.sub_url);if(img.length===32&&sub.length===32)storage.set('wbi',{img:img,sub:sub,time:Date.now()});}
  if(data.isLogin&&data.mid)account={mid:data.mid,name:data.uname||'哔哩哔哩用户',avatar:biliPic(data.face),vip:!!(data.vip&&data.vip.status===1)};
  biliAccountCache={signature:signature,time:Date.now(),account:account};return account;
}
function biliApi(path, params, signed) {
  function request() {
    var query;
    if (signed) {var key = biliWbi(false); query = biliSign(params||{},key.img,key.sub);}
    else query = biliQuery(params||{});
    return biliRead(path,query,biliCookie(false),false);
  }
  try {return request();}
  catch(error) {
    if (!error.risk) throw error;
    console.warn('触发风控，刷新 buvid/WBI 后仅重试一次');
    biliCookie(true); biliWbi(true); return request();
  }
}
function biliText(text) {
  return String(text||'').replace(/<[^>]*>/g,'').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>');
}
function biliPic(pic) {return pic && String(pic).indexOf('//')===0 ? 'https:'+pic : pic||'';}
function biliDuration(value) {
  if (typeof value==='string' && /^\d+(?::\d+)+$/.test(value)) return value.split(':').reduce(function(total,part){return total*60+Number(part);},0)*1000;
  return (Number(value)||0)*1000;
}
function biliVideoAlbum(video) {
  return {id:'video:'+video.bvid,title:biliText(video.title),artist:(video.owner&&video.owner.name)||video.author||'',artwork:biliPic(video.pic||video.cover),
    count:video.videos||0,description:'视频分 P 歌单',extra:{kind:'video',bvid:video.bvid}};
}
function biliVideoSong(video, artist) {
  var song = {id:video.bvid+'-1',title:biliText(video.title),artist:(video.owner&&video.owner.name)||video.author||(video.upper&&video.upper.name)||artist||'未知歌手',
    artwork:biliPic(video.pic||video.cover),duration:biliDuration(video.duration),extra:{bvid:video.bvid,aid:video.aid,mid:video.mid||(video.owner&&video.owner.mid),page:1}};
  if (video.videos > 1) song.albumRef = biliVideoAlbum(video);
  return song;
}
function biliView(bvid) {return biliApi('/x/web-interface/view',{bvid:bvid},false);}
function biliPageSong(view, page) {
  return {id:view.bvid+'-'+page.page,title:view.pages.length===1?biliText(view.title):biliText(page.part),artist:view.owner.name,album:biliText(view.title),artwork:biliPic(view.pic),
    duration:Number(page.duration||0)*1000,albumRef:view.pages.length>1?biliVideoAlbum(view):undefined,extra:{bvid:view.bvid,aid:view.aid,cid:page.cid,page:page.page,mid:view.owner.mid}};
}
function biliParseLink(text) {
  var value = String(text||'').trim(), match;
  if ((match=value.match(/BV[A-Za-z0-9]{10}/))) return {kind:'video',bvid:match[0],page:Number((value.match(/[?&]p=(\d+)/)||[])[1]||1)};
  var mid = (value.match(/space\.bilibili\.com\/(\d+)/)||[])[1];
  var sid = (value.match(/[?&]sid=(\d+)/)||[])[1] || (value.match(/\/lists\/(\d+)(?:[/?#]|$)/)||[])[1];
  if (mid && sid) return {kind:'season',mid:mid,season_id:sid};
  var fid = (value.match(/[?&]fid=(\d+)/)||[])[1] || (value.match(/\bml(\d+)\b/i)||[])[1];
  if (fid || /^\d+$/.test(value)) return {kind:'favorite',media_id:fid||value};
  if (mid || /^mid:\d+$/.test(value)) return {kind:'up',mid:mid||value.slice(4)};
  throw new Error('请输入完整 BV 号、收藏夹 fid/ml/media_id，或 UP 合集链接（不支持 b23 短链）');
}
function biliSeason(meta) {
  return {id:'season:'+meta.mid+':'+meta.season_id,title:biliText(meta.name),artist:meta.upper_name||'UP 主合集',artwork:biliPic(meta.cover),count:Number(meta.total||0),extra:{kind:'season',mid:meta.mid,season_id:meta.season_id}};
}
function biliSearch(keyword,page,type) {
  var lookup;
  if (type==='album') {try {lookup=biliParseLink(keyword);} catch(ignore) {}}
  if (lookup && lookup.kind==='up') {
    var seasons=biliApi('/x/polymer/web-space/seasons_series_list',{mid:lookup.mid,page_num:page,page_size:20},true);
    var lists=(seasons.items_lists&&seasons.items_lists.seasons_list)||[];
    return {items:lists.map(function(item){var meta=item.meta;meta.mid=meta.mid||lookup.mid;return biliSeason(meta);}),hasMore:lists.length===20};
  }
  var data=biliApi('/x/web-interface/wbi/search/type',{search_type:'video',keyword:keyword,page:page,page_size:20,order:'totalrank'},true);
  var videos=(data.result||[]).filter(function(v){return !!v.bvid;});
  return {items:videos.map(function(v){return type==='album'?biliVideoAlbum(v):biliVideoSong(v);}),hasMore:page<Number(data.numPages||0)};
}
var BILI_QUALITY = {'30216':{label:'64K',rank:1},'30232':{label:'132K',rank:2},'30280':{label:'192K',rank:3},'30250':{label:'杜比全景声',rank:4},'30251':{label:'Hi-Res无损',rank:5}};
function biliAudio(song) {
  var extra=song.extra||{}, cid=extra.cid;
  if (!cid) {var view=biliView(extra.bvid);var p=view.pages.filter(function(item){return item.page===Number(extra.page||1);})[0];if(!p)throw new Error('视频分 P 不存在');cid=p.cid;}
  var data=biliApi('/x/player/wbi/playurl',{bvid:extra.bvid,cid:cid,fnval:4048,fnver:0,fourk:1},true);
  var dash=data.dash||{}, audio=(dash.audio||[]).slice();
  if (dash.flac&&dash.flac.audio) {var flac=dash.flac.audio;flac.id=flac.id||30251;audio.push(flac);}
  if (dash.dolby&&dash.dolby.audio) {dash.dolby.audio.forEach(function(a){a.id=a.id||30250;});audio=audio.concat(dash.dolby.audio);}
  var unique={};audio.forEach(function(a){if(a.baseUrl||a.base_url){var id=String(a.id);if(!unique[id]||a.bandwidth>unique[id].bandwidth)unique[id]=a;}});
  audio=Object.keys(unique).map(function(id){return unique[id];}).sort(function(a,b){return biliRank(a.id)-biliRank(b.id)||Number(a.bandwidth||0)-Number(b.bandwidth||0);});
  return {audio:audio,durl:data.durl||[]};
}
function biliRank(id) {return BILI_QUALITY[String(id)]?BILI_QUALITY[String(id)].rank:0;}
function biliLabel(id) {return BILI_QUALITY[String(id)]?BILI_QUALITY[String(id)].label:'音质 '+id;}
function biliChoose(audio, requested) {
  if (!audio.length) return null;
  if (requested) {
    var exact=audio.filter(function(a){return String(a.id)===String(requested);});if(exact.length)return exact[exact.length-1];
    var lower=audio.filter(function(a){return biliRank(a.id)<=biliRank(requested);});if(lower.length)return lower[lower.length-1];
  }
  return audio[audio.length-1];
}
// 从 B 站 DASH 项提取干净的 mime（如 "audio/mp4; codecs=\"mp4a.40.2\"" -> "audio/mp4"）。
// 音频轨来自 dash.audio（audio/mp4 / audio/webm），视频分片来自 durl（video/mp4）。
function biliMime(item) {
  var raw=String((item&&item.mimeType)||'');
  if (raw) {var clean=raw.split(';')[0].trim();if(/^(audio|video|application)\//i.test(clean))return clean;}
  return String(item&&item.codecs||'').indexOf('video')>=0?'video/mp4':'audio/mp4';
}
var plugin = {
  id:'mm.bilibili',name:'哔哩哔哩',version:'1.1.0',author:'AndyPlayer（参考 AprDeci/bili-music）',description:'哔哩哔哩视频音频源：把搜到的视频按音频流播放当音乐用，另支持解析 BV 号、UP 主合集与收藏夹链接。无必填配置；可选在插件设置粘贴登录 Cookie（SESSDATA=...; bili_jct=...; DedeUserID=...，浏览器登录后从 F12 网络请求头复制，也可用内置 webview 登录），解锁“我的收藏夹”“我的合集”分类与账号信息。匿名不配置时搜索、音乐排行、热门均可用。怪癖：只播音频流、无歌词；音质随视频而定（64K 至 Hi-Res 无损），个别视频需大会员；链接解析不支持 b23 短链。',type:'music',
  userVariables:[{key:'cookie',name:'登录 Cookie',hint:'SESSDATA=...; bili_jct=...; DedeUserID=...',secret:true,multiline:true}],
  login:{type:'webview',url:'https://passport.bilibili.com/login',cookieDomains:['bilibili.com']},
  onConfigChanged:function(){biliAccountCache=null;storage.set('wbi',null);},
  getUserInfo:function(){biliAccountCache=null;var account=biliAccount();return account?{name:account.name,avatar:account.avatar,vip:account.vip}:null;},
  getRecommendCategories:function(){
    var categories=[{id:'music',name:'音乐排行'},{id:'popular',name:'热门'}];
    try{if(biliAccount())categories=categories.concat([{id:'my_favorites',name:'我的收藏夹'},{id:'my_seasons',name:'我的合集'}]);}catch(error){console.warn('登录状态暂不可用',String(error));}
    return categories;
  },
  recommend:function(page,category) {
    if(category==='my_favorites'||category==='my_seasons') {
      var account=biliAccount();if(!account)throw new Error('需要登录，请在插件设置粘贴有效 Cookie');
      if(category==='my_seasons'){var seasons=biliSearch('mid:'+account.mid,page,'album');return {items:[],albums:seasons.items,hasMore:seasons.hasMore};}
      var folders=biliApi('/x/v3/fav/folder/created/list-all',{up_mid:account.mid},false).list||[];
      return {items:[],albums:folders.slice((page-1)*20,page*20).map(function(folder){return {id:'favorite:'+folder.id,title:biliText(folder.title),artist:account.name,artwork:biliPic(folder.cover),count:Number(folder.media_count||0),extra:{kind:'favorite',media_id:folder.id}};}),hasMore:page*20<folders.length};
    }
    if (category==='popular') {var hot=biliApi('/x/web-interface/popular',{pn:page,ps:20},false);return {items:(hot.list||[]).map(function(v){return biliVideoSong(v);}),hasMore:!hot.no_more&&(hot.list||[]).length===20};}
    var list;
    try {list=biliApi('/x/web-interface/ranking/v2',{rid:1003,type:'all'},false).list||[];}
    catch(error) {console.warn('音乐排行降级',String(error));try{list=biliApi('/x/web-interface/ranking/region',{rid:3,day:3},false)||[];}catch(second){console.warn('旧排行降级热门',String(second));return plugin.recommend(page,'popular');}}
    var items=list.slice((page-1)*20,page*20).filter(function(v){return !!v.bvid;}).map(function(v){return biliVideoSong(v);});
    return {items:items,hasMore:page*20<list.length};
  },
  search:biliSearch,
  resolveUrl:function(text) {
    var extra=biliParseLink(text);
    if(extra.kind==='video') {var view=biliView(extra.bvid);if(view.pages.length===1)return {kind:'song',song:biliPageSong(view,view.pages[0])};return {kind:'album',album:biliVideoAlbum(view)};}
    if(extra.kind==='season')return {kind:'album',album:{id:'season:'+extra.mid+':'+extra.season_id,title:'UP 合集 '+extra.season_id,artist:'',extra:extra}};
    if(extra.kind==='up')return {kind:'album',album:{id:'up:'+extra.mid,title:'UP '+extra.mid+' 的合集',description:'选择一个合集查看歌曲',extra:extra}};
    return {kind:'album',album:{id:'favorite:'+extra.media_id,title:'收藏夹 '+extra.media_id,extra:extra}};
  },
  getAlbumInfo:function(album,page) {
    var extra=album.extra||{}, data, items, updated;
    if(extra.kind==='video') {
      var view=biliView(extra.bvid);updated=biliVideoAlbum(view);updated.count=view.pages.length;
      return {album:updated,items:view.pages.slice((page-1)*30,page*30).map(function(p){return biliPageSong(view,p);}),hasMore:page*30<view.pages.length};
    }
    if(extra.kind==='up') {
      data=biliApi('/x/polymer/web-space/seasons_series_list',{mid:extra.mid,page_num:page,page_size:20},true);
      var seasons=(data.items_lists&&data.items_lists.seasons_list)||[];
      return {album:album,items:[],albums:seasons.map(function(item){var meta=item.meta;meta.mid=meta.mid||extra.mid;return biliSeason(meta);}),hasMore:seasons.length===20};
    }
    if(extra.kind==='season') {
      data=biliApi('/x/polymer/web-space/seasons_archives_list',{mid:extra.mid,season_id:extra.season_id,page_num:page,page_size:30,sort_reverse:false},true);
      updated={id:album.id,title:(data.meta&&data.meta.name)||album.title,artist:album.artist||'UP 主合集',artwork:biliPic((data.meta&&data.meta.cover)||album.artwork),count:Number((data.page&&data.page.total)||album.count||0),extra:extra};
      items=(data.archives||[]).filter(function(v){return !!v.bvid;}).map(function(v){return biliVideoSong(v,updated.artist);});
      return {album:updated,items:items,hasMore:updated.count?page*30<updated.count:(data.archives||[]).length===30};
    }
    if(extra.kind==='favorite') {
      data=biliApi('/x/v3/fav/resource/list',{media_id:extra.media_id,platform:'web',pn:page,ps:20},false);
      var info=data.info||{};updated={id:album.id,title:biliText(info.title)||album.title,artist:(info.upper&&info.upper.name)||album.artist||'',artwork:biliPic(info.cover||album.artwork),count:Number(info.media_count||album.count||0),extra:extra};
      items=(data.medias||[]).filter(function(v){return v.type===2&&!!v.bvid;}).map(function(v){return biliVideoSong(v);});
      return {album:updated,items:items,hasMore:!!data.has_more};
    }
    throw new Error('不支持的专辑类型');
  },
  getQualities:function(song) {
    var available=biliAudio(song);return available.audio.length?available.audio.map(function(a){return {id:String(a.id),label:biliLabel(a.id)};}):[{id:'default',label:'默认音频'}];
  },
  getMediaSource:function(song,qualityId) {
    var available=biliAudio(song), audio=biliChoose(available.audio,qualityId);
    if(audio)return {url:audio.baseUrl||audio.base_url,headers:biliHeaders(null),quality:{id:String(audio.id),label:biliLabel(audio.id)},backupUrls:audio.backupUrl||audio.backup_url||[],mime:biliMime(audio)};
    if(available.durl.length)return {url:available.durl[0].url,headers:biliHeaders(null),quality:{id:'default',label:'默认音频'},backupUrls:available.durl[0].backup_url||[],mime:'video/mp4'};
    throw new Error('视频没有可播放音频；可能需要登录/大会员或已失效');
  }
};
