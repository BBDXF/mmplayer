var plugin = {
  id:'example.lyrics',name:'示例歌词（需自行配置 API）',version:'2.0.0',author:'mmplayer',type:'lyrics',
  userVariables:[{key:'endpoint',name:'API endpoint',hint:'https://example.com/api/lyrics'}],
  // 只负责搜索与按 id 取歌词；候选的评分和选择由 mmplayer 完成。
  // 默认占位地址没有实际数据，可在插件设置里填写 endpoint；失败可在日志页查看。
  searchLyrics:function(query){
    var endpoint=env.get('endpoint') || 'https://example.com/api/lyrics';
    var response=http.get(endpoint+'/search?q='+encodeURIComponent(query.keyword));
    if(response.status!==200)throw new Error('歌词搜索 HTTP '+response.status);
    return (JSON.parse(response.body).songs||[]).map(function(s){
      return {id:String(s.id),title:s.title,artist:s.artist,durationMs:Number(s.durationMs||0)};
    });
  },
  getLyricById:function(id){
    var endpoint=env.get('endpoint') || 'https://example.com/api/lyrics';
    var response=http.get(endpoint+'/lyric?id='+encodeURIComponent(id));
    if(response.status!==200)throw new Error('歌词 HTTP '+response.status);
    var data=JSON.parse(response.body);return typeof data.lrc==='string'?data.lrc:null;
  }
};
