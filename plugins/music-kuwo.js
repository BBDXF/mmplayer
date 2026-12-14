// Unofficial 酷我音乐 plugin (anonymous-first; optional cookie only forwarded in headers).
// Uses third-party public APIs that are unstable and may stop working at any time.
// Use at your own responsibility; see plugins/README.md.
var configTools={mergeCookies:function(base,user){
  var pairs={},order=[];
  [base,user].forEach(function(value){String(value||'').replace(/^Cookie:\s*/i,'').replace(/[\r\n]+/g,';').split(';').forEach(function(raw){
    var part=raw.trim(),at=part.indexOf('=');if(at<=0)return;var key=part.slice(0,at).trim();if(!Object.prototype.hasOwnProperty.call(pairs,key))order.push(key);pairs[key]=part.slice(at+1).trim();
  });});
  return order.map(function(key){return key+'='+pairs[key];}).join('; ');
}};
// Shared ES5 parsing helpers injected by AndyPlayer before each plugin; no network at initialization.
// Candidate matching/scoring is done by the host (LyricMatcher.kt), not here.
var lyricTools = (function() {
  function entities(value) {
    var text=String(value||''), named={amp:'&',quot:'"',apos:"'",lt:'<',gt:'>',nbsp:' '};
    for(var pass=0;pass<2;pass++)text=text.replace(/&(#x[0-9a-f]+|#\d+|amp|quot|apos|lt|gt|nbsp);/gi,function(all,key){
      if(key.charAt(0)==='#'){var n=key.charAt(1).toLowerCase()==='x'?parseInt(key.slice(2),16):parseInt(key.slice(1),10);if(!isFinite(n)||n<0||n>1114111)return all;if(n<=65535)return String.fromCharCode(n);n-=65536;return String.fromCharCode(55296+(n>>10),56320+(n&1023));}
      return named[key.toLowerCase()];
    });
    return text;
  }
  function parseJson(value) {
    var text=String(value||'').replace(/^\uFEFF/,'').trim();
    if(text.charAt(0)!=='{'&&text.charAt(0)!=='['){var match=text.match(/^[\w.$]+\s*\(\s*([\s\S]*)\s*\)\s*;?$/);if(!match)throw new Error('非 JSON/JSONP 响应');text=match[1];}
    return JSON.parse(text);
  }
  function stamp(ms) {
    ms=Math.max(0,Math.round(ms));var minutes=Math.floor(ms/60000),seconds=Math.floor(ms/1000)%60,fraction=ms%1000;
    return '['+('0'+minutes).slice(-Math.max(2,String(minutes).length))+':'+('0'+seconds).slice(-2)+'.'+('00'+fraction).slice(-3)+']';
  }
  function parseLrc(text) {
    var offset=0, all=String(text||''), offsetRe=/\[offset:([+-]?\d+)\]/gi, offsetMatch;
    while((offsetMatch=offsetRe.exec(all)))offset=Number(offsetMatch[1]);
    var records=[];
    all.split(/\r?\n/).forEach(function(line){
      var re=/\[(\d+):(\d{1,2})(?:[.:](\d{1,3}))?\]/g, match, times=[],end=0;
      while((match=re.exec(line))){if(Number(match[2])>=60)continue;var fraction=String(match[3]||'');while(fraction.length<3)fraction+='0';times.push(Math.max(0,Number(match[1])*60000+Number(match[2])*1000+Number(fraction)+offset));end=re.lastIndex;}
      var content=line.slice(end).trim();times.forEach(function(time){records.push({time:time,text:content});});
    });
    return records.sort(function(a,b){return a.time-b.time;});
  }
  function merge(main,translation) {
    var originals=parseLrc(entities(main)), translated=parseLrc(entities(translation));
    if(!originals.length)return null;
    var used={}, lines=[];
    originals.forEach(function(line){
      lines.push(stamp(line.time)+line.text);
      var nearest=-1,diff=251;
      translated.forEach(function(t,index){var delta=Math.abs(t.time-line.time);if(!used[index]&&t.text&&delta<diff){nearest=index;diff=delta;}});
      if(nearest>=0){used[nearest]=true;if(translated[nearest].text!==line.text)lines.push(stamp(line.time)+translated[nearest].text);}
    });
    return lines.join('\n');
  }
  function pseudoJson(value) {
    var text=String(value||'').trim(), output='',i=0;
    while(i<text.length){
      var quote=text.charAt(i);
      if(quote==='\''||quote==='"'){
        i++;var str='',closed=false;
        while(i<text.length){var c=text.charAt(i++);if(c===quote){closed=true;break;}if(c==='\\'){
          if(i>=text.length)throw new Error('不完整的转义');var escaped=text.charAt(i++), map={n:'\n',r:'\r',t:'\t',b:'\b',f:'\f'};
          if(escaped==='u'){var hex=text.slice(i,i+4);if(!/^[0-9a-f]{4}$/i.test(hex))throw new Error('无效 Unicode 转义');str+=String.fromCharCode(parseInt(hex,16));i+=4;}else str+=Object.prototype.hasOwnProperty.call(map,escaped)?map[escaped]:escaped;
        }else str+=c;}
        if(!closed)throw new Error('不完整的字符串');output+=JSON.stringify(str);
      }else {
        var bare=text.slice(i).match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:/);
        if(bare){output+=JSON.stringify(bare[1])+':';i+=bare[0].length;}else {output+=quote;i++;}
      }
    }
    return JSON.parse(output);
  }
  function kuwoLrc(list) {
    return (list||[]).map(function(line){var seconds=Number(line.time);if(!isFinite(seconds)||seconds<0)return '';return entities(line.lineLyric||line.line_lyric||line.text||'').split(/\r?\n/).map(function(part){return stamp(seconds*1000)+part;}).join('\n');}).filter(function(line){return !!line;}).join('\n');
  }
  return {entities:entities,parseJson:parseJson,pseudoJson:pseudoJson,stamp:stamp,parseLrc:parseLrc,merge:merge,kuwoLrc:kuwoLrc};
})();
var KW_UA='Mozilla/5.0';
function kwHeaders(){var h={'User-Agent':KW_UA,Referer:'https://www.kuwo.cn/'},c=String(env.get('cookie')||'').replace(/^Cookie:\s*/i,'').replace(/[\r\n]+/g,'; ').trim();if(c)h.Cookie=configTools.mergeCookies('',c);return h;}
function kwGet(url,label){var r=http.get(url,kwHeaders());if(r.status!==200)throw new Error(label+' HTTP '+r.status);return r.body;}
function kwSong(s){
  var id=String(s.DC_TARGETID||s.MUSICRID||'').replace(/^MUSIC_/,''),pic=String(s.web_albumpic_short||'');
  return {id:id,title:lyricTools.entities(s.SONGNAME||s.NAME||''),artist:lyricTools.entities(s.ARTIST||'').replace(/&/g,'/')||'未知歌手',album:lyricTools.entities(s.ALBUM||''),
    artwork:pic?'https://img4.kuwo.cn/star/albumcover/'+pic.replace(/^\d+\//,'300/'):'',duration:Number(s.DURATION||0)*1000,extra:{pay:s.PAY||'',albumId:s.ALBUMID||''}};
}
var KW_QUALITIES=[{id:'flac',label:'无损 FLAC',br:'2000kflac'},{id:'320k',label:'极高 320K',br:'320kmp3'},{id:'192k',label:'较高 192K OGG',br:'192kogg'},{id:'128k',label:'标准 128K',br:'128kmp3'}];
function kwMobi(id,br){
  var body=kwGet('http://nmobi.kuwo.cn/mobi.s?f=web&source=kwplayercar_ar_6.0.0.9_B_jiakong_vh.apk&type=convert_url_with_sign&br='+br+'&rid='+encodeURIComponent(id),'酷我取链');
  var v=JSON.parse(body);if(Number(v.code)!==200)throw new Error('酷我取链 '+v.code+'：'+(v.msg||'失败'));
  var d=v.data||{};if(!d.url)throw new Error('酷我未返回播放地址（无版权或需要VIP）');return d;
}
function kwAnti(id){
  var v=JSON.parse(kwGet('https://antiserver.kuwo.cn/anti.s?type=convert_url3&rid='+encodeURIComponent(id)+'&format=mp3','酷我取链'));
  if(Number(v.code)!==200)throw new Error('酷我取链 '+v.code+'：'+(v.msg||'失败'));if(!v.url)throw new Error('酷我未返回播放地址（无版权或需要VIP）');
  return {url:v.url,bitrate:128,format:'mp3',type:0,duration:0};
}
function kwLyric(id){
  var urls=['https://m.kuwo.cn/newh5/singles/songinfoandlrc?musicId=','https://kuwo.cn/openapi/v1/www/lyric/getlyric?musicId=','https://www.kuwo.cn/openapi/v1/www/lyric/getlyric?musicId='],last='';
  for(var i=0;i<urls.length;i++)try{
    var value=lyricTools.parseJson(kwGet(urls[i]+encodeURIComponent(id),'酷我歌词')),code=value.code===undefined?value.status:value.code;
    if(Number(code)!==200)throw new Error('接口状态 '+code);
    var data=value.data||{},text=typeof data.lyric==='string'?lyricTools.entities(data.lyric):lyricTools.kuwoLrc(data.lrclist||[]);
    if(lyricTools.parseLrc(text).length)return text;
    if(data.lrclist&&data.lrclist.length===0)return null;
    throw new Error('没有可识别的歌词数据');
  }catch(error){last=String(error);}
  throw new Error('酷我歌词当前接口不可用：'+last);
}
// 榜单推荐：目录接口免登录免加密，歌曲列表来自 bang/content 页面 data-music 内嵌 JSON。
function kwBangList(){
  var body=kwGet('https://wapi.kuwo.cn/api/pc/bang/list','酷我榜单目录'),value;
  try{value=JSON.parse(body);}catch(e){throw new Error('酷我榜单目录返回无法解析：'+e);}
  return value&&value.child?value.child:[];
}
function kwBangSong(dm){
  var id=String(dm.id||'').replace(/^MUSIC_/,''),name=lyricTools.entities(dm.name||''),artist=lyricTools.entities(dm.artist||'').replace(/&/g,'/')||'未知歌手';
  return {id:id,title:name,artist:artist,album:lyricTools.entities(dm.album||''),artwork:'',duration:Number(dm.song_duration||dm.duration||0)*1000,extra:{pay:dm.pay||''}};
}
var plugin={
  id:'mm.music.kuwo',name:'酷我音乐',version:'1.2.0',author:'AndyPlayer',description:'酷我音乐源：歌曲搜索，经车机接口按音质取链（无损 FLAC/320K/192K OGG/128K），歌词内置；推荐为榜单（官方/特色/场景/语言/全球排行榜），免登录免加密。可选 Cookie：在插件设置粘贴即可，可留空，仅转发到请求头。匿名不配置时一般能拿 128K–320K 完整播放（nmobi 车机接口），取链失败时降级 antiserver 128K。怪癖：周杰伦主专辑部分歌曲匿名只返回约 11 秒提示音，插件识别时长≤15 秒后报可读错误而不播提示音；无版权或需 VIP 的曲原样报错。',type:'music',
  userVariables:[{key:'cookie',name:'登录 Cookie（可选）',hint:'可留空；仅转发到请求头',secret:true,multiline:true}],
  search:function(keyword,page){
    var p=Math.max(1,Number(page)||1),body=kwGet('https://search.kuwo.cn/r.s?client=kt&all='+encodeURIComponent(keyword)+'&pn='+(p-1)+'&rn=20&vipver=1&newver=1&ft=music&cluster=0&strategy=2012&encoding=utf8&rformat=json&mobi=1','酷我搜索'),data;
    try{data=lyricTools.pseudoJson(body);}catch(e){throw new Error('酷我搜索返回无法解析：'+e);}
    var items=(data.abslist||[]).map(kwSong).filter(function(s){return !!s.id;}),total=Number(data.TOTAL)||0;
    return {items:items,hasMore:total?p*20<total:items.length>=20};
  },
  getRecommendCategories:function(){
    var groups=[];
    try{
      var list=kwBangList();
      (list||[]).forEach(function(group){
        var children=(group.child||[]).filter(function(b){return b.sourceid&&b.name;}).map(function(b){return {id:String(b.sourceid),name:lyricTools.entities(b.name)};});
        if(children.length)groups.push({id:'kw:'+group.id,name:lyricTools.entities(group.name||'榜单'),children:children});
      });
    }catch(error){console.warn('酷我榜单目录构建失败',String(error));}
    return groups;
  },
  recommend:function(page,categoryId){
    var sid=String(categoryId||'').replace(/^kw:/,'');
    if(!/^\d+$/.test(sid))throw new Error('酷我推荐需要榜单 id（getRecommendCategories 提供）');
    // 榜单歌曲：旧页面接口 www.kuwo.cn/bang/content 已失效（返回 500 错误页），改用 kbangserver 榜单服务。
    var p=Math.max(1,Number(page)||1),body=kwGet('http://kbangserver.kuwo.cn/ksong.s?from=pc&version=808&format=json&type=bang&data=content&id='+encodeURIComponent(sid)+'&pn='+p+'&rn=30','酷我榜单'),value;
    try{value=JSON.parse(body);}catch(e){throw new Error('酷我榜单返回无法解析：'+e);}
    var items=(value.musiclist||[]).map(kwBangSong).filter(function(s){return !!s.id;});
    return {items:items,hasMore:p*30<Number(value.num||items.length)};
  },
  getQualities:function(){return KW_QUALITIES.map(function(q){return {id:q.id,label:q.label};});},
  getMediaSource:function(song,qualityId){
    var start=0,i,tries=[],errors=[],got=null;
    for(i=0;i<KW_QUALITIES.length;i++)if(KW_QUALITIES[i].id===qualityId)start=i;
    tries=KW_QUALITIES.slice(start);
    for(i=0;i<tries.length&&!got;i++)try{
      var d=kwMobi(song.id,tries[i].br);
      if(Number(d.type)!==0||(Number(d.duration)>0&&Number(d.duration)<=15&&song.duration>30000)){errors.push('仅返回提示音/试听片段');break;}
      got=d;
    }catch(e){errors.push(String(e));break;}
    if(!got&&!errors.length)errors.push('无可用音质');
    if(!got&&errors[0].indexOf('提示音')<0)try{got=kwAnti(song.id);errors=[];}catch(e2){errors.push(String(e2));}
    if(!got)throw new Error('酷我无法播放：'+errors.join('；')+'（可能无版权或需要VIP）');
    var fmt=String(got.format||'mp3'),label=fmt==='flac'?'无损 FLAC':got.bitrate+'K '+fmt.toUpperCase();
    return {url:String(got.url),headers:{'User-Agent':KW_UA,Referer:'https://www.kuwo.cn/'},quality:{id:fmt==='flac'?'flac':got.bitrate+'k',label:label},
      mime:fmt==='flac'?'audio/flac':fmt==='ogg'?'audio/ogg':fmt==='aac'?'audio/mp4':'audio/mpeg',preview:false};
  },
  getLyric:function(song){return kwLyric(song.id);}
};
