    (function () {
        function decUrl(str) {
            var bytes, i, size, encoded = '';
            if (str.slice(0, 3) === 'v2.') {
                bytes = atob(str.slice(3));
                if (bytes.length % 2) return '';
                size = bytes.length / 2;
            } else {
                // 兼容旧版页面数据。
                bytes = atob(str.replace(/./g, function (c) {
                    return String.fromCharCode(c.charCodeAt(0) - 3);
                }));
                size = bytes.length;
            }
            for (i = 0; i < size; i++) {
                var b = bytes.charCodeAt(i);
                if (bytes.length !== size) b ^= bytes.charCodeAt(i + size);
                encoded += '%' + ('0' + b.toString(16)).slice(-2);
            }
            return decodeURIComponent(encoded);
        }

        function dplay() {
            var input = document.getElementById('video-in');
            if (!input || !input.value) return;
            var url;
            try {
                url = decUrl(input.value);
            } catch (err) {
                return;
            } finally {
                input.value = '';
                input.removeAttribute('value');
            }
            if (!url || /[\x00-\x1f]/.test(url)) return;
            var source = input.getAttribute('data-source') || '';
            if (!/^(?:https?:)?\/\//i.test(url)) url = source + url;
            var link = document.createElement('a');
            link.href = url;
            if (!/^https?:$/.test(link.protocol)) return;
            var img = input.getAttribute('data-img') || '';
            if (img.indexOf('http') === -1) img = source + img;
            var isHls = input.getAttribute('data-type') === 'm3u8' || /\.m3u8(?:[?#]|$)/i.test(url);
            var dp = new DPlayer({
                container: document.getElementById('dplayer'),
                autoplay: true,
                theme: '#FDAF3A',
                loop: true,
                lang: 'zh-cn',
                screenshot: true,
                hotkey: true,
                preload: 'auto',
                volume: 0.7,
                mutex: true,
                video: {
                    url: url,
                    pic: img,
                    thumbnails: img,
                    // 关键：m3u8 走 hls.js
                    type: isHls ? 'customHls' : 'auto',
                    customType: isHls ? {
                    customHls: function (video, player) {
                        if (window.Hls && Hls.isSupported()) {
                        // 清理旧实例（防止切换视频内存泄露）
                        if (video._hls) {
                            video._hls.destroy()
                            video._hls = null
                        }
                        var hls = new Hls({
                            // 需要的话再开，先保持默认最稳
                            // lowLatencyMode: false,
                        })
                        video._hls = hls
                        hls.loadSource(video.src)
                        hls.attachMedia(video)

                        hls.on(Hls.Events.ERROR, function (event, data) {
                            console.log('HLS error:', data.type, data.details)
                        })
                        } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
                        // Safari 原生支持
                        video.src = video.src
                        } else {
                        console.log('This browser does not support HLS.')
                        }
                    }
                    } : undefined
                }
            })

            var playStart = 0;
            var reported = false;
            dp.on('timeupdate', function () {
                if (reported) return;
                var now = Date.now();
                if (!playStart) playStart = now;
                if (now - playStart < 15000) return;

                // 保持原有计时规则。先标记再发送，网络异常时不在每次播放事件中重试。
                reported = true;
                try {
                    var match = location.pathname.match(/\/javs\/([a-f0-9]{24})\.html$/i);
                    if (!match) return;
                    var cover = document.querySelector('meta[property="og:image"]');
                    var title = document.querySelector('meta[property="og:title"]');
                    var image = document.createElement('a');
                    if (cover && cover.content) image.href = cover.content;
                    var request = new XMLHttpRequest();
                    request.open('POST', '/view/online.html', true);
                    request.setRequestHeader('Content-Type', 'application/json');
                    request.timeout = 8000;
                    request.send(JSON.stringify({
                        id: match[1],
                        source: image.host ? image.protocol + '//' + image.host : '',
                        img: image.pathname || '',
                        title: title ? title.content : ''
                    }));
                } catch (err) {
                    // 上报不可用时继续播放。
                }
            });
        }


        dplay()
    }());

var fpInstance = null
var currentVideoEl = null
function createVideoSource(videoEl, url, type) {
  videoEl.innerHTML = ''

  var source = document.createElement('source')
  source.src = url
  source.type = type || getVideoType(url)

  videoEl.appendChild(source)
}

function getVideoType(url) {
  if (/\.m3u8(\?|#|$)/i.test(url)) {
    return 'application/x-mpegURL'
  }
  if (/\.mp4(\?|#|$)/i.test(url)) {
    return 'video/mp4'
  }
  return 'video/mp4'
}

function destroyFluidPlayer() {
  try {
    if (fpInstance && typeof fpInstance.destroy === 'function') {
      fpInstance.destroy()
    }
  } catch (err) {
    console.warn('destroy fluid player error:', err)
  }
  fpInstance = null
}

function initFluidPlayer(url, options) {
  options = options || {}
  var videoEl = document.getElementById(options.id || 'video-player')
  if (!videoEl) {
    console.error('video element not found')
    return
  }

  destroyFluidPlayer()

  try {
    videoEl.pause()
  } catch (e) {}

  videoEl.removeAttribute('src')
  videoEl.load()

  if (options.poster) {
    videoEl.poster = options.poster
  } else {
    videoEl.removeAttribute('poster')
  }

  createVideoSource(videoEl, url, options.type)
  // var vastUrl = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
  // ? 'https://tsyndicate.com/do2/7688de847d9b42e1a7cb289abbc20b34/vast'
  // : 'https://tsyndicate.com/do2/2144af86e109499c8f488181387f6ae6/vast'
  var vastUrl ='https://s.magsrv.com/v1/vast.php?idzone=5903154'
  fpInstance = fluidPlayer(videoEl.id, {
    layoutControls: {
      controlBar: {
        autoHideTimeout: 3,
        animated: true,
        autoHide: true
      },
      autoPlay: !!options.autoPlay,
      mute: !!options.mute,
      allowTheatre: true,
      playPauseAnimation: false,
      playbackRateEnabled: false,
      allowDownload: false,
      playButtonShowing: true,
      fillToContainer: true,
      posterImage: options.poster || ''
    },

    vastOptions: {
      adList: [
        {
          roll: 'preRoll',
          vastTag: vastUrl
        }
      ],
      adCTAText: false,
      adCTATextPosition: '',

      vastAdvanced: {
        vastLoadedCallback: function () {
            $('#dplayer').append('<div class="ad-ending-tip">广告· Ad</div>')
          console.log('广告已加载')
        },

        noVastVideoCallback: function () {
          console.log('没有可播放广告，直接播正片')
        },

        vastVideoSkippedCallback: function () {
          console.log('广告被跳过')
        },

        vastVideoEndedCallback: function () {
          console.log('广告播放完成')

          // 这里写你广告播完后的逻辑
          // 例如：上报、显示提示、触发跳转按钮、解锁某些功能等
          if (typeof options.onAdFinished === 'function') {
            options.onAdFinished()
          }
        }
      }
    },

    modules: {
      configureHls: function (hlsOptions) {
        var options = {}
        Object.keys(hlsOptions || {}).forEach(function (key) {
          options[key] = hlsOptions[key]
        })
        options.startLevel = -1
        options.autoStartLoad = true
        options.maxBufferLength = 30
        return options
      }
    }
  })

  currentVideoEl = videoEl

  videoEl.load()

  if (options.autoPlay) {
    var p = videoEl.play()
    if (p && typeof p.catch === 'function') {
      p.catch(function (err) {
        console.warn('autoplay blocked:', err)
      })
    }
  }

  return fpInstance
}

function switchVideo(url, options) {
  return initFluidPlayer(url, options)
}

    // 初始化
    // initFluidPlayer(url, {
    // poster: img,
    // autoPlay: false,
    // mute: false,
    // onAdFinished() {
    //     console.log('这里是外部监听：广告播完了')
    //     destroyFluidPlayer()
    //       dplay()

    //   }
    // })
