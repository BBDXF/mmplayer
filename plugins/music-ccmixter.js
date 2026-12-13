// ccMixter music plugin: CC-licensed remixes/samples/experimental audio.
// Public API (https://ccmixter.org/api/query?f=json), no login, no cookie.
// Many uploads carry FLAC original files; MP3 320K common. License terms vary per track.
// Streams are direct links; the host forwards any mime to the player.
function ccGetJson(params){
  var pairs=Object.keys(params).map(function(k){return encodeURIComponent(k)+'='+encodeURIComponent(String(params[k]));}).join('&');
  var response=http.get('https://ccmixter.org/api/query?'+pairs,{'User-Agent':'Mozilla/5.0'});
  if(response.status!==200)throw new Error('ccMixter HTTP '+response.status);
  var text=String(response.body).replace(/^\uFEFF/,'');
  try{return JSON.parse(text);}catch(e){throw new Error('ccMixter 返回无法解析的数据');}
}
// Pick usable files, prefer FLAC for lossless, then MP3. Returns [{url,ext,size}].
function ccPickFiles(rawFiles){
  var files=[];
  if(!(rawFiles instanceof Array))return files;
  rawFiles.forEach(function(item){
    if(!item||typeof item!=='object')return;
    var url=String(item.download_url||'').trim();
    if(!/^https?:\/\//i.test(url))return;
    var info=item.file_format_info||{}, ext=String(info['default-ext']||item.file_name||'').split('.').pop().toLowerCase();
    if(['mp3','flac','ogg','wav','m4a'].indexOf(ext)<0)return;
    files.push({url:url,ext:ext,size:Number(item.file_rawsize||0)});
  });
  // FLAC first (lossless), then mp3, then anything.
  files.sort(function(a,b){
    function rank(f){if(f.ext==='flac')return 0;if(f.ext==='mp3')return 1;return 2;}
    return rank(a)-rank(b);
  });
  return files;
}
function ccSong(item){
  var files=ccPickFiles(item.files);
  if(!files.length)return null;
  return {id:String(item.upload_id||''),title:String(item.upload_name||'未知曲目'),
    artist:String(item.user_name||'ccMixter'),album:'ccMixter',artwork:'',
    duration:(Number(files[0].duration)||0)*1000,extra:{files:files,page:item.file_page_url||''}};
}
var plugin={
  id:'mm.music.ccmixter',name:'ccMixter',version:'1.0.0',author:'andyplayer',description:'ccMixter 源：CC 授权混音/采样/实验音频，搜索即结果（无在线推荐/分类接口）。很多曲目带 FLAC 直链，其余多为 MP3 320K；许可逐首不同，播放/下载请遵守对应许可条款。匿名全可用，无 Cookie。怪癖：官方查询接口不稳定，随时可能失效。',type:'music',searchTypes:['song'],
  search:function(keyword,page){
    var limit=30,offset=(Math.max(1,Number(page)||1)-1)*limit;
    var payload=ccGetJson({f:'json',search:String(keyword||''),limit:limit+1,offset:offset});
    var list=(payload instanceof Array)?payload:[];
    var items=[];
    for(var i=0;i<list.length&&items.length<limit;i++){var song=ccSong(list[i]);if(song&&song.id)items.push(song);}
    return {items:items,hasMore:list.length>limit};
  },
  getQualities:function(song){
    var files=(song&&song.extra&&song.extra.files)||[];
    var q=[];
    if(files.some(function(f){return f.ext==='flac';}))q.push({id:'flac',label:'无损 FLAC'});
    q.push({id:'mp3',label:'MP3 320K'});
    return q;
  },
  getMediaSource:function(song,qualityId){
    var files=(song&&song.extra&&song.extra.files)||[];
    if(!files.length)throw new Error('ccMixter 这首没有可下载文件');
    var want=String(qualityId||'flac');
    var chosen=files.filter(function(f){return f.ext===want;})[0]||files[0];
    var isFlac=chosen.ext==='flac';
    return {url:chosen.url,headers:{'User-Agent':'Mozilla/5.0',Referer:'https://ccmixter.org/'},
      quality:{id:isFlac?'flac':'mp3',label:isFlac?'无损 FLAC':'MP3 320K'},mime:isFlac?'audio/flac':'audio/mpeg',preview:false};
  }
};
