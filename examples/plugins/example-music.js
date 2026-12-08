var tracks = [
  {id:'exoplayer-test',title:'ExoPlayer 公开测试音频',artist:'测试媒体',album:'开放测试媒体',duration:0,
   extra:{url:'https://storage.googleapis.com/exoplayer-test-media-0/play.mp3'}},
  {id:'mux-hls',title:'HLS 测试流（不可离线下载）',artist:'测试媒体',album:'HLS',duration:0,
   extra:{url:'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8'}}
];
var plugin = {
  id:'example.music',name:'示例音乐（公开测试媒体）',version:'1.0.0',author:'AndyPlayer',type:'music',
  recommend:function(page){console.log('推荐页',page);return {items:page===1?tracks:[],hasMore:false};},
  search:function(keyword,page){var q=keyword.toLowerCase();return {items:page===1?tracks.filter(function(s){return (s.title+' '+s.artist+' '+s.album).toLowerCase().indexOf(q)>=0;}):[],hasMore:false};},
  getMediaSource:function(song){return {url:song.extra.url,headers:{}};}
};
