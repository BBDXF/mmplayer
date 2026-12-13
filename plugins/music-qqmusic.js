// QQ音乐 music plugin (anonymous-first; optional cookie unlocks VIP / higher quality).
// Uses unofficial third-party APIs that are unstable and may stop working at any time.
// Use at your own responsibility; see plugins/README.md.
var QQ_COOKIE='pgv_pvi=22038528; pgv_si=s3156287488; pgv_pvid=5535248600; yplayer_open=1; ts_last=y.qq.com/portal/player.html; ts_uid=4847550686; yq_index=0; qqmusic_fromtag=66; player_exist=1';
var QQ_UA='QQ%E9%9F%B3%E4%B9%90/54409 CFNetwork/901.1 Darwin/17.6.0 (x86_64)';
var QQ_TIERS=[
  {id:'flac',label:'无损 FLAC',prefix:'F000',ext:'.flac',size:'size_flac',mime:'audio/flac'},
  {id:'320',label:'极高 320K',prefix:'M800',ext:'.mp3',size:'size_320mp3',mime:'audio/mpeg'},
  {id:'192',label:'较高 AAC 192K',prefix:'C600',ext:'.m4a',size:'size_192aac',mime:'audio/mp4'},
  {id:'128',label:'标准 128K',prefix:'M500',ext:'.mp3',size:'size_128mp3',mime:'audio/mpeg'},
  {id:'96',label:'流畅 AAC 96K',prefix:'C400',ext:'.m4a',size:'size_96aac',mime:'audio/mp4'}
];
function qqCookie(){
  var pairs={},order=[];
  [QQ_COOKIE,env.get('cookie')].forEach(function(value){String(value||'').replace(/^Cookie:\s*/i,'').replace(/[\r\n]+/g,';').split(';').forEach(function(raw){
    var part=raw.trim(),at=part.indexOf('=');if(at<=0)return;var key=part.slice(0,at).trim();if(!Object.prototype.hasOwnProperty.call(pairs,key))order.push(key);pairs[key]=part.slice(at+1).trim();
  });});
  return order.map(function(key){return key+'='+pairs[key];}).join('; ');
}
function qqUin(){var m=qqCookie().match(/(?:^|; )(?:uin|wxuin|qqmusic_uin)=o?0*(\d+)/);return m?m[1]:'0';}
function qqHeaders(){return {'User-Agent':QQ_UA,Referer:'http://y.qq.com',Cookie:qqCookie(),'Content-Type':'application/json'};}
function qqJson(text){
  var s=String(text||'').replace(/^\uFEFF/,'').trim();
  if(s.charAt(0)!=='{'){var m=s.match(/^[\w.$]+\s*\(\s*([\s\S]*)\s*\)\s*;?$/);if(!m)throw new Error('QQ音乐返回了非 JSON 响应');s=m[1];}
  return JSON.parse(s);
}
function qqGet(url){var r=http.get(url,qqHeaders());if(r.status!==200)throw new Error('QQ音乐 HTTP '+r.status);return qqJson(r.body);}
function qqArtist(list){return (list||[]).map(function(a){return a.name||'';}).filter(function(a){return !!a;}).join('/')||'未知歌手';}
function qqSong(s){
  var album=s.album||{},mid=String(s.mid||s.songmid||''),amid=album.mid||s.albummid||'';
  return {id:mid,title:s.title||s.name||s.songname||'',artist:qqArtist(s.singer),album:album.name||s.albumname||'',
    artwork:amid?'https://y.gtimg.cn/music/photo_new/T002R300x300M000'+amid+'.jpg':'',duration:Number(s.interval||0)*1000,extra:{mediaMid:(s.file&&s.file.media_mid)||s.media_mid||''}};
}
function qqSearchNew(kw,page){
  var body={comm:{ct:'19',cv:'1859',uin:0,format:'json'},search:{module:'music.search.SearchCgiService',method:'DoSearchForQQMusicDesktop',param:{query:kw,num_per_page:20,page_num:page}}};
  var r=http.post('https://u.y.qq.com/cgi-bin/musicu.fcg',body,qqHeaders());
  if(r.status!==200)throw new Error('HTTP '+r.status);
  var d=qqJson(r.body),s=d.search;if(d.code!==0||!s||s.code!==0)throw new Error('接口返回 '+(s?s.code:d.code));
  var b=s.data&&s.data.body&&s.data.body.song,list=(b&&b.list)||[];
  var total=Number(s.data.meta&&s.data.meta.sum)||0;
  return {items:list.map(qqSong),hasMore:total?page*20<total:list.length>=20};
}
function qqSearchOld(kw,page){
  var d=qqGet('https://c.y.qq.com/soso/fcgi-bin/search_for_qq_cp?w='+encodeURIComponent(kw)+'&p='+page+'&n=20&format=json&inCharset=utf8&outCharset=utf-8');
  if(d.code!==0)throw new Error('QQ音乐搜索接口返回 '+d.code);
  var s=d.data&&d.data.song,list=(s&&s.list)||[];
  return {items:list.map(qqSong),hasMore:s&&s.totalnum?page*20<Number(s.totalnum):list.length>=20};
}
function qqRand(){var s='';for(var i=0;i<10;i++)s+=String(Math.floor(Math.random()*10));return s;}
function qqUniqueTiers(info){return QQ_TIERS.filter(function(t){var n=info&&info[t.size];return n===undefined||Number(n)>0;});}
function qqRankCategories(){
  var body={comm:{ct:'19',cv:'1859',uin:0,format:'json'},req_0:{module:'musicToplist.ToplistInfoServer',method:'GetAll',param:{}}};
  var r=http.post('https://u.y.qq.com/cgi-bin/musicu.fcg',body,qqHeaders());
  if(r.status!==200)throw new Error('HTTP '+r.status);
  var d=qqJson(r.body),r0=d.req_0;if(d.code!==0||!r0||r0.code!==0)throw new Error('QQ榜单目录返回 '+(r0?r0.code:d.code));
  return (r0.data&&r0.data.group)||[];
}
function qqRankSongDetail(songId){
  var body={comm:{ct:'19',cv:'1859',uin:0,format:'json'},req_0:{module:'music.pf_song_detail_svr',method:'get_song_detail_yqq',param:{song_id:songId,song_type:0}}};
  var d=qqGet('https://u.y.qq.com/cgi-bin/musicu.fcg?format=json&data='+encodeURIComponent(JSON.stringify(body)));
  var r0=d.req_0;if(d.code!==0||!r0||r0.code!==0)throw new Error('QQ歌曲详情返回 '+(r0?r0.code:d.code));
  var track=r0.data&&r0.data.track_info;if(!track)return null;
  var file=track.file||{},singer=(track.singer||[]).map(function(a){return a.name||'';}).filter(Boolean).join('/')||'未知歌手';
  var amid=track.album&&track.album.mid;
  return {id:String(track.mid||''),title:track.name||track.title||'',artist:singer,album:(track.album&&track.album.name)||'',
    artwork:amid?'https://y.gtimg.cn/music/photo_new/T002R300x300M000'+amid+'.jpg':'',duration:Number(track.interval||0)*1000,extra:{mediaMid:file.media_mid||''}};
}
var plugin={
  id:'mm.music.qqmusic',name:'QQ音乐',version:'1.1.0',author:'mmplayer',description:'QQ音乐源：歌曲搜索（新接口+旧接口降级）、五档音质（流畅 AAC 96K 至无损 FLAC）、歌词内置（原文+翻译合并）；推荐为榜单（巅峰/新歌/热歌等排行榜），免登录。可选 Cookie：可选 Cookie（如 uin=...; qqmusic_key=...，浏览器登录后从 F12 请求头复制，也可用内置 y.qq.com webview 登录）：解锁 VIP 歌曲与更高音质。匿名不配置时标准 128K 完整播放与歌词均可用；VIP 曲匿名会报可读错误（104003=VIP 歌曲需登录，101404=该音质需登录）。怪癖：取播放地址失败时把各档返回码拼进错误信息。',type:'music',searchTypes:['song'],
  userVariables:[{key:'cookie',name:'登录 Cookie（可选）',hint:'可留空；登录后可播放 VIP 歌曲/更高音质。例如 uin=...; qqmusic_key=...',secret:true,multiline:true}],
  login:{type:'webview',url:'https://y.qq.com/',cookieDomains:['qq.com','y.qq.com']},
  onConfigChanged:function(){},
  getQualities:function(){return QQ_TIERS.map(function(t){return {id:t.id,label:t.label};});},
  search:function(keyword,page,type){
    page=page||1;if(!String(keyword||'').trim())return {items:[],hasMore:false};
    try{var res=qqSearchNew(keyword,page);if(res.items.length||page>1)return res;}
    catch(error){console.warn('QQ 搜索降级',String(error));}
    return qqSearchOld(keyword,page);
  },
  getRecommendCategories:function(){
    var groups=[];
    try{
      var list=qqRankCategories();
      (list||[]).forEach(function(g){
        var children=(g.toplist||[]).filter(function(t){return t.topId&&t.title;}).map(function(t){return {id:String(t.topId),name:t.title};});
        if(children.length)groups.push({id:'qq:'+g.groupId,name:g.groupName||'榜单',children:children});
      });
    }catch(error){console.warn('QQ 榜单目录构建失败',String(error));}
    return groups;
  },
  recommend:function(page,categoryId){
    var topId=String(categoryId||'').replace(/^qq:/,'');
    if(!/^\d+$/.test(topId))throw new Error('QQ推荐需要榜单 id（getRecommendCategories 提供）');
    var offset=(Number(page)||1)-1,num=20;
    var body={detail:{module:'musicToplist.ToplistInfoServer',method:'GetDetail',param:{topId:Number(topId),offset:offset,num:num}}};
    var d=qqGet('https://u.y.qq.com/cgi-bin/musicu.fcg?format=json&data='+encodeURIComponent(JSON.stringify(body)));
    var det=d.detail;if(d.code!==0||!det||det.code!==0)throw new Error('QQ榜单歌曲返回 '+(det?det.code:d.code));
    var data=(det.data&&det.data.data)||{},songs=data.song||[],total=Number(data.totalNum||0);
    var items=[];
    songs.forEach(function(s){try{var song=qqRankSongDetail(s.songId);if(song&&song.id)items.push(song);}catch(e){console.warn('QQ榜单歌曲详情跳过',String(e));}});
    return {items:items,hasMore:total?offset+num<total:items.length>=num};
  },
  getMediaSource:function(song,qualityId){
    var mid=String(song.id),info=null;
    try{var dr=http.get('https://c.y.qq.com/v8/fcg-bin/fcg_play_single_song.fcg?songmid='+encodeURIComponent(mid)+'&platform=yqq&format=json',{'User-Agent':'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',Referer:'http://y.qq.com'},{timeoutMs:5000});if(dr.status!==200)throw new Error('HTTP '+dr.status);var det=qqJson(dr.body);info=det.data&&det.data[0]&&det.data[0].file;}
    catch(error){console.warn('QQ 详情失败',String(error));}
    var mediaMid=(info&&info.media_mid)||(song.extra&&song.extra.mediaMid)||mid;
    var tiers=qqUniqueTiers(info),want=-1;
    QQ_TIERS.forEach(function(t,i){if(t.id===qualityId)want=i;});
    if(want>=0){tiers=tiers.filter(function(t){return QQ_TIERS.indexOf(t)>=want;});if(!tiers.length)tiers=QQ_TIERS.filter(function(t,i){return i>=want;});}
    if(!tiers.length)tiers=QQ_TIERS;
    var uin=qqUin();
    var data={req_0:{module:'vkey.GetVkeyServer',method:'CgiGetVkey',param:{guid:qqRand(),songmid:tiers.map(function(){return mid;}),filename:tiers.map(function(t){return t.prefix+mediaMid+t.ext;}),songtype:tiers.map(function(){return 0;}),uin:uin,loginflag:1,platform:'20'}}};
    var d=qqGet('https://u.y.qq.com/cgi-bin/musicu.fcg?format=json&platform=yqq.json&needNewCode=0&data='+encodeURIComponent(JSON.stringify(data)));
    var r0=d.req_0;if(d.code!==0||!r0||r0.code!==0||!r0.data)throw new Error('QQ音乐取播放地址失败（返回码 '+(r0?r0.code:d.code)+'）');
    var infos=r0.data.midurlinfo||[],sips=(r0.data.sip||[]).filter(function(x){return !!x;}),codes=[];
    if(!sips.length)sips=['http://aqqmusic.tc.qq.com/'];
    for(var i=0;i<tiers.length;i++){
      var m=infos[i];if(!m){continue;}
      if(m.purl){
        var label=tiers[i].label;
        return {url:sips[0]+m.purl,backupUrls:sips.slice(1).map(function(s){return s+m.purl;}),headers:{'User-Agent':'Mozilla/5.0',Referer:'https://y.qq.com/'},quality:{id:tiers[i].id,label:label},mime:tiers[i].mime};
      }
      codes.push(tiers[i].id+':'+m.result);
    }
    throw new Error('QQ音乐无法获取播放地址（需登录/VIP 歌曲或无版权，返回码 '+(codes.join(', ')||'无')+'；104003=VIP歌曲需登录，101404=该音质需登录）。可在插件设置中填写可选的 QQ 音乐 Cookie。');
  },
  getLyric:function(song){
    var d=qqGet('https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid='+encodeURIComponent(String(song.id))+'&format=json&nobase64=1&g_tk=5381&inCharset=utf8&outCharset=utf-8');
    if(d.code!==0)throw new Error('QQ歌词接口 '+d.code);
    function dec(v){var t=String(v||'').replace(/&(#\d+|amp|quot|apos|lt|gt|nbsp);/gi,function(a,k){var n={amp:'&',quot:'"',apos:"'",lt:'<',gt:'>',nbsp:' '}[k.toLowerCase()];if(n)return n;return k.charAt(0)==='#'?String.fromCharCode(Number(k.slice(1))):a;});
      if(!/\[\d+:\d/.test(t)&&/^[A-Za-z0-9+/=\r\n]+$/.test(t)&&t.length)try{t=util.base64Decode(t);}catch(ignore){}return t;}
    function parse(text){var out=[];text.split(/\r?\n/).forEach(function(line){var re=/\[(\d+):(\d{1,2})(?:[.:](\d{1,3}))?\]/g,m,ts=[],end=0;
      while((m=re.exec(line))){var f=String(m[3]||'');while(f.length<3)f+='0';ts.push(Number(m[1])*60000+Number(m[2])*1000+Number(f));end=re.lastIndex;}
      var c=line.slice(end).trim();ts.forEach(function(t){out.push({time:t,text:c});});});return out.sort(function(a,b){return a.time-b.time;});}
    function stamp(ms){var mi=Math.floor(ms/60000),s=Math.floor(ms/1000)%60,f=ms%1000;return '['+('0'+mi).slice(-2)+':'+('0'+s).slice(-2)+'.'+('00'+f).slice(-3)+']';}
    var main=parse(dec(d.lyric)),tr=parse(dec(d.trans));
    if(!main.length)return null;
    var used={},lines=[];
    main.forEach(function(l){lines.push(stamp(l.time)+l.text);var n=-1,best=251;
      tr.forEach(function(t,i){var dl=Math.abs(t.time-l.time);if(!used[i]&&t.text&&dl<best){n=i;best=dl;}});
      if(n>=0){used[n]=true;if(tr[n].text!==l.text)lines.push(stamp(l.time)+tr[n].text);}});
    return lines.join('\n');
  }
};
