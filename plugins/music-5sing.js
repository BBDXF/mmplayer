// 5sing music plugin (China original music base): original/covers/accompaniment.
// Search page + mobile API for song URLs (sq/hq/lq tiers). No login. MP3 only.
// songName/singer may carry <em class="keyword"> highlight tags; stripped to plain text.
function fsStripTags(text){
  return String(text||'').replace(/<[^>]*>/g,'').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").trim();
}
function fsGetJson(url,params,headers){
  var pairs=Object.keys(params).map(function(k){return encodeURIComponent(k)+'='+encodeURIComponent(String(params[k]));}).join('&');
  var response=http.get(url+(pairs?'?'+pairs:''),headers||{'User-Agent':'Mozilla/5.0'});
  if(response.status!==200)throw new Error('5sing HTTP '+response.status);
  var text=String(response.body).replace(/^\uFEFF/,'');
  try{return JSON.parse(text);}catch(e){throw new Error('5sing 返回无法解析的数据');}
}
var plugin={
  id:'mm.music.5sing',name:'5sing 原创音乐',version:'1.0.0',author:'andyplayer',description:'5sing（中国原创音乐基地）源：原创 / 翻唱 / 伴奏，搜索即结果，无在线推荐/分类。下载地址接口会给 sq/hq/lq 三档，取最高一档。音质以 UP 主上传为准（多为 MP3）。匿名全可用，无需登录。怪癖：接口为网页移动端非官方，随时可能失效。',type:'music',searchTypes:['song'],
  search:function(keyword,page){
    var kw=String(keyword||'').trim();if(!kw)return {items:[],hasMore:false};
    var limit=30,pg=Math.max(1,Number(page)||1);
    var payload=fsGetJson('http://search.5sing.kugou.com/home/json',{keyword:kw,sort:'1',page:String(pg),filter:'0',type:'0'},{'User-Agent':'Mozilla/5.0',Referer:'http://5sing.kugou.com/'});
    var list=(payload&&payload.list)||[];
    var items=[];
    for(var i=0;i<list.length&&items.length<limit;i++){
      var item=list[i];if(!item||typeof item!=='object'||!item.songId)continue;
      var songType=String(item.typeEname||'yc'),ext=String(item.ext||'mp3').toLowerCase();
      var qualities=(ext==='mp3'||ext==='flac'||ext==='wav')?['320k','128k']:['128k'];
      items.push({id:String(item.songId)+':'+songType,title:fsStripTags(item.songName),artist:fsStripTags(item.singer)||'未知歌手',
        album:fsStripTags(item.typeName)||'',artwork:'',duration:0,
        extra:{songId:String(item.songId),songType:songType,qualities:qualities}});
    }
    return {items:items,hasMore:list.length>=limit};
  },
  getQualities:function(song){return [{id:'sq',label:'最高'},{id:'hq',label:'较高'},{id:'lq',label:'标准'}];},
  getMediaSource:function(song,qualityId){
    var songId=String((song&&song.extra&&song.extra.songId)||String(song&&song.id||'').split(':')[0]);
    var songType=String((song&&song.extra&&song.extra.songType)||'yc');
    var payload=fsGetJson('http://mobileapi.5sing.kugou.com/song/getSongUrl',{songid:songId,songtype:songType},{'User-Agent':'Mozilla/5.0'});
    var data=payload&&payload.data||{};
    var order=(qualityId==='hq'?['hqurl','lqurl']:qualityId==='lq'?['lqurl']:['squrl','hqurl','lqurl']);
    for(var i=0;i<order.length;i++){
      var key=order[i],url=String(data[key]||data[key+'_backup']||'');
      if(!/^https?:\/\//i.test(url))continue;
      var extKey=key.slice(0,-3)+'ext',ext=String(data[extKey]||url.split('?')[0].split('.').pop()||'mp3').toLowerCase();
      var isSq=key==='squrl';
      return {url:url,headers:{'User-Agent':'Mozilla/5.0'},quality:{id:isSq?'sq':'hq',label:isSq?'最高':'较高'},mime:'audio/mpeg',preview:false};
    }
    throw new Error('5sing 这首没有公开下载地址');
  }
};
