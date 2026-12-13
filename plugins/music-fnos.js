// Unofficial fnOS / FeiNiu (飞牛) NAS music source plugin.
// Talks to the fnOS "飞牛音乐" service's own HTTP API (trim.music) served by the user's NAS,
// so it streams the user's own local library (often lossless FLAC / DSF) without transcoding.
// Mandatory config: serverUrl + username + password (a fnOS account that can access a music library).
// The interface is undocumented and may change with fnOS / 飞牛音乐 upgrades; use at your own responsibility.
var FN_AUTHX_PREFIX='NDzZTVxnRKP8Z0jXg1VAMonaG8akvh';
var FN_API_KEY='6D5602D4-A342-4799-A0F0-BB795E7167D0';
var FN_DEVICE_KEY='fnos.deviceId';
var FN_TOKEN_KEY='fnos.token';
var FN_TOKEN_AT_KEY='fnos.tokenAt';
var FN_PAGE=50;
// Map fnOS audioSpec.format/codec -> mime for the "服务器原始" quality label.
var FN_MIME={flac:'audio/flac',mp3:'audio/mpeg',ogg:'audio/ogg',oga:'audio/ogg',opus:'audio/ogg',m4a:'audio/mp4',aac:'audio/aac',wav:'audio/wav',wma:'audio/x-ms-wma',ape:'audio/x-ape',mpc:'audio/x-musepack',alac:'audio/mp4',aiff:'audio/aiff',dsf:'audio/x-dsf',dff:'audio/x-dff',wv:'audio/x-wavpack'};
function fnCfg(){
  var url=String(env.get('serverUrl')||'').trim().replace(/\/+$/,'');
  var username=String(env.get('username')||'').trim();
  var password=String(env.get('password')||'');
  if(!url||!username||!password)throw new Error('未配置服务器地址：请在插件设置填写 serverUrl / username / password');
  if(!/^https?:\/\//i.test(url))url='http://'+url;
  // Allow the user to paste either the bare host or the full {origin}/music base.
  // Every API path already starts with /music/api/v1, so base is just the origin.
  url=url.replace(/\/music$/i,'');
  return {base:url,username:username,password:password};
}
function fnDeviceId(){
  var id=String(storage.get(FN_DEVICE_KEY)||'').trim();
  if(!/^[0-9a-f]{32}$/.test(id)){id=crypto.randomHex(16);storage.set(FN_DEVICE_KEY,id);}
  return id;
}
// ----- authx request signing (matches the 飞牛音乐 Web client) -----
// GET dataHash = MD5_UTF8 of the canonicalised query string; POST dataHash = MD5_UTF8 of the JSON body ('' for none).
function fnSign(path,method,queryObj,bodyStr){
  var nonce=String(100000+Math.floor(Math.random()*900000));
  var timestamp=String(Date.now());
  var canonical='';
  if(method==='GET'){
    var keys=Object.keys(queryObj||{}).sort(),pairs=[];
    for(var i=0;i<keys.length;i++){var v=queryObj[keys[i]];if(v===undefined||v===null||v==='undefined'||v==='null')continue;pairs.push(keys[i]+'='+encodeURIComponent(String(v)).replace(/\+/g,'%20'));}
    canonical=decodeURIComponent(pairs.join('&'));
  }
  var dataHash=crypto.md5(method==='GET'?canonical:String(bodyStr||''));
  var sign=crypto.md5(FN_AUTHX_PREFIX+'_'+path+'_'+nonce+'_'+timestamp+'_'+dataHash+'_'+FN_API_KEY);
  return 'nonce='+nonce+'&timestamp='+timestamp+'&sign='+sign;
}
function fnBaseHeaders(method,path,queryObj,bodyStr,token){
  var headers={'User-Agent':'Mozilla/5.0','authx':fnSign(path,method,queryObj||{},bodyStr||'')};
  if(token)headers.Cookie='music-token='+encodeURIComponent(token);
  return headers;
}
function fnToken(){return String(storage.get(FN_TOKEN_KEY)||'');}
function fnLogin(){
  var cfg=fnCfg(),device=fnDeviceId(),passwordHex=crypto.sha256(cfg.password);
  var path='/music/api/v1/user/password-login',body=JSON.stringify({username:cfg.username,password:passwordHex,deviceId:device});
  var headers=fnBaseHeaders('POST',path,null,body,'');
  var r=http.post(cfg.base+path,body,headers);
  var j=fnBody(r,'password-login'),data=j.data||{};
  if(!data.userToken)throw new Error('飞牛登录失败：未返回 userToken（用户名或密码可能错误）');
  storage.set(FN_TOKEN_KEY,data.userToken);
  storage.set(FN_TOKEN_AT_KEY,String(Date.now()));
  return data.userToken;
}
// Parse the {code,msg,data} envelope; returns the response object and throws on HTTP/业务 error.
function fnBody(r,what){
  var obj;
  try{obj=JSON.parse(r.body);}catch(e){throw new Error('飞牛返回无法解析（'+what+'）');}
  if(!obj||typeof obj!=='object')throw new Error('飞牛返回无法解析（'+what+'）');
  if(obj.code!==0&&obj.code!==200)throw new Error('飞牛 '+(obj.code!==undefined?obj.code:'?')+'：'+(obj.msg||what+' 请求失败'));
  return obj;
}
// Signed JSON API call; re-logins once on 401 and retries.
function fnApi(method,path,queryObj,bodyObj){
  var cfg=fnCfg(),token=fnToken(),bodyStr=bodyObj?JSON.stringify(bodyObj):'';
  var doCall=function(tok){
    var headers=fnBaseHeaders(method,path,method==='GET'?queryObj:null,method==='GET'?'':bodyStr,tok);
    var url=cfg.base+path;
    var r=method==='GET'?http.get(url+'?'+fnQuery(queryObj),headers):http.post(url,bodyStr,headers);
    return r;
  };
  var r=doCall(token);
  if(r.status===401){token=fnLogin();r=doCall(token);}
  if(r.status!==200)throw new Error('飞牛 HTTP '+r.status+'（'+path+'）');
  return fnBody(r,path);
}
function fnQuery(obj){
  var pairs=[],keys=Object.keys(obj||{}).sort();
  for(var i=0;i<keys.length;i++){var v=obj[keys[i]];if(v===undefined||v===null)continue;pairs.push(keys[i]+'='+encodeURIComponent(String(v)));}
  return pairs.join('&');
}
function fnArtists(list){return (list||[]).map(function(a){return a&&a.name?a.name:'';}).filter(function(n){return !!n;}).join('/')||'未知歌手';}
// Map a fnOS track object to an mmplayer song.
function fnSong(x){
  var album=x.album||{};
  var song={id:String(x.guid),title:String(x.title||'未知曲目'),artist:fnArtists(x.artists||x.artist),album:String(album.name||''),
    duration:Number(x.duration||0),track:Number(x.trackNo||x.track||0)||0,year:Number(x.originalReleaseYear||x.year||0)||0,
    // Note: cover art needs Cookie+authx headers that the app's cover loader cannot send, so artwork is left empty.
    audioSpec:x.audioSpec||null,extra:{guid:String(x.guid),albumId:String(album.guid||''),accessStatus:Number(x.accessStatus||0)}};
  if(album.guid)song.albumRef=fnAlbum(album);
  return song;
}
function fnAlbum(x){
  return {id:'album:'+String(x.guid),title:String(x.name||'未知专辑'),artist:fnArtists(x.artists||x.artist),artwork:'',
    description:String(x.originalReleaseDate||x.releaseDate||''),count:Number(x.trackCount||0),extra:{kind:'album',id:String(x.guid)}};
}
function fnArtist(x){
  return {id:'artist:'+String(x.guid),title:String(x.name||'未知歌手'),artist:'',artwork:'',
    description:'',count:Number(x.trackCount||0),extra:{kind:'artist',id:String(x.guid)}};
}
// fnOS lyric/list returns {list, preferred}; entries may be LRC text (string) or an object with a lrc field.
function fnLyric(list,preferred){
  var pool=(list||[]).concat(preferred?[preferred]:[]);
  for(var i=0;i<pool.length;i++){
    var it=pool[i];
    if(typeof it==='string'){if(String(it).trim())return it;}
    else if(it&&typeof it==='object'){var t=it.lrc||it.lyric||it.content||it.value;if(typeof t==='string'&&String(t).trim())return t;}
  }
  return null;
}
var plugin={
  id:'mm.music.fnos',name:'飞牛音乐 NAS',version:'1.0.0',author:'AndyPlayer',
  description:'自建 fnOS 飞牛音乐源：搜索你的 NAS 曲库并直出服务器原始文件（不转码，多为无损 FLAC/DSF），歌词来自服务器。必填三项配置：serverUrl（飞牛音乐地址，如 https://192.168.1.100:5667/music，或 http://192.168.1.100:5666）、username、password（能访问曲库的飞牛账号），保存时自动登录检查。登录后经 Cookie 会话鉴权。注意：封面接口需要会话头，而应用封面加载不带该头，因此列表不显示封面；无匿名模式——不配置会报“未配置服务器地址”。',
  type:'music',searchTypes:['song','album','artist'],
  userVariables:[
    {key:'serverUrl',name:'服务器地址',hint:'飞牛音乐基址，如 https://192.168.1.100:5667/music（必填）'},
    {key:'username',name:'用户名',hint:'飞牛账号（必填）'},
    {key:'password',name:'密码',hint:'飞牛账号密码（必填）',secret:true}
  ],
  onConfigChanged:function(){
    try{fnApi('GET','/music/api/v1/user/me',{},null);console.log('飞牛音乐连接正常（用户 '+fnCfg().username+'）');}
    catch(e){console.warn('飞牛音乐连接检查失败：'+String(e&&e.message||e));}
  },
  getRecommendCategories:function(){
    return [{id:'tracks',name:'全部曲库'},{id:'albums',name:'专辑'},{id:'artists',name:'歌手'}];
  },
  recommend:function(page,category){
    var p=Math.max(1,Number(page)||1);
    if(category==='albums'){var a=fnApi('GET','/music/api/v1/album/list',{page:p,size:FN_PAGE},null);return {items:[],albums:(a.list||[]).map(fnAlbum),hasMore:(a.list||[]).length>=FN_PAGE};}
    if(category==='artists'){var ar=fnApi('GET','/music/api/v1/artist/list',{page:p,size:FN_PAGE},null);return {items:[],albums:(ar.list||[]).map(fnArtist),hasMore:(ar.list||[]).length>=FN_PAGE};}
    var t=fnApi('GET','/music/api/v1/track/list',{page:p,size:FN_PAGE},null);
    return {items:(t.list||[]).map(fnSong),hasMore:(t.list||[]).length>=FN_PAGE};
  },
  search:function(keyword,page,type){
    var cfg=fnCfg(),p=Math.max(1,Number(page)||1),kw=String(keyword||'');
    if(type==='album'){var a=fnApi('GET','/music/api/v1/search/album',{q:kw,page:p,size:FN_PAGE},null);return {items:[],albums:(a.list||[]).map(fnAlbum),hasMore:(a.list||[]).length>=FN_PAGE};}
    if(type==='artist'){var ar=fnApi('GET','/music/api/v1/search/artist',{q:kw,page:p,size:FN_PAGE},null);return {items:[],albums:(ar.list||[]).map(fnArtist),hasMore:(ar.list||[]).length>=FN_PAGE};}
    var t=fnApi('GET','/music/api/v1/search/track',{q:kw,page:p,size:FN_PAGE},null);
    return {items:(t.list||[]).map(fnSong),hasMore:(t.list||[]).length>=FN_PAGE};
  },
  getAlbumInfo:function(album,page){
    var extra=album&&album.extra||{},p=Math.max(1,Number(page)||1);
    var guid=extra.id;
    if(extra.kind==='artist'){
      var dt=fnApi('GET','/music/api/v1/album/artist-detail/list',{artistGUID:guid,page:p,size:FN_PAGE},null);
      return {album:album,items:(dt.list||[]).map(fnSong),hasMore:(dt.list||[]).length>=FN_PAGE};
    }
    var dd=fnApi('GET','/music/api/v1/track/album-detail/list',{albumGUID:guid,page:p,size:FN_PAGE},null);
    return {album:album,items:(dd.list||[]).map(fnSong),hasMore:(dd.list||[]).length>=FN_PAGE};
  },
  getQualities:function(){return [{id:'server',label:'服务器原始'}];},
  getMediaSource:function(song,qualityId){
    var cfg=fnCfg(),guid=song&&song.id;
    if(!guid)throw new Error('歌曲缺少 id，无法播放');
    var token=fnToken();if(!token)token=fnLogin();
    var path='/music/api/v1/track/stream',query={guid:guid};
    // Fresh authx + Cookie per call; mpv follows this URL with these headers.
    var headers={'User-Agent':'Mozilla/5.0','authx':fnSign(path,'GET',query,''),'Cookie':'music-token='+encodeURIComponent(token)};
    var url=cfg.base+path+'?'+fnQuery(query);
    var fmt=String((song&&song.audioSpec&&(song.audioSpec.format||song.audioSpec.codec))||'').toLowerCase();
    return {url:url,headers:headers,quality:{id:'server',label:fmt?fmt.toUpperCase():'服务器原始'},mime:FN_MIME[fmt]||null,preview:false};
  },
  getLyric:function(song){
    if(!song||!song.id)return null;
    try{var d=fnApi('GET','/music/api/v1/lyric/list',{trackGUID:song.id},null);return fnLyric(d.list,d.preferred);}
    catch(e){console.warn('飞牛歌词获取失败：'+String(e&&e.message||e));return null;}
  }
};
