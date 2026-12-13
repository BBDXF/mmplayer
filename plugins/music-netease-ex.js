// Bundled plugin from andyplayer, netease EX variant: same as netease.js but with a
// GD-studio public mirror pre-step that returns FLAC lossless for anonymous listeners
// before falling back to the official NetEase player API. The mirror is a third-party
// public service; when it fails or is rate-limited we silently fall back to the official path.
// Internal cookie helper; used by built-ins, not an independent importable plugin.
var configTools={mergeCookies:function(base,user){
  var pairs={},order=[];
  [base,user].forEach(function(value){String(value||'').replace(/^Cookie:\s*/i,'').replace(/[\r\n]+/g,';').split(';').forEach(function(raw){
    var part=raw.trim(),at=part.indexOf('=');if(at<=0)return;var key=part.slice(0,at).trim();if(!Object.prototype.hasOwnProperty.call(pairs,key))order.push(key);pairs[key]=part.slice(at+1).trim();
  });});
  return order.map(function(key){return key+'='+pairs[key];}).join('; ');
}};
var NE_HEADERS = {'User-Agent':'Mozilla/5.0',Referer:'https://music.163.com/','Content-Type':'application/x-www-form-urlencoded',Cookie:'os=pc; appver=2.9.7; NMTID=0'};
var GD_HEADERS = {'User-Agent':'Mozilla/5.0',Referer:'https://music.gdstudio.xyz/',Origin:'https://music.gdstudio.xyz','Accept':'application/json, text/plain, */*'};
function neForm(params){return Object.keys(params||{}).map(function(k){return encodeURIComponent(k)+'='+encodeURIComponent(String(params[k]));}).join('&');}
function neHeaders(){var headers={};Object.keys(NE_HEADERS).forEach(function(k){headers[k]=NE_HEADERS[k];});headers.Cookie=configTools.mergeCookies(headers.Cookie,env.get('cookie'));return headers;}
function neApi(path,params,post){
  var headers=neHeaders(),response=post?http.post('https://music.163.com'+path,neForm(params),headers):http.get('https://music.163.com'+path+(params?'?'+neForm(params):''),headers);
  if(response.status!==200)throw new Error('网易云 HTTP '+response.status+'，当前接口不可用或受限制');
  var value=JSON.parse(response.body);if(value.code!==200)throw new Error('网易云 '+value.code+'：'+(value.message||value.msg||'请求失败'));return value;
}
// GD-studio public mirror: returns {url,br,size} for netease lossless without login.
// Returns null on any failure (rate-limit / empty / non-200) so callers fall back.
function neMirrorLossless(songId){
  try{
    var url='https://music-api.gdstudio.xyz/api.php?types=url&source=netease&id='+encodeURIComponent(String(songId))+'&br=999';
    var response=http.get(url,GD_HEADERS);
    if(response.status!==200)return null;
    var value=JSON.parse(response.body);
    var dataUrl=String(value.url||'').trim();
    if(!/^https?:\/\//i.test(dataUrl))return null;
    var br=Number(value.br||0),size=Number(value.size||0);
    var isFlac=(dataUrl.toLowerCase().indexOf('.flac')>=0||br>=900);
    return {url:dataUrl,br:br,size:size,isFlac:isFlac};
  }catch(e){return null;}
}
function neArtist(values){return (values||[]).map(function(a){return a.name||'';}).filter(function(a){return !!a;}).join('/')||'未知歌手';}
function neAlbum(value,kind){return {id:kind+':'+value.id,title:value.name,artist:kind==='album'?neArtist(value.artists||(value.artist?[value.artist]:[])):(value.creator&&value.creator.nickname)||'',artwork:value.picUrl||value.coverImgUrl||'',description:value.description||'',count:Number(value.trackCount||value.size||0),extra:{kind:kind,id:String(value.id)}};}
function neSong(value){
  var album=value.al||value.album||{}, artists=value.ar&&value.ar.length?value.ar:value.artists, mapped={id:String(value.id),title:value.name,artist:neArtist(artists),album:album.name||'',artwork:album.picUrl||'',duration:Number(value.dt||value.duration||0),extra:{fee:value.fee||0,albumId:album.id||null}};
  if(album.id)mapped.albumRef=neAlbum(album,'album');return mapped;
}
function neParseUrl(text){
  var value=String(text||'').trim(), path=value.replace('/#/','/').replace('/#','/'), match;
  if((match=path.match(/(?:^|\/)\b(song|album|playlist)(?:\/|\?[^#]*\bid=)(\d+)/i)))return {kind:match[1].toLowerCase(),id:match[2]};
  throw new Error('请输入网易云 song/album/playlist 完整链接（含 id）');
}
function neLrcParse(text){var out=[];String(text||'').split(/\r?\n/).forEach(function(line){var re=/\[(\d+):(\d{1,2})(?:[.:](\d{1,3}))?\]/g,m,ts=[],end=0;while((m=re.exec(line))){var f=String(m[3]||'');while(f.length<3)f+='0';ts.push(Number(m[1])*60000+Number(m[2])*1000+Number(f));end=re.lastIndex;}var c=line.slice(end).trim();ts.forEach(function(t){out.push({time:t,text:c});});});out.sort(function(a,b){return a.time-b.time;});return out;}
function neStamp(ms){var m=Math.floor(ms/60000),s=Math.floor(ms/1000)%60,f=ms%1000;return '['+('0'+m).slice(-Math.max(2,String(m).length))+':'+('0'+s).slice(-2)+'.'+('00'+f).slice(-3)+']';}
function neLrcMerge(main,tr){var o=neLrcParse(main),t=neLrcParse(tr),used={},lines=[];if(!o.length)return null;o.forEach(function(l){lines.push(neStamp(l.time)+l.text);var n=-1,d=251;t.forEach(function(x,i){var e=Math.abs(x.time-l.time);if(!used[i]&&x.text&&e<d){n=i;d=e;}});if(n>=0){used[n]=true;if(t[n].text!==l.text)lines.push(neStamp(l.time)+t[n].text);}});return lines.join('\n');}
function neLyric(id){var data=neApi('/api/song/lyric',{id:id,lv:1,kv:1,tv:-1},false);return neLrcMerge(data.lrc&&data.lrc.lyric,data.tlyric&&data.tlyric.lyric);}
var NE_LEVELS=[{id:'standard',label:'标准'},{id:'higher',label:'较高'},{id:'exhigh',label:'极高 320K'},{id:'lossless',label:'无损'},{id:'hires',label:'Hi-Res'}];
var neAccountCache=null;
function neAccount(){
  var signature=crypto.md5(env.get('cookie')||'');if(neAccountCache&&neAccountCache.signature===signature&&Date.now()-neAccountCache.time<60000)return neAccountCache.account;
  var data=neApi('/api/nuser/account/get',null,false),account=null;
  if(data.account&&data.account.id&&data.profile)account={uid:data.account.id,name:data.profile.nickname||'网易云用户',avatar:data.profile.avatarUrl||'',vip:Number(data.profile.vipType||0)>0};
  neAccountCache={signature:signature,time:Date.now(),account:account};return account;
}
var plugin={
  id:'mm.music.netease-ex',name:'网易云音乐 (无损镜像)',version:'1.0.0',author:'andyplayer',description:'网易云 EX 版：在官方网易云源（mm.music.netease）基础上，无损/极高优先尝试 GD 音乐台公开镜像拿匿名 FLAC，失败自动回落到官方播放接口（登录后可达会员音质）。搜索/推荐/歌单/专辑/歌词与官方源一致。怪癖：镜像为第三方公开服务，可能限流或失效，此时静默回落到官方路径。',type:'music',searchTypes:['song','album','playlist'],
  userVariables:[{key:'cookie',name:'登录 Cookie',hint:'MUSIC_U=...; __csrf=...',secret:true,multiline:true}],
  login:{type:'webview',url:'https://music.163.com/',cookieDomains:['music.163.com','y.music.163.com']},
  onConfigChanged:function(){neAccountCache=null;},
  getUserInfo:function(){neAccountCache=null;var account=neAccount();return account?{name:account.name,avatar:account.avatar,vip:account.vip}:null;},
  getRecommendCategories:function(){var categories=[{id:'personalized',name:'推荐歌单'},{id:'toplist',name:'排行榜'}];try{if(neAccount())categories=categories.concat([{id:'daily',name:'每日推荐'},{id:'my_playlists',name:'我的歌单'}]);}catch(error){console.warn('登录状态暂不可用',String(error));}return categories;},
  recommend:function(page,category){
    if(category==='daily'||category==='my_playlists'){
      var account=neAccount();if(!account)throw new Error('需要登录，请在插件设置粘贴有效 Cookie');
      if(category==='my_playlists'){var playlists=neApi('/api/user/playlist',{uid:account.uid,limit:100,offset:(page-1)*100},false);return {items:[],albums:(playlists.playlist||[]).map(function(p){return neAlbum(p,'playlist');}),hasMore:!!playlists.more};}
      if(page!==1)return {items:[],hasMore:false};
      var daily;
      try{daily=neApi('/api/v3/discovery/recommend/songs',null,false);}catch(error){console.warn('每日推荐降级 v1',String(error));daily=neApi('/api/v1/discovery/recommend/songs',null,false);}
      return {items:((daily.data&&daily.data.dailySongs)||daily.recommend||[]).map(neSong),hasMore:false};
    }
    if(page!==1)return {items:[],albums:[],hasMore:false};var data=category==='toplist'?neApi('/api/toplist',null,false):neApi('/api/personalized/playlist',{limit:30},false);return {items:[],albums:(data.list||data.result||[]).map(function(p){return neAlbum(p,'playlist');}),hasMore:false};
  },
  search:function(keyword,page,type){
    var kind=type||'song',code=kind==='album'?10:kind==='playlist'?1000:1,data=neApi('/api/cloudsearch/pc',{s:keyword,type:code,limit:30,offset:(page-1)*30},true).result||{};
    var items=kind==='album'?(data.albums||[]).map(function(a){return neAlbum(a,'album');}):kind==='playlist'?(data.playlists||[]).map(function(p){return neAlbum(p,'playlist');}):(data.songs||[]).map(neSong);
    var count=Number(kind==='album'?data.albumCount:kind==='playlist'?data.playlistCount:data.songCount)||0;return {items:items,hasMore:page*30<count};
  },
  getAlbumInfo:function(album,page){
    var extra=album.extra||{}, updated, songs;
    if(extra.kind==='album'){var data=neApi('/api/v1/album/'+encodeURIComponent(extra.id),null,false);updated=neAlbum(data.album,'album');updated.count=(data.songs||[]).length;songs=(data.songs||[]).slice((page-1)*100,page*100).map(neSong);return {album:updated,items:songs,hasMore:page*100<updated.count};}
    var playlist=neApi('/api/v6/playlist/detail',{id:extra.id,n:100000,s:8},true).playlist;if(!playlist)throw new Error('歌单不存在或无法访问');
    updated=neAlbum(playlist,'playlist');var ids=(playlist.trackIds||[]).map(function(track){return String(track.id);});updated.count=ids.length;
    var batch=ids.slice((page-1)*100,page*100);if(!batch.length)return {album:updated,items:[],hasMore:false};
    var hydrated=neApi('/api/v3/song/detail',{c:JSON.stringify(batch.map(function(id){return {id:Number(id)};}))},true).songs||[],byId={};hydrated.forEach(function(song){byId[String(song.id)]=song;});
    songs=batch.map(function(id){return byId[id];}).filter(function(song){return !!song;}).map(neSong);
    return {album:updated,items:songs,hasMore:page*100<ids.length};
  },
  resolveUrl:function(text){
    var value=String(text||'').trim();
    if(/^https?:\/\/163cn\.tv\//i.test(value)){
      for(var i=0;i<5;i++){var response=http.get(value,NE_HEADERS,{followRedirects:false}),location=response.headers.location||response.headers.Location;
        if(!location)break;if(/^https?:\/\//i.test(location))value=location;else if(location.charAt(0)==='/')value=value.match(/^https?:\/\/[^/]+/i)[0]+location;else throw new Error('短链接返回无法识别的跳转地址');
        if(!/^https?:\/\/163cn\.tv\//i.test(value))break;
      }
    }
    var parsed=neParseUrl(value);
    if(parsed.kind==='song'){var songs=neApi('/api/v3/song/detail',{c:JSON.stringify([{id:Number(parsed.id)}])},true).songs||[];if(!songs.length)throw new Error('歌曲不存在');return {kind:'song',song:neSong(songs[0])};}
    return {kind:'album',album:{id:parsed.kind+':'+parsed.id,title:parsed.kind==='album'?'网易云专辑 '+parsed.id:'网易云歌单 '+parsed.id,extra:parsed}};
  },
  getQualities:function(){return NE_LEVELS;},
  getMediaSource:function(song,qualityId){
    // Lossless/hires request and no login cookie: try the public mirror first for anonymous FLAC.
    var mirrorTarget=null;
    if(qualityId==='lossless'||qualityId==='hires'||!qualityId){
      mirrorTarget=neMirrorLossless(song.id);
      if(mirrorTarget&&mirrorTarget.isFlac){
        return {url:mirrorTarget.url,headers:{'User-Agent':'Mozilla/5.0'},quality:{id:'lossless',label:'无损'},mime:'audio/flac',preview:false,provider:'GD 音乐台 · 公开镜像'};
      }
    }
    var level=qualityId||'hires',data=neApi('/api/song/enhance/player/url/v1',{ids:JSON.stringify([Number(song.id)]),level:level,encodeType:'flac'},true).data||[];
    var source=data.filter(function(item){return String(item.id)===String(song.id);})[0];if(!source||source.code!==200||!source.url)throw new Error('网易云：该歌曲无版权或需要登录/会员（code '+(source?source.code:'无数据')+'）');
    var actual=source.level||level,quality=NE_LEVELS.filter(function(q){return q.id===actual;})[0]||{id:actual,label:actual};
    var preview=source.freeTrialInfo!==null&&source.freeTrialInfo!==undefined,trialSeconds=0;if(preview){console.warn('仅试听片段');trialSeconds=Math.round((Number(source.freeTrialInfo.end)||0)-(Number(source.freeTrialInfo.start)||0));quality={id:quality.id,label:'试听'+(trialSeconds>0?' '+trialSeconds+'s':'')};}
    return {url:source.url,headers:{'User-Agent':'Mozilla/5.0',Referer:'https://music.163.com/'},quality:quality,mime:source.type==='flac'?'audio/flac':source.type==='mp3'?'audio/mpeg':source.type==='m4a'?'audio/mp4':null,preview:preview,trial:preview,trialSeconds:trialSeconds};
  },
  getLyric:function(song){return neLyric(song.id);}
};
