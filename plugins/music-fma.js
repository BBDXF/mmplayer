// Free Music Archive (FMA) music plugin: CC-licensed free music, mostly 320K MP3.
// The search page embeds each row as data-track-info='{...json...}'. The real audio
// fileUrl lives on the track page, so it is resolved at getMediaSource time.
// License terms vary per track; please honor the license stated on the track page.
function fmaStripHtml(text){return String(text||'').replace(/<[^>]*>/g,'').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").trim();}
function fmaUnescapeSingle(s){
  // The site single-quotes the JSON; unescape backslash-escaped chars.
  return s.replace(/\\(['"\\/bfnrt])/g,'$1').replace(/\\u([0-9a-fA-F]{4})/g,function(m,h){return String.fromCharCode(parseInt(h,16));});
}
function fmaInfoBlocks(markup){
  var blocks=[],re=/data-track-info='((?:[^'\\]|\\.)*)'/g,m;
  while((m=re.exec(markup||''))){blocks.push(m[1]);}
  return blocks;
}
function fmaJsonItem(block){
  try{return JSON.parse(fmaUnescapeSingle(block));}catch(e){return null;}
}
function fmaParseClock(text){
  var m=/\(?(\d{1,2}):([0-5]\d)\)?/.exec(String(text||''));
  if(!m)return 0;return (Number(m[1])*60+Number(m[2]))*1000;
}
function fmaSong(item){
  var id=String(item&&item.id||''),url=String(item&&item.url||'');
  if(!id||!/^https?:\/\//i.test(url))return null;
  return {id:id,title:fmaStripHtml(item.title||'未知曲目'),artist:fmaStripHtml(item.artistName||'Free Music Archive'),
    album:'',artwork:'',duration:0,extra:{page:url}};
}
function fmaFindFileUrl(markup){
  // Find the JSON block carrying fileUrl; prefer matching by nothing (single track page) then first.
  var blocks=fmaInfoBlocks(markup),best='';
  for(var i=0;i<blocks.length;i++){
    var item=fmaJsonItem(blocks[i]);
    if(!item)continue;
    var url=String(item.fileUrl||'');
    if(/^https?:\/\//i.test(url)){best=url;break;}
  }
  return best;
}
var plugin={
  id:'mm.music.fma',name:'Free Music Archive',version:'1.0.0',author:'andyplayer',description:'Free Music Archive（自由音乐档案）源：CC 授权免费音乐，多为 320K，部分曲目有 FLAC 原文件。许可逐首不同，播放/下载请先核对曲目页许可。匿名全可用，无 Cookie。无在线推荐/分类。怪癖：站点靠页面内联 JSON 供数，依赖页面结构，随时可能失效。',type:'music',searchTypes:['song'],
  search:function(keyword,page){
    var kw=String(keyword||'').trim();if(!kw)return {items:[],hasMore:false};
    var offset=(Math.max(1,Number(page)||1)-1)*30;
    var response=http.get('https://freemusicarchive.org/search?quicksearch='+encodeURIComponent(kw)+'&pageSize=30&page='+String(offset/30+1),{'User-Agent':'Mozilla/5.0',Referer:'https://freemusicarchive.org/'});
    if(response.status!==200&&response.status!==302)throw new Error('Free Music Archive HTTP '+response.status);
    var blocks=fmaInfoBlocks(response.body);
    var items=[];
    for(var i=0;i<blocks.length&&items.length<30;i++){var song=fmaSong(fmaJsonItem(blocks[i]));if(song)items.push(song);}
    return {items:items,hasMore:blocks.length>=30};
  },
  getQualities:function(){return [{id:'mp3',label:'MP3 320K'},{id:'flac',label:'无损 FLAC'}];},
  getMediaSource:function(song){
    var page=(song&&song.extra&&song.extra.page)||'';
    if(!/^https?:\/\//i.test(page))throw new Error('Free Music Archive 缺少曲目页地址');
    var response=http.get(page,{'User-Agent':'Mozilla/5.0',Referer:'https://freemusicarchive.org/'});
    if(response.status!==200)throw new Error('Free Music Archive 曲目页 HTTP '+response.status);
    var url=fmaFindFileUrl(response.body);
    if(!url)throw new Error('Free Music Archive 这首没有公开下载文件');
    var path=url.replace(/^https?:\/\/[^/]+/,'').split('?')[0];
    var dot=path.lastIndexOf('.'),ext=dot>0?path.slice(dot+1).toLowerCase():'mp3';
    if(ext!=='flac'&&ext!=='mp3'&&ext!=='ogg')ext=ext==='wav'?'wav':'mp3';
    var isFlac=ext==='flac';
    return {url:url,headers:{'User-Agent':'Mozilla/5.0',Referer:'https://freemusicarchive.org/'},
      quality:{id:isFlac?'flac':'mp3',label:isFlac?'无损 FLAC':'MP3 320K'},mime:isFlac?'audio/flac':(ext==='ogg'?'audio/ogg':'audio/mpeg'),preview:false};
  }
};
