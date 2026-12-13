// Bundled plugin (mmplayer). Unofficial: uses third-party public Kugou web/mobile APIs that are unstable
// and may stop working at any time. Use at your own risk; see plugins/README.md.
// Works anonymously; the optional `cookie` setting (KugooID/kg_mid/token) is only forwarded as a header
// to m.kugou.com playInfo (where it can unlock VIP/higher quality); search, lyrics and rank hosts never receive it.
var KG_UA = 'Mozilla/5.0';
function kgHeaders(withCookie) {
  var h = {'User-Agent': KG_UA, Referer: 'https://www.kugou.com/'};
  var c = withCookie ? env.get('cookie') : '';
  if (c) h.Cookie = String(c).replace(/^Cookie:\s*/i, '').replace(/[\r\n]+/g, ';');
  return h;
}
function kgQuery(params) {
  return Object.keys(params).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(String(params[k])); }).join('&');
}
function kgGet(url, what, withCookie) {
  var r = http.get(url, kgHeaders(withCookie));
  if (r.status !== 200) throw new Error('酷狗' + what + ' HTTP ' + r.status + '，接口不可用或受限制');
  try { return JSON.parse(String(r.body).replace(/^\uFEFF/, '')); }
  catch (e) { throw new Error('酷狗' + what + '返回无法解析的数据'); }
}
function kgImg(u) { return String(u || '').replace('{size}', '400'); }
function kgSong(v) {
  var hash = v.FileHash || v.hash || '';
  var name = v.SongName || v.songname || '', artist = v.SingerName || '';
  var fn = v.FileName || v.filename || '';
  if (!artist && fn.indexOf(' - ') > 0) { artist = fn.split(' - ')[0]; if (!name) name = fn.slice(fn.indexOf(' - ') + 3); }
  if (!artist && v.authors) artist = v.authors.map(function (a) { return a.author_name; }).join('/');
  return {
    id: String(hash), title: name || fn, artist: artist || '未知歌手', album: v.AlbumName || '',
    artwork: kgImg(v.Image || v.album_sizable_cover || ''), duration: Number(v.Duration || v.duration || 0) * 1000,
    extra: {hash: hash, albumId: v.AlbumID || v.album_id || '', mixId: v.EMixSongID || v.MixSongID || ''}
  };
}
function kgQuality(rate) {
  rate = Number(rate) || 0;
  if (rate >= 900) return {id: 'sq', label: '无损'};
  if (rate >= 256) return {id: '320', label: '320K'};
  if (rate > 0) return {id: '128', label: '标准 ' + rate + 'K'};
  return {id: 'default', label: '标准'};
}
var plugin = {
  id:'mm.music.kugou', name: '酷狗音乐', version: '1.0.0', author: 'mmplayer',description:'酷狗音乐源：歌曲搜索、播放地址解析、歌词下载与内置榜单分类。可选 Cookie（KugooID=...; kg_mid=...; t=...，浏览器登录后从 F12 请求头复制）：仅随播放地址解析请求（m.kugou.com playInfo）转发，可解锁 VIP/更高音质；搜索、歌词、榜单请求不会收到它。匿名不配置时可播完整 128K 并带备用地址，榜单与歌词均可用；无版权或需 VIP 的曲报可读错误。怪癖：返回时长明显短于歌曲时标“试听”；接口受限时把错误码原样报出。', type: 'music', searchTypes: ['song'],
  userVariables: [{key: 'cookie', name: '登录 Cookie（可选）', hint: 'KugooID=...; kg_mid=...; t=...', secret: true, multiline: true}],
  search: function (keyword, page) {
    page = page || 1;
    var d = kgGet('https://songsearch.kugou.com/song_search_v2?' + kgQuery({keyword: keyword, page: page, pagesize: 30}), '搜索');
    if (d.error_code && d.error_code !== 0) throw new Error('酷狗搜索 ' + d.error_code + '：' + (d.error_msg || '请求失败'));
    var data = d.data || {}, list = data.lists || [], seen = {};
    var items = list.filter(function (v) { return v.FileHash && !seen[v.FileHash] && (seen[v.FileHash] = 1); }).map(kgSong);
    return {items: items, hasMore: page * 30 < (Number(data.total) || 0)};
  },
  getMediaSource: function (song) {
    var hash = (song.extra && song.extra.hash) || song.id;
    var d = kgGet('https://m.kugou.com/app/i/getSongInfo.php?' + kgQuery({cmd: 'playInfo', hash: hash}), '播放', true);
    var url = d.url || '';
    if (!url) {
      var priv = [];
      ['128privilege', '320privilege', 'sqprivilege', 'pay_type'].forEach(function (k) { if (d[k] !== undefined) priv.push(k + '=' + d[k]); });
      throw new Error('酷狗无法获取播放地址（errcode ' + (d.errcode !== undefined ? d.errcode : (d.status !== undefined ? d.status : '?')) +
        (d.error ? '：' + d.error : '') + (priv.length ? '；' + priv.join(' ') : '') + '），可能无版权或需要VIP');
    }
    var q = kgQuality(d.bitRate), len = Number(d.timeLength || 0), want = Number(song.duration || 0) / 1000;
    var preview = len > 0 && want > 0 && len < want - 5 && len < want * 0.8;
    if (preview) q = {id: q.id + '-trial', label: q.label + ' 试听'};
    var backups = [];
    (d.backup_url || []).forEach(function (u) { if (u && backups.indexOf(u) < 0) backups.push(u); });
    var res = {url: url, headers: {'User-Agent': KG_UA, Referer: 'https://www.kugou.com/'}, quality: q, mime: 'audio/mpeg', preview: preview};
    if (backups.length) res.backupUrls = backups;
    return res;
  },
  getLyric: function (song) {
    var hash = (song.extra && song.extra.hash) || song.id;
    var kw = song.artist && song.artist !== '未知歌手' ? song.artist + ' - ' + song.title : song.title;
    var s = kgGet('https://lyrics.kugou.com/search?' + kgQuery({ver: 1, man: 'yes', client: 'pc', keyword: kw, duration: song.duration || 0, hash: hash}), '歌词搜索');
    var c = (s.candidates || [])[0];
    if (!c) return null;
    var d = kgGet('https://lyrics.kugou.com/download?' + kgQuery({ver: 1, client: 'pc', id: c.id, accesskey: c.accesskey, fmt: 'lrc', charset: 'utf8'}), '歌词下载');
    if (!d.content) return null;
    return util.base64Decode(d.content).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  },
  getRecommendCategories: function () {
    var d = kgGet('https://m.kugou.com/rank/list&json=true', '榜单');
    var list = (d.rank && d.rank.list) || [];
    return list.filter(function (r) { return r.rankid; }).map(function (r) { return {id: String(r.rankid), name: r.rankname || String(r.rankid)}; });
  },
  recommend: function (page, category) {
    page = page || 1;
    var d = kgGet('https://m.kugou.com/rank/info/?' + kgQuery({rankid: category || 8888, page: page, json: 'true'}), '榜单');
    var s = d.songs || {}, list = s.list || [];
    var items = list.filter(function (v) { return v.hash; }).map(kgSong);
    var ps = Number(s.pagesize) || 30;
    return {items: items, hasMore: page * ps < (Number(s.total) || 0)};
  }
};
