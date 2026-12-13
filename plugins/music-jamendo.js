// Jamendo music plugin: CC-licensed independent music.
// Uses the site's own public endpoints (https://www.jamendo.com/api/search, /api/tracks),
// which need a per-path x-jam-call signature (sha1(path+nonce)*nonce~). No client_id, no login.
// Free streams are ~128-160kbps VBR (full tracks, downloadable). Direct links.
function jamCallToken(path){
  var nonce=String(Math.random());
  var digest=crypto.sha1(path+nonce);
  return '$'+digest+'*'+nonce+'~';
}
function jamHeaders(path){
  return {'User-Agent':'Mozilla/5.0',Referer:'https://www.jamendo.com/search',
    'x-jam-version':'4rkl5f','x-requested-with':'XMLHttpRequest',
    'accept':'application/json, text/plain, */*','x-jam-call':jamCallToken(path)};
}
function jamGetJson(path,params){
  var pairs=Object.keys(params).map(function(k){return encodeURIComponent(k)+'='+encodeURIComponent(String(params[k]));}).join('&');
  var response=http.get('https://www.jamendo.com/api'+path+'?'+pairs,jamHeaders(path));
  if(response.status!==200)throw new Error('Jamendo HTTP '+response.status);
  var text=String(response.body).replace(/^\uFEFF/,'');
  try{return JSON.parse(text);}catch(e){throw new Error('Jamendo 返回无法解析的数据');}
}
function jamCover(item){
  var cover=item&&item.cover||{};
  var groups=['big','small'];
  for(var gi=0;gi<groups.length;gi++){
    var sizes=cover[groups[gi]]||{};
    var keys=['size600','size400','size300','size200','size175','size150'];
    for(var ki=0;ki<keys.length;ki++){var url=sizes[keys[ki]];if(url)return String(url);}
  }
  return '';
}
function jamPickStream(payload){
  var item=(payload instanceof Array&&payload.length)?payload[0]:payload;
  if(!item||typeof item!=='object')return null;
  var order=[['download','mp3'],['stream','mp32'],['stream','mp3'],['download','ogg'],['stream','ogg']];
  for(var i=0;i<order.length;i++){
    var kind=order[i][0],key=order[i][1];
    var block=item[kind]||{};
    var url=block[key];
    if(typeof url==='string'&&/^https?:\/\//i.test(url)){
      var ext=(key==='ogg')?'ogg':'mp3';
      return {url:url,ext:ext};
    }
  }
  return null;
}
var plugin={
  id:'mm.music.jamendo',name:'Jamendo',version:'1.0.0',author:'andyplayer',description:'Jamendo 源：CC 授权独立音乐，无需 client_id、无需登录。走站点自己的公开接口（带按路径现算的 x-jam-call 签名头）。免费流约 128–160kbps VBR，可下载整首；无在线推荐/分类。匿名全可用。怪癖：站点接口与签名规则随时可能变动；非无损。',type:'music',searchTypes:['song'],
  search:function(keyword,page){
    var kw=String(keyword||'').trim();if(!kw)return {items:[],hasMore:false};
    var limit=30,offset=(Math.max(1,Number(page)||1)-1)*limit;
    var payload=jamGetJson('/search',{query:kw,type:'track',limit:String(limit),identities:'www',offset:String(offset)});
    var list=(payload instanceof Array)?payload:[];
    var items=[];
    for(var i=0;i<list.length&&items.length<limit;i++){
      var item=list[i];
      if(!item||typeof item!=='object'||!item.id)continue;
      items.push({id:String(item.id),title:String(item.name||'未知曲目'),
        artist:item.artist&&item.artist.name||'Jamendo 音乐人',album:item.album&&item.album.name||'',
        artwork:jamCover(item),duration:(Number(item.duration||0)||0)*1000,
        extra:{license:item.licenseCC||'',page:'https://www.jamendo.com/track/'+String(item.id)}});
    }
    return {items:items,hasMore:list.length>=limit};
  },
  getQualities:function(){return [{id:'mp3',label:'MP3 128K'}];},
  getMediaSource:function(song){
    var payload=jamGetJson('/tracks',{'id[]':String(song.id)});
    var stream=jamPickStream(payload);
    if(!stream)throw new Error('Jamendo 这首没有公开可下载的音流');
    return {url:stream.url,headers:{'User-Agent':'Mozilla/5.0',Referer:'https://www.jamendo.com/'},
      quality:{id:'mp3',label:'MP3 128K'},mime:stream.ext==='ogg'?'audio/ogg':'audio/mpeg',preview:false};
  }
};
