// LRCLIB lyrics plugin (mmplayer). Unofficial: lrclib.net is a community-maintained lyrics database
// exposed through a public JSON API that is undocumented/unstable and may stop working at any time.
// Use at your own risk; see plugins/README.md. Fully anonymous: no API key, no cookie, UA header only.
var LR_UA='mmplayer/1.2';
function lrHeaders(){return {'User-Agent':LR_UA};}
function lrUrl(params){return Object.keys(params).map(function(k){return encodeURIComponent(k)+'='+encodeURIComponent(String(params[k]));}).join('&');}
function lrParse(body){
  try{return JSON.parse(String(body).replace(/^\uFEFF/,''));}
  catch(e){throw new Error('LRCLIB 返回无法解析的数据');}
}
function lrHasLyrics(v){
  return (typeof v.syncedLyrics==='string'&&v.syncedLyrics.trim().length>0)||(typeof v.plainLyrics==='string'&&v.plainLyrics.trim().length>0);
}
// Map lrclib entries to host candidates; drop entries without any lyrics, synced first, then by
// duration proximity to the playing track. The host re-scores them (title/artist/duration).
function lrCandidates(list,qd){
  var out=[];
  list.forEach(function(v){
    v=v||{};
    if(!lrHasLyrics(v))return;
    var dur=Math.round(Number(v.duration)*1000)||0;
    out.push({cand:{id:String(v.id==null?'':v.id),title:String(v.trackName||v.name||''),artist:String(v.artistName||''),album:String(v.albumName||''),durationMs:dur},s:(typeof v.syncedLyrics==='string'&&v.syncedLyrics.trim().length>0)?0:1,d:(qd>0&&dur>0)?Math.abs(dur-qd):1e9});
  });
  out.sort(function(a,b){return a.s-b.s||a.d-b.d;});
  return out.slice(0,50).map(function(x){return x.cand;});
}
function lrSearch(query){
  query=query||{};
  var title=String(query.title||'').trim(),artist=String(query.artist||'').trim(),keyword=String(query.keyword||'').trim();
  var qd=Number(query.durationMs)||0,params={};
  if(title||artist){params.track_name=title;params.artist_name=artist;if(qd>0)params.duration=Math.round(qd/1000);}
  else params.q=keyword; // no structured metadata: fuzzy full-text search
  var response=http.get('https://lrclib.net/api/search?'+lrUrl(params),lrHeaders());
  if(response.status!==200)throw new Error('LRCLIB 搜索 HTTP '+response.status);
  var list=lrParse(response.body);
  if(!(list instanceof Array))throw new Error('LRCLIB 搜索返回格式异常');
  return lrCandidates(list,qd);
}
function lrGetLyric(id){
  var response=http.get('https://lrclib.net/api/get/'+encodeURIComponent(String(id)),lrHeaders());
  if(response.status===404)throw new Error('LRCLIB 歌词 HTTP 404（id '+id+' 无数据）');
  if(response.status!==200)throw new Error('LRCLIB 歌词 HTTP '+response.status);
  var v=lrParse(response.body);
  if(!v||typeof v!=='object')throw new Error('LRCLIB 歌词返回格式异常');
  if(typeof v.syncedLyrics==='string'&&v.syncedLyrics.trim().length>0)return v.syncedLyrics;
  if(typeof v.plainLyrics==='string'&&v.plainLyrics.trim().length>0)return v.plainLyrics; // plain-only entry (host isLrc may reject)
  return null; // instrumental / no lyrics
}
var plugin={id:'mm.lyrics.lrclib',name:'LRCLIB 歌词',version:'1.0.0',author:'mmplayer',description:'LRCLIB 社区歌词库（lrclib.net）：按歌名+歌手（或关键词）搜歌词，带时间轴 LRC 优先、按 Duration 接近度排序，作为手动匹配/自动查找的候选来源。无配置、无 Cookie，匿名全可用。怪癖：响应偶尔 5–9 秒（Cloudflare 出口），属正常；纯文本无时间轴的条目可能被主机拒绝；纯音乐/无歌词曲目返回空。',type:'lyrics',
  searchLyrics:function(query){return lrSearch(query);},
  getLyricById:function(id){return lrGetLyric(id);}
};