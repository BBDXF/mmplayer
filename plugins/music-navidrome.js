// Unofficial Navidrome / Subsonic self-hosted server plugin (mandatory config: serverUrl + username + password).
// Uses the Subsonic REST API (plus Navidrome's getLyricsBySongId) that may change or stop working at any time.
// Use at your own responsibility; see plugins/README.md.
var ND_VERSION='1.16.1';
function ndCfg(){
  var url=String(env.get('serverUrl')||'').trim().replace(/\/+$/,'');
  var username=String(env.get('username')||'').trim();
  var password=String(env.get('password')||'');
  if(!url||!username||!password)throw new Error('未配置服务器地址：请在插件设置填写 serverUrl / username / password');
  if(!/^https?:\/\//i.test(url))url='http://'+url;
  if(/\/rest$/i.test(url))return {base:url,username:username,password:password};
  return {base:url+'/rest',username:username,password:password};
}
// Navidrome >= 0.65 requires the client id `c` on every authenticated call; older servers ignore it.
function ndQuery(cfg,extra,noFormat){
  var salt=crypto.randomHex(8);
  return 'u='+encodeURIComponent(cfg.username)+'&t='+crypto.md5(cfg.password+salt)+'&s='+salt+'&v='+ND_VERSION+'&c=mmplayer'+(noFormat?'':'&f=json')+(extra?'&'+extra:'');
}
function ndApi(path,params){
  var cfg=ndCfg(),response;
  var r=http.get(cfg.base+'/'+path+'?'+ndQuery(cfg,params||''),{'User-Agent':'Mozilla/5.0'});
  if(r.status!==200){
    var msg='Navidrome HTTP '+r.status;
    try{var failed=JSON.parse(r.body)['subsonic-response'];if(failed&&failed.error)msg='Navidrome '+(failed.error.code!==undefined?failed.error.code:r.status)+'：'+(failed.error.message||msg);}catch(e){}
    throw new Error(msg);
  }
  try{response=JSON.parse(r.body)['subsonic-response'];}catch(e){throw new Error('Navidrome 返回无法解析（'+path+'）');}
  if(!response||typeof response!=='object')throw new Error('Navidrome 返回无法解析（'+path+'）');
  if(response.status!=='ok'){var err=response.error||{};throw new Error('Navidrome '+(err.code!==undefined?err.code:'?')+'：'+(err.message||path+' 请求失败'));}
  return response;
}
function ndSong(cfg,x){
  return {id:String(x.id),title:String(x.title||'未知曲目'),artist:String(x.artist||x.albumArtist||'未知歌手'),album:String(x.album||''),
    artwork:x.coverArt?cfg.base+'/getCoverArt.view?id='+encodeURIComponent(x.coverArt)+'&'+ndQuery(cfg,'',true):'',
    duration:Number(x.duration||0)*1000,track:Number(x.track||0)||0,year:Number(x.year||0)||0,genre:String(x.genre||''),size:Number(x.size||0)||0,
    suffix:String(x.suffix||'').toLowerCase(),extra:{songId:String(x.id),albumId:String(x.albumId||'')}};
}
function ndList(value){return [].concat(value||[]);}
function ndStamp(ms){var m=Math.floor(ms/60000),s=Math.floor(ms/1000)%60,f=ms%1000;return '['+('0'+m).slice(-Math.max(2,String(m).length))+':'+('0'+s).slice(-2)+'.'+('00'+f).slice(-3)+']';}
// One lyric object: {value:"lrc text"} (classic) | {offset, structured|line:[{start?, value}]} (Navidrome lyricsList / OpenSubsonic).
function ndLyricText(lyric){
  if(!lyric||typeof lyric!=='object')return '';
  if(typeof lyric.value==='string')return lyric.value.trim();
  var lines=lyric.line||lyric.structured;
  if(lines&&lines.length){
    var offset=Number(lyric.offset||0),out=[];
    for(var i=0;i<lines.length;i++){
      var ln=lines[i],text=Array.isArray(ln.value)?ln.value.join('\n'):String(ln.value==null?'':ln.value);
      if(ln.start!==undefined&&ln.start!==null&&isFinite(Number(ln.start)))out.push(ndStamp(Math.max(0,Number(ln.start)+offset))+text);else out.push(text);
    }
    return out.join('\n').trim();
  }
  return '';
}
// lyrics: string | lyric object | lyricsList array; never throws, '' when there are no lyrics.
function ndLyricsText(lyrics){
  if(!lyrics)return '';
  if(typeof lyrics==='string')return lyrics.trim();
  if(Array.isArray(lyrics)){
    for(var i=0;i<lyrics.length;i++){var text=ndLyricText(lyrics[i]);if(text)return text;}
    return '';
  }
  return ndLyricText(lyrics);
}
var ND_MIME={mp3:'audio/mpeg',flac:'audio/flac',ogg:'audio/ogg',oga:'audio/ogg',opus:'audio/ogg',m4a:'audio/mp4',aac:'audio/aac',wav:'audio/wav',wma:'audio/x-ms-wma',ape:'audio/x-ape',mpc:'audio/x-musepack',alac:'audio/mp4',aiff:'audio/aiff',dsf:'audio/x-dsf',wv:'audio/x-wavpack'};
var plugin={
  id:'mm.music.navidrome',name:'Navidrome',version:'1.0.0',author:'AndyPlayer',description:'自建 Navidrome / Subsonic 服务器源：搜索歌曲、经 stream.view 播服务器原始文件（不转码）、歌词来自服务器（getLyricsBySongId / getLyrics）。必填三项配置（插件设置表单）：serverUrl（服务器地址，如 http://127.0.0.1:4533）、username、password（Subsonic 账号），保存时自动 ping 检查连接。无匿名模式——不配置会报“未配置服务器地址”。怪癖：播放 URL 带 token 鉴权参数由 mpv 直连；兼容 Navidrome ≥0.65 的客户端 id 要求。',type:'music',searchTypes:['song'],
  userVariables:[
    {key:'serverUrl',name:'服务器地址',hint:'Navidrome / Subsonic 地址，如 http://127.0.0.1:4533（必填）'},
    {key:'username',name:'用户名',hint:'Subsonic 用户名（必填）'},
    {key:'password',name:'密码',hint:'Subsonic 密码（必填）',secret:true}
  ],
  onConfigChanged:function(){
    try{var cfg=ndCfg();ndApi('ping.view','');console.log('Navidrome 连接正常：'+cfg.base+'（用户 '+cfg.username+'）');}
    catch(e){console.warn('Navidrome 连接检查失败：'+String(e&&e.message||e));}
  },
  search:function(keyword,page){
    var cfg=ndCfg(),p=Math.max(1,Number(page)||1),size=50;
    var response=ndApi('search3.view','query='+encodeURIComponent(String(keyword||''))+'&count='+size+'&offset='+((p-1)*size));
    var songs=ndList((response.searchResult3||{}).song),items=[];
    for(var i=0;i<songs.length;i++)items.push(ndSong(cfg,songs[i]));
    return {items:items,hasMore:items.length>=size};
  },
  getQualities:function(){return [{id:'server',label:'服务器原始'}];},
  getMediaSource:function(song,qualityId){
    var cfg=ndCfg(),id=song&&song.id;
    if(!id)throw new Error('歌曲缺少 id，无法播放');
    // Fresh salt/token per call: mpv follows this URL directly and Navidrome accepts token-auth query params.
    var url=cfg.base+'/stream.view?id='+encodeURIComponent(id)+'&'+ndQuery(cfg,'',true);
    var suffix=String((song&&song.suffix)||'').toLowerCase();
    return {url:url,headers:{'User-Agent':'Mozilla/5.0'},quality:{id:'server',label:suffix?suffix.toUpperCase():'服务器原始'},mime:ND_MIME[suffix]||null,preview:false};
  },
  getLyric:function(song){
    var cfg=ndCfg(),text='',last='',attempts=[];
    if(song&&song.id)attempts.push(function(){return ndApi('getLyricsBySongId.view','id='+encodeURIComponent(song.id));});
    if(song&&(song.title||song.artist))attempts.push(function(){return ndApi('getLyrics.view','artist='+encodeURIComponent(String(song.artist||''))+'&title='+encodeURIComponent(String(song.title||'')));});
    for(var i=0;i<attempts.length;i++)try{
      var r=attempts[i]();
      var t=ndLyricsText(r.lyricsList!==undefined&&r.lyricsList!==null?r.lyricsList:r.lyrics);
      if(t){text=t;break;}
    }catch(e){last=String(e&&e.message||e);}
    if(!text&&last)console.warn('Navidrome 歌词获取失败：'+last);
    return text||null;
  }
};