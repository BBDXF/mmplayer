// Unofficial Invidious plugin (YouTube via public Invidious instances; anonymous, no key/cookie).
// Uses third-party public APIs that are unstable and may stop working at any time.
// Use at your own responsibility; see plugins/README.md.
var IV_INSTANCES = ['https://yt.chocolatemoo53.com', 'https://iv.catgirl.cloud', 'https://invidious.f5.si', 'https://invidious.materialio.us'];
var IV_PIPED = 'https://api.piped.private.coffee';
var IV_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
var IV_BUDGET = 14000; // total per-call budget; the host aborts a call at 15 s wall clock
var IV_TIMEOUT = 8500; // per-request cap (host allows up to 12000; instances answer in ~7-8 s)
// Known muxed (audio+video) itags, used only when no pure-audio stream exists.
var IV_MUXED = {'17':1,'18':1,'21':1,'22':1,'34':1,'35':1,'37':1,'38':1,'59':1,'78':1,'82':1,'83':1,'84':1,'85':1,'90':1,'91':1,'92':1,'93':1,'94':1,'95':1,'96':1,'100':1,'101':1,'102':1,'132':1,'151':1,'340':1,'341':1,'342':1};
// Audio-only itag preference: opus webm (~160k) first, then m4a; unknown itags rank by bitrate.
var IV_AUDIO_RANK = {'251':6,'250':5,'249':4,'140':3,'234':2,'139':1};
function ivHeaders() {return {'User-Agent':IV_UA,Accept:'application/json'};}
function ivHost(base) {return String(base).replace(/^https?:\/\//,'');}
function ivErr(e) {return String((e&&e.message)||e);}
function ivKbps(v) {return Math.round((Number(v)||0)/1000);}
function ivSong(video, base) {
  var thumbs = video.videoThumbnails || [], art = '', i;
  for (i = 0; i < thumbs.length; i++) if (String(thumbs[i].quality || '').indexOf('maxres') === 0) {art = thumbs[i].url || ''; break;}
  if (!art && thumbs.length) art = thumbs[thumbs.length - 1].url || '';
  if (art.charAt(0) === '/') art = base + art;
  return {id:String(video.videoId), title:String(video.title||'').trim()||String(video.videoId),
    artist:String(video.author||'').trim()||'未知艺术家', album:'', artwork:art,
    duration:(Number(video.lengthSeconds)||0)*1000, extra:{kind:'invidious', views:Number(video.viewCount)||0}};
}
// GET an Invidious API path, trying instances in order (last healthy one first).
// Returns {value, base}; throws a combined error when every instance fails or the budget runs out.
function ivGet(path, start) {
  var raw = storage.get('iv.best');
  var saved = (typeof raw === 'number' && raw >= 0 && raw < IV_INSTANCES.length) ? raw : -1;
  var order = [], i;
  if (saved >= 0) order.push(saved);
  for (i = 0; i < IV_INSTANCES.length; i++) if (i !== saved) order.push(i);
  var errors = [];
  for (i = 0; i < order.length; i++) {
    var idx = order[i], base = IV_INSTANCES[idx];
    var left = IV_BUDGET - (Date.now() - start) - 400;
    if (left < 2000) break; // not enough room for another request; report what we have
    var value;
    try {
      var r = http.get(base + path, ivHeaders(), {timeoutMs:Math.min(IV_TIMEOUT, left)});
      if (r.status !== 200) throw new Error('HTTP ' + r.status);
      try {value = JSON.parse(r.body);} catch (e) {throw new Error('非 JSON 响应');}
      if (value && typeof value === 'object' && !Array.isArray(value) && value.error) throw new Error(String(value.error).slice(0,100));
    } catch (e) {
      errors.push(ivHost(base) + ': ' + ivErr(e));
      continue; // fast failures (4xx/5xx/JSON error) advance immediately; timeouts consume the budget
    }
    if (idx !== saved) storage.set('iv.best', idx);
    return {value:value, base:base};
  }
  throw new Error('Invidious 接口不可用：' + (errors.join('；') || '预算不足'));
}
function ivAudioLabel(f) {
  var kbps = ivKbps(f.bitrate), codec = String(f.type||'').indexOf('opus') >= 0 ? 'opus' : 'm4a';
  return (kbps > 0 ? kbps + 'k ' : '') + codec;
}
function ivPickAudio(list, qualityId) {
  var audio = list.filter(function (f) {return f && f.url && /^audio\//.test(String(f.type||''));});
  if (!audio.length) return null;
  var want = String(qualityId||'').replace(/^itag:/,'');
  if (want) {
    var exact = audio.filter(function (f) {return String(f.itag) === want;});
    if (exact.length) return exact[0];
  }
  audio.sort(function (a, b) {
    return (IV_AUDIO_RANK[String(b.itag)]||0) - (IV_AUDIO_RANK[String(a.itag)]||0) || (Number(b.bitrate)||0) - (Number(a.bitrate)||0);
  });
  return audio[0];
}
// Last-resort Piped fallback; only reached when an Invidious instance failed fast enough to leave budget.
function ivPiped(id, start) {
  var left = IV_BUDGET - (Date.now() - start) - 400;
  if (left < 3000) throw new Error('预算不足，跳过 Piped');
  var r = http.get(IV_PIPED + '/streams/' + encodeURIComponent(id), ivHeaders(), {timeoutMs:Math.min(IV_TIMEOUT, left)});
  if (r.status !== 200) throw new Error('Piped HTTP ' + r.status);
  var data = JSON.parse(r.body);
  var audio = (data.audioStreams||[]).filter(function (f) {return f && f.url;});
  if (!audio.length) throw new Error('Piped 未返回音频流');
  audio.sort(function (a, b) {return (Number(b.bitrate)||0) - (Number(a.bitrate)||0);});
  var best = audio[0], kbps = ivKbps(best.bitrate);
  return {url:best.url, headers:ivHeaders(), quality:{id:'piped', label:(kbps > 0 ? kbps + 'k ' : '') + 'Piped'},
    mime:'audio/webm', backupUrls:[], duration:(Number(data.duration)||0)*1000};
}
var plugin = {
  id:'mm.music.invidious', name:'Invidious', version:'1.0.0', author:'AndyPlayer',description:'经 Invidious 公共实例播放 YouTube 音频流：关键词搜索视频、取纯音频流（opus 优先，其次 m4a），无纯音频流时退回混合视频音频或 Piped 接口兜底。无配置、无 Cookie；实例硬编码在插件里（4 个），失效时自动换下一个并记住最健康的一个。匿名全可用。怪癖：个别视频/CDN 组合会 403，换一个搜索结果通常可解；无歌词（歌词插件负责）；直播中视频被过滤。', type:'music',
  search:function (keyword, page) {
    var p = Math.max(1, Number(page)||1), start = Date.now();
    var res = ivGet('/api/v1/search?q=' + encodeURIComponent(String(keyword||'')) + '&type=video&limit=20&page=' + p, start);
    if (!Array.isArray(res.value)) throw new Error('Invidious 搜索返回格式异常');
    var items = res.value.filter(function (v) {return v && v.videoId && !v.liveNow;}).map(function (v) {return ivSong(v, res.base);});
    return {items:items, hasMore:items.length >= 20};
  },
  getMediaSource:function (song, qualityId) {
    var start = Date.now();
    var id = String((song && (song.id || (song.extra && song.extra.videoId))) || '');
    if (!/^[A-Za-z0-9_-]{6,}$/.test(id)) throw new Error('视频 ID 无效');
    var data = null, errors = [];
    try {data = ivGet('/api/v1/videos/' + encodeURIComponent(id), start).value;}
    catch (e) {errors.push(ivErr(e));}
    if (!data) {
      try {return ivPiped(id, start);}
      catch (e2) {errors.push(ivErr(e2)); throw new Error('Invidious 无法播放：' + errors.join('；'));}
    }
    var pick = ivPickAudio(data.adaptiveFormats||[], qualityId);
    if (pick) return {url:pick.url, headers:ivHeaders(), quality:{id:'itag:'+pick.itag, label:ivAudioLabel(pick)},
      mime:String(pick.type||'').indexOf('webm') >= 0 ? 'audio/webm' : 'audio/mp4',
      backupUrls:[], duration:(Number(data.lengthSeconds)||0)*1000};
    var muxed = (data.formats||[]).concat(data.adaptiveFormats||[]).filter(function (f) {return f && f.url && IV_MUXED[String(f.itag)];});
    if (muxed.length) {
      muxed.sort(function (a, b) {return (Number(b.bitrate)||0) - (Number(a.bitrate)||0);});
      var m = muxed[0];
      return {url:m.url, headers:ivHeaders(), quality:{id:'itag:'+m.itag, label:'视频音频'},
        mime:'video/mp4', backupUrls:[], duration:(Number(data.lengthSeconds)||0)*1000};
    }
    try {return ivPiped(id, start);} catch (e3) {}
    throw new Error('该视频没有可播放的音频流');
  }
};