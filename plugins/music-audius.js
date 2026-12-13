// Audius music plugin (decentralized music platform; free public API, anonymous-first: no key, no cookie).
// Uses third-party public APIs that are unstable and may stop working at any time.
// Use at your own responsibility; see plugins/README.md.
// All streams served by the API are full-length MP3 (~320 kbps); there is no preview/trial labelling.
// Lyrics: undocumented /v1/tracks/{id}/lrc first (404 on most tracks today), then LRCLIB as fallback.
// Recommend = trending 热门；流派 chips 取用户自填 genre 自由文本里最常见的值（live 采样验证后硬编码）。
var AUD_API='https://api.audius.co/v1';
var AUD_UA='Mozilla/5.0';
var AUD_LYRIC_UA='mmplayer/1.2'; // LRCLIB asks clients to identify themselves
function audHeaders(){return {'User-Agent':AUD_UA,Referer:'https://audius.co/'};}
function audQS(params){return Object.keys(params).map(function(k){return encodeURIComponent(k)+'='+encodeURIComponent(String(params[k]));}).join('&');}
function audGetJson(path,params){
  var all={app_name:'mmplayer'},key;
  for(key in params)if(Object.prototype.hasOwnProperty.call(params,key))all[key]=params[key];
  var response=http.get(AUD_API+path+'?'+audQS(all),audHeaders());
  if(response.status!==200)throw new Error('Audius '+path+' HTTP '+response.status);
  try{return JSON.parse(String(response.body).replace(/^\uFEFF/,''));}
  catch(e){throw new Error('Audius '+path+' 返回无法解析的数据');}
}
function audArtwork(value){
  if(typeof value==='string')return value;
  if(value&&typeof value==='object')return value['480x480']||value['1000x1000']||value['150x150']||'';
  return '';
}
function audArtist(track){
  var user=track.user||{},artists=track.artists,i,name;
  if(user.name)return String(user.name);
  if(artists instanceof Array){for(i=0;i<artists.length;i++){name=(artists[i]||{}).name;if(name)return String(name);}}
  return '未知歌手';
}
function audSong(track){
  var backlink=track.album_backlink||{};
  return {id:String(track.id||''),title:String(track.title||''),artist:audArtist(track),
    album:String(backlink.playlist_name||backlink.name||''),artwork:audArtwork(track.artwork),
    duration:(Number(track.duration)||0)*1000,
    extra:{genre:String(track.genre||''),playCount:Number(track.play_count||0)}};
}
// 一次列表请求：拉取 → audSong 映射 → id 守卫。search 与 recommend 共用。
// trending 的 track_count 被钳到 100（offset 仍按窗口滑动），裁回页大小即可。
function audList(path,params,limit){
  var value=audGetJson(path,params);
  var list=value.data instanceof Array?value.data:[];
  var items=[];
  list.forEach(function(track){var song=audSong(track);if(song.id)items.push(song);});
  if(items.length>limit)items=items.slice(0,limit);
  return {items:items,hasMore:items.length>=limit}; // the API returns no total count
}
// Pull LRC text out of whatever shape the (undocumented) lrc endpoint returns.
function audLrcText(body){
  var text=String(body||'').replace(/^\uFEFF/,'').trim();
  if(!text)return '';
  if(text.charAt(0)==='{'){
    var value;
    try{value=JSON.parse(text);}catch(e){return '';}
    var data=value&&value.data;
    if(typeof data==='string')return data.trim();
    if(data&&typeof data==='object'){
      if(typeof data.lrc==='string'&&data.lrc.trim())return data.lrc.trim();
      if(typeof data.text==='string'&&data.text.trim())return data.text.trim();
      if(typeof data.lyrics==='string'&&data.lyrics.trim())return data.lyrics.trim();
    }
    if(typeof value.lrc==='string'&&value.lrc.trim())return value.lrc.trim();
    if(typeof value.lyrics==='string'&&value.lyrics.trim())return value.lyrics.trim();
    return '';
  }
  return /^\[/.test(text)?text:''; // raw LRC body must start with a [mm:ss] tag
}
function audApiKey(){return String(env.get('apiKey')||'').trim();}
function audLrcFromLib(song){
  var seconds=Math.round((Number(song.duration)||0)/1000);
  var params={track_name:String(song.title||''),artist_name:String(song.artist||'')};
  if(seconds>0)params.duration=seconds;
  var response=http.get('https://lrclib.net/api/get?'+audQS(params),{'User-Agent':AUD_LYRIC_UA});
  if(response.status===404)return null;
  if(response.status!==200)throw new Error('LRCLIB 歌词 HTTP '+response.status);
  var value;
  try{value=JSON.parse(String(response.body).replace(/^\uFEFF/,''));}catch(e){throw new Error('LRCLIB 歌词返回无法解析');}
  if(!value||typeof value!=='object')return null;
  if(typeof value.syncedLyrics==='string'&&value.syncedLyrics.trim())return value.syncedLyrics.trim();
  if(typeof value.syncedLyric==='string'&&value.syncedLyric.trim())return value.syncedLyric.trim();
  if(typeof value.plainLyrics==='string'&&value.plainLyrics.trim())return value.plainLyrics.trim();
  if(typeof value.plainLyric==='string'&&value.plainLyric.trim())return value.plainLyric.trim();
  return null;
}
// 流派分类：genre 字段是用户自填自由文本（无 genres 列表接口）；取 live 采样中最常见的可辨认流派，
// 逐个在 trending+genre 上验证有结果后硬编码（确定性，分类页打开零额外请求）。
var AUD_GENRES=['Electronic','Hip-Hop/Rap','House','Pop','Rock','Dubstep','Ambient','Jazz','Tech House','Latin','Lo-Fi','Trap','Experimental','R&B/Soul','Deep House','Alternative','Folk','World','Drum & Bass','Techno'];
var plugin={
  id:'mm.music.audius',name:'Audius',version:'1.1.0',author:'mmplayer',description:'Audius 去中心化音乐平台源（欧美独立/电子为主）：推荐（trending 热门曲目）+ 流派分类浏览 + 歌曲搜索，免费曲目即完整 MP3 320K，无试听/完整之分。可选 apiKey：仅个别受限曲目（403）需要，匿名播全部免费曲目时留空；歌词先试 Audius 未文档化 lrc 接口，落空再按歌名+歌手到 LRCLIB 匹配，可能查无。匿名全可用。怪癖：第三方公共接口不太稳定，随时可能整体失效；搜索结果无总数，靠页大小判断还有没有更多。',type:'music',searchTypes:['song'],
  userVariables:[{key:'apiKey',name:'API Key（可选）',hint:'仅个别受限曲目需要；匿名播放全部免费曲目时留空',secret:true}],
  getRecommendCategories:function(){
    try{
      var children=AUD_GENRES.map(function(g){return {id:'aud:genre:'+g,name:g};});
      if(!children.length)return [];
      return [{id:'aud:genres',name:'流派',children:children}];
    }catch(error){console.warn('Audius 流派分类构建失败',String(error));return [];}
  },
  recommend:function(page,categoryId){
    // 空 / 未知分类 = 热门（trending）；aud:genre:<流派> 加 genre 过滤（trending 同样支持，按时间热门排序）。
    var p=Math.max(1,Number(page)||1),limit=30,params={track_count:limit,offset:(p-1)*limit};
    var parts=String(categoryId||'').split(':');
    if(parts[0]==='aud'&&parts[1]==='genre'){
      var genre=parts.slice(2).join(':');
      if(AUD_GENRES.indexOf(genre)>=0)params.genre=genre; // 未知流派回落热门，不传 genre
    }
    return audList('/tracks/trending',params,limit);
  },
  search:function(keyword,page){
    var p=Math.max(1,Number(page)||1),limit=30;
    return audList('/tracks/search',{query:String(keyword||''),limit:limit,offset:(p-1)*limit},limit);
  },
  getQualities:function(){return [{id:'mp3',label:'MP3 320K'}];},
  getMediaSource:function(song){
    var params={app_name:'mmplayer',no_redirect:'true'},key=audApiKey();
    if(key)params.api_key=key;
    var response=http.get(AUD_API+'/tracks/'+encodeURIComponent(String(song.id))+'/stream?'+audQS(params),audHeaders());
    var url=null;
    if(response.status===200){
      var value;
      try{value=JSON.parse(String(response.body).replace(/^\uFEFF/,''));}catch(e){throw new Error('Audius 取流返回无法解析（非 JSON）');}
      var data=value&&value.data;
      if(typeof data==='string'&&data)url=data;
      else if(data&&typeof data==='object'&&typeof data.url==='string'&&data.url)url=data.url;
    }else if(response.status>=300&&response.status<400&&response.headers&&response.headers.location){
      url=String(response.headers.location); // no_redirect unsupported: follow the 302 ourselves
    }
    if(!url){
      if(response.status===403)throw new Error('Audius 该曲目受限（gated/购买内容）：可尝试在插件设置填写 API Key');
      if(response.status===404)throw new Error('Audius 曲目不存在或暂不可用（HTTP 404）');
      throw new Error('Audius 取流失败 HTTP '+response.status);
    }
    return {url:url,headers:audHeaders(),quality:{id:'mp3',label:'MP3 320K'},mime:'audio/mpeg',preview:false};
  },
  getLyric:function(song){
    try{ // undocumented Audius endpoint; 404/empty on most tracks today
      var response=http.get(AUD_API+'/tracks/'+encodeURIComponent(String(song.id))+'/lrc?app_name=mmplayer',audHeaders());
      if(response.status===200){var text=audLrcText(response.body);if(text)return text;}
    }catch(e){console.warn('Audius lrc 不可用',String(e&&e.message||e));}
    return audLrcFromLib(song);
  }
};