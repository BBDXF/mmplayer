// Internet Archive music plugin: public-domain / independent-label / live recordings, often FLAC.
// Search is item-level (a single track or a whole album/live set); we fetch each item's
// file list and expand it into tracks with the best-quality file per track. Direct public files.
function iaGetJson(url,params){
  var pairs=Object.keys(params).map(function(k){var v=params[k];return encodeURIComponent(k)+'='+encodeURIComponent(v instanceof Array?v.join('|'):String(v));}).join('&');
  var response=http.get(url+(pairs?'?'+pairs:''),{'User-Agent':'mmplayer/1.0 (andyplayer plugin)'});
  if(response.status!==200)throw new Error('Internet Archive HTTP '+response.status);
  var text=String(response.body).replace(/^\uFEFF/,'');
  try{return JSON.parse(text);}catch(e){throw new Error('Internet Archive 返回无法解析的数据');}
}
var iaFormatRank={flac:0,'vbr mp3':1,mp3:2,'128kbps mp3':3,'ogg vorbis':4,aiff:5};
var iaSkipHints=['spectrogram','__ia_thumb'];
var iaSkipSuffixes=['_sample','-sample','_preview','.sample'];
function iaNormalizeFiles(files){
  var best={};
  for(var i=0;i<(files||[]).length;i++){
    var raw=files[i];if(!raw||typeof raw!=='object')continue;
    var name=String(raw.name||''),fmt=String(raw.format||'').trim().toLowerCase();
    if(!name||!(fmt in iaFormatRank)||fmt==='64kbps mp3')continue;
    var low=name.toLowerCase(),skip=false;
    for(var h=0;h<iaSkipHints.length;h++)if(low.indexOf(iaSkipHints[h])>=0){skip=true;break;}
    if(skip)continue;
    var stemLow=low.replace(/\.[^.]*$/,'');
    for(var s=0;s<iaSkipSuffixes.length;s++)if(stemLow.length>iaSkipSuffixes[s].length&&stemLow.slice(-iaSkipSuffixes[s].length)===iaSkipSuffixes[s]){skip=true;break;}
    if(skip)continue;
    var dot=name.lastIndexOf('.'),ext=dot>0?name.slice(dot+1).toLowerCase():'mp3';
    if(ext!=='flac'&&ext!=='wav'&&ext!=='aiff'&&ext!=='mp3'&&ext!=='ogg')continue;
    var stem=name.replace(/\.[^.]*$/,'');
    var size=Number(raw.size||0),lenRaw=String(raw.length||'').trim();
    var dur=iaParseClock(lenRaw);
    var bitrate=dur>0?Math.round(size*8/dur/1000):0;
    var item={name:name,stem:stem,ext:ext,fmt:fmt,rank:iaFormatRank[fmt],size:size,duration:dur,bitrate:bitrate,title:String(raw.title||'')};
    var cur=best[stem];
    if(!cur||item.rank<cur.rank)best[stem]=item;
  }
  var out=[];for(var key in best){if(Object.prototype.hasOwnProperty.call(best,key))out.push(best[key]);}
  out.sort(function(a,b){return a.name<b.name?-1:a.name>b.name?1:0;});
  return out;
}
function iaParseClock(text){
  var m=/(\d+):([0-5]\d)/.exec(String(text||'').trim());
  if(!m)return 0;return Number(m[1])*60+Number(m[2]);
}
function iaBuildTracks(identifier,title,creator,files,limit){
  var tracks=[],single=files.length===1;
  for(var i=0;i<files.length&&tracks.length<limit;i++){
    var item=files[i];
    var ftitle=String(item.title||'').replace(/_/g,' ');
    var name=single?title:(title?(title+' · '+ftitle):ftitle);
    var isFlac=(item.ext==='flac'||item.ext==='wav'||item.ext==='aiff');
    var quality=isFlac?'flac':(item.bitrate>=256?'320k':(item.bitrate>=160?'192k':'128k'));
    tracks.push({id:identifier+'/'+item.name,title:name,artist:creator||'Internet Archive',album:title,
      artwork:'https://archive.org/services/img/'+encodeURIComponent(identifier),duration:item.duration*1000,
      extra:{identifier:identifier,file:item.name,size:item.size,quality:quality,bitrate:item.bitrate}});
  }
  return tracks;
}
function iaCreator(value){
  if(value instanceof Array)return value.map(function(n){return String(n||'').trim();}).filter(function(n){return !!n;}).join(' / ');
  return String(value||'').trim();
}
function iaEscapeLucene(kw){
  var out='',sp=/[+\-&|!(){}\[\]^"~*?:\\\/]/;
  kw=String(kw||'').trim();if(!kw)return 'music';
  for(var i=0;i<kw.length;i++){var c=kw.charAt(i);out+=sp.test(c)?('\\'+c):c;}
  return out||'music';
}
var plugin={
  id:'mm.music.internetarchive',name:'Internet Archive',version:'1.0.0',author:'andyplayer',description:'互联网档案馆源：公有版权 / 独立厂牌 / 现场录音，常有 FLAC 原文件，全部公开直链。按“标题含关键词的音频条目”检索，再把条目文件清单展开成单曲。需能访问 archive.org；匿名全可用。无在线推荐/分类。怪癖：条目级检索，一个条目可能是一整场演唱会；搜索结果标题多为英文。',type:'music',searchTypes:['song'],
  search:function(keyword,page){
    var kw=iaEscapeLucene(keyword);var limit=20,offset=(Math.max(1,Number(page)||1)-1)*limit;
    var query='title:('+kw+') AND mediatype:(audio) AND collection:(netlabels OR audio_music OR 78rpm OR etree OR opensource_audio)';
    var payload=iaGetJson('https://archive.org/advancedsearch.php',{q:query,rows:String(limit),page:String(offset/limit+1),output:'json'});
    var docs=(payload&&payload.response&&payload.response.docs)||[];
    if(!docs.length)return {items:[],hasMore:false};
    var items=[];
    for(var i=0;i<docs.length&&items.length<limit;i++){
      var doc=docs[i],id=String(doc.identifier||'');
      if(!id)continue;
      var meta;
      try{meta=iaGetJson('https://archive.org/metadata/'+encodeURIComponent(id),{});}catch(e){continue;}
      var files=iaNormalizeFiles(meta&&meta.files||[]);
      if(!files.length)continue;
      var title=String(meta.metadata&&meta.metadata.title||doc.title||'未知条目');
      var creator=iaCreator(meta.metadata&&meta.metadata.creator||doc.creator);
      var per=Math.max(1,Math.ceil(limit/8));
      items=items.concat(iaBuildTracks(id,title,creator,files,per));
    }
    return {items:items,hasMore:docs.length>=limit};
  },
  getQualities:function(){return [{id:'flac',label:'无损'},{id:'320k',label:'320K'},{id:'128k',label:'128K'}];},
  getMediaSource:function(song){
    var id=(song&&song.extra&&song.extra.identifier)||'',name=(song&&song.extra&&song.extra.file)||'';
    if(!id||!name)throw new Error('Internet Archive 缺少文件信息');
    var url='https://archive.org/download/'+encodeURIComponent(id)+'/'+encodeURIComponent(name);
    var dot=name.lastIndexOf('.'),ext=dot>0?name.slice(dot+1).toLowerCase():'mp3';
    var isFlac=(ext==='flac'||ext==='wav'||ext==='aiff');
    var mime=isFlac?'audio/flac':(ext==='ogg'?'audio/ogg':ext==='wav'?'audio/wav':'audio/mpeg');
    return {url:url,headers:{'User-Agent':'mmplayer/1.0'},quality:{id:isFlac?'flac':'mp3',label:isFlac?'无损':ext==='ogg'?'OGG':'MP3'},mime:mime,preview:false};
  }
};
