// Wikimedia Commons music plugin: public-domain / CC audio (FLAC/OGG/MP3 originals).
// Standard MediaWiki API (commons.wikimedia.org/w/api.php), no login, no cookie.
// Streams are direct upload.wikimedia.org links; host forwards any mime to the player.
function wmGetJson(params){
  var pairs=Object.keys(params).map(function(k){return encodeURIComponent(k)+'='+encodeURIComponent(String(params[k]));}).join('&');
  var response=http.get('https://commons.wikimedia.org/w/api.php?'+pairs,{'User-Agent':'mmplayer/1.0 (andyplayer plugin)'});
  if(response.status!==200)throw new Error('Wikimedia Commons HTTP '+response.status);
  var text=String(response.body).replace(/^\uFEFF/,'');
  try{return JSON.parse(text);}catch(e){throw new Error('Wikimedia Commons 返回无法解析的数据');}
}
function wmExtFromMime(mime){
  var m=String(mime).split(';')[0].trim();
  if(m==='audio/flac')return 'flac';
  if(m==='audio/wav'||m==='audio/wave')return 'wav';
  if(m==='audio/ogg'||m==='application/ogg')return 'ogg';
  if(m==='audio/mpeg')return 'mp3';
  if(m==='audio/mp4')return 'm4a';
  if(m==='audio/x-aiff')return 'aiff';
  return 'ogg';
}
function wmMetaText(meta,key){
  var value=meta&&meta[key]&&meta[key].value;
  return String(value||'');
}
function wmSong(page){
  var info=(page.imageinfo||[{url:''}])[0];
  var url=String(info.url||''), mime=String(info.mime||'');
  if(!/^https?:\/\//i.test(url))return null;
  if(!(mime.indexOf('audio/')===0||mime==='application/ogg'))return null;
  var path=url.replace(/^https?:\/\/[^/]+/,'').split('?')[0];
  var dot=path.lastIndexOf('.');
  var ext=dot>0?path.slice(dot+1).toLowerCase():'';
  if(['flac','wav','ogg','mp3','m4a','aiff'].indexOf(ext)<0)ext=wmExtFromMime(mime);
  var title=String(page.title||'').replace(/^File:/,'').replace(/_/g,' ');
  title=title.replace(/\.[^.]+$/,'');
  var meta=info.extmetadata||{};
  var artist=wmMetaText(meta,'Artist');
  if(artist.indexOf('<')>=0)artist=artist.replace(/<[^>]*>/g,'').trim();
  var license=wmMetaText(meta,'LicenseShortName');
  var qualities=(ext==='flac'||ext==='wav'||ext==='aiff')?['flac','mp3']:(ext==='mp3'?['mp3']:['ogg']);
  return {id:String(page.pageid||''),title:title,artist:artist||'Wikimedia Commons',album:'Wikimedia Commons',
    artwork:'',duration:(Number(info.duration||0)||0)*1000,
    extra:{url:url,mime:mime,ext:ext,license:license,page:'https://commons.wikimedia.org/?curid='+String(page.pageid||'')}};
}
var plugin={
  id:'mm.music.wikimedia',name:'Wikimedia Commons',version:'1.0.0',author:'andyplayer',description:'维基共享资源源：公有领域 / CC 授权音频，含 FLAC/OGG 原文件，全部直链。按“filetype:audio 关键词”检索音频文件，无在线推荐/分类。匿名全可用，无 Cookie。许可逐文件不同，播放/下载请遵守对应许可。怪癖：英文标题为主，中文检索需用对应外文关键词。',type:'music',searchTypes:['song'],
  search:function(keyword,page){
    var limit=30,offset=(Math.max(1,Number(page)||1)-1)*limit;
    var kw=String(keyword||'').trim();if(!kw)return {items:[],hasMore:false};
    var payload=wmGetJson({action:'query',format:'json',generator:'search',gsrsearch:'filetype:audio '+kw,
      gsrnamespace:'6',gsroffset:String(offset),gsrlimit:String(limit),prop:'imageinfo',
      iiprop:'url|size|mime|extmetadata|dimensions',iiextmetadatafilter:'Artist|LicenseShortName'});
    var pages=payload&&payload.query&&payload.query.pages||{};
    var list=[];
    for(var key in pages){if(Object.prototype.hasOwnProperty.call(pages,key))list.push(pages[key]);}
    list.sort(function(a,b){return Number(a.index||999)-Number(b.index||999);});
    var items=[];
    for(var i=0;i<list.length&&items.length<limit;i++){var song=wmSong(list[i]);if(song&&song.id)items.push(song);}
    return {items:items,hasMore:!!(payload&&payload.continue)};
  },
  getQualities:function(song){
    var ext=(song&&song.extra&&song.extra.ext)||'ogg';
    if(ext==='flac'||ext==='wav'||ext==='aiff')return [{id:'flac',label:'无损原文件'},{id:'mp3',label:'MP3'}];
    if(ext==='mp3')return [{id:'mp3',label:'MP3'}];
    return [{id:'ogg',label:'OGG'}];
  },
  getMediaSource:function(song,qualityId){
    var url=(song&&song.extra&&song.extra.url)||'';
    if(!/^https?:\/\//i.test(url))throw new Error('Wikimedia Commons 没有可用直链');
    var ext=(song&&song.extra&&song.extra.ext)||'ogg';
    var mime=ext==='flac'?'audio/flac':ext==='wav'?'audio/wav':ext==='mp3'?'audio/mpeg':'audio/ogg';
    var label=ext==='flac'?'无损原文件':ext==='wav'?'WAV':ext==='mp3'?'MP3':'OGG';
    return {url:url,headers:{'User-Agent':'mmplayer/1.0'},quality:{id:ext,label:label},mime:mime,preview:false};
  }
};
