(function(){
const rows=[
["廣告","广告","広告","Ad"],
["瞭解詳情","了解详情","詳しく見る","Learn more"],
["跳過廣告","跳过广告","広告をスキップ","Skip ad"],
["檢舉刪除","举报删除","通報して削除","Report and remove"],
["刪除理由","删除理由","削除理由","Reason for removal"],
["請填寫理由，請勿包含個人資訊。","请填写理由，请勿包含个人信息。","個人情報を含めずに理由を入力してください。","Enter a reason without personal information."],
["刪除 · 30 USDT","删除 · 30 USDT","削除 · 30 USDT","Remove · 30 USDT"],
["刪除影片 · 30 USDT","删除视频 · 30 USDT","動画を削除 · 30 USDT","Remove video · 30 USDT"],
["影片下架","视频下架","動画の公開停止","Video removal"],
["影片已下架。","视频已下架。","動画は公開停止されました。","Video removed from the site."],
["已扣款，正在下架，請稍後查詢。","已扣款，正在下架，请稍后查询。","支払い済みです。公開停止処理中です。","Payment received. Removal is in progress. Check again shortly."],
["請重新核對下架狀態及消費紀錄。","请重新核对下架状态及消费记录。","公開状態と利用履歴をご確認ください。","Check the removal status and your spending history."],
["餘額不足，下架此影片需要 30 USDT。","余额不足，下架此视频需要 30 USDT。","残高不足です。公開停止には 30 USDT が必要です。","Insufficient balance. Removal costs 30 USDT."],
["下架此影片需要","下架此视频需要","公開停止に必要な金額","Removal costs"],
["全站下架後，所有人將無法在本站播放或下載此影片。已儲存的副本不會刪除。","全站下架后，所有人将无法在本站播放或下载此视频。已保存的副本不会删除。","公開停止後は全員がサイトで再生・ダウンロードできなくなります。保存済みのコピーは残ります。","Nobody will be able to play or download this video on the site. Saved copies will remain."],
["確認全站下架？","确认全站下架？","サイト全体で公開を停止しますか？","Remove for everyone?"],
["所有使用者都將無法存取此影片。確認扣除","所有用户都将无法访问此视频。确认扣除","全員が視聴できなくなります。支払額","Everyone will lose access on this site. You will pay"],
["扣款並下架","扣款并下架","支払って公開停止","Pay and remove"],
["重新核對","重新核对","再確認","Review purchase"],
["購買資訊已過期，請重新核對。","购买信息已过期，请重新核对。","購入情報の期限が切れました。再度ご確認ください。","Purchase details expired. Please review them again."],
["儲存圖片並進入客人中心","保存图片并进入客人中心","画像を保存してマイページへ","Save image and open account"],
["圖片含明文密碼，請妥善保管，不要分享。","图片含明文密码，请妥善保管，不要分享。","画像にはパスワードが表示されます。安全に保管し、共有しないでください。","The image contains your password in plain text. Keep it private."],
["無法儲存圖片，請重試或複製帳號資訊。","无法保存图片，请重试或复制账户信息。","画像を保存できません。再試行するか、IDとパスワードをコピーしてください。","Could not save the image. Try again or copy your ID and password."],
["正在查詢…","正在查询…","確認中…","Checking…"],
["暫未查到已確認的轉帳。若已付款，請勿重複轉帳。","暂未查到已确认的转账。若已付款，请勿重复转账。","入金の承認待ちです。支払い済みの場合は再送金しないでください。","No confirmed transfer yet. If you paid, do not send again."],
["已確認到帳","已确认到账","入金を確認しました","Deposit confirmed"],
["未找到訂單，請重新整理頁面。","未找到订单，请刷新页面。","注文が見つかりません。ページを更新してください。","Order not found. Refresh the page."],
["客人中心","客人中心","マイページ","Account"],
["返回首頁","返回首页","ホームへ","Home"],
["下載 · 2.99 USDT","下载 · 2.99 USDT","ダウンロード · 2.99 USDT","Download · 2.99 USDT"],
["登入 · 客戶編號與餘額","登录 · 客户编号与余额","ログイン・IDと残高","Sign in · ID and balance"],
["USDT 帳戶 ›","USDT 账户 ›","USDT 残高 ›","USDT wallet ›"],
["關閉","关闭","閉じる","Close"],
["取消","取消","キャンセル","Cancel"],
["尚未登入","尚未登录","未ログインです","Sign in first"],
["請前往客人中心登入或儲值。","请前往客人中心登录或充值。","マイページでログインまたはチャージしてください。","Go to your account to sign in or add funds."],
["查詢失敗","查询失败","残高を確認できません","Balance unavailable"],
["暫時無法查詢餘額，請稍後再試。","暂时无法查询余额，请稍后再试。","しばらくしてから、もう一度お試しください。","We couldn't check your balance. Please try again later."],
["我知道了","我知道了","閉じる","OK"],
["餘額不足","余额不足","残高が不足しています","Insufficient balance"],
["下載此影片需要","下载此视频需要","ダウンロード料金","This download costs"],
["前往儲值","前往充值","チャージする","Add funds"],
["請保存客戶編號和密碼","请保存客户编号和密码","IDとパスワードを保存してください","Save your ID and password"],
["初始密碼只顯示一次。請保存在密碼管理工具中，不要分享給他人。","初始密码只显示一次。请保存在密码管理器中，不要分享给他人。","初期パスワードの表示は一度だけです。パスワード管理アプリに保存し、他人に教えないでください。","Your initial password is shown only once. Keep it in a password manager and never share it."],
["客戶編號","客户编号","お客様ID","Customer ID"],
["登入密碼","登录密码","パスワード","Password"],
["密碼","密码","パスワード","Password"],
["複製編號和密碼","复制编号和密码","IDとパスワードをコピー","Copy ID and password"],
["郵箱可選。未綁定郵箱時，如果忘記密碼，帳戶和餘額將無法找回。","邮箱可选。未绑定邮箱时，如果忘记密码，账户和余额将无法找回。","メールアドレスの登録は任意です。未登録のままパスワードを忘れると、アカウントと残高を復元できません。","Linking an email is optional. Without one, you cannot recover your account or balance if you forget your password."],
["我已保存，進入客人中心","我已保存，进入客人中心","保存してマイページへ","Saved · Go to account"],
["登入已有帳戶","登录已有账户","アカウントにログイン","Sign in to your account"],
["登入","登录","ログイン","Sign in"],
["忘記密碼？","忘记密码？","パスワードを忘れた場合","Forgot password?"],
["輸入客戶編號和已綁定的郵箱即可重置密碼。未綁定郵箱無法找回。","输入客户编号和已绑定的邮箱即可重置密码。未绑定邮箱无法找回。","IDと登録済みのメールアドレスでパスワードを再設定できます。未登録の場合は復元できません。","Enter your ID and linked email to reset your password. Recovery requires a linked email."],
["已綁定郵箱","已绑定邮箱","登録済みメールアドレス","Linked email"],
["新密碼","新密码","新しいパスワード","New password"],
["至少 12 位","至少 12 位","12文字以上","At least 12 characters"],
["重置密碼並登入","重置密码并登录","再設定してログイン","Reset password and sign in"],
["首次使用？無需註冊，系統將生成編號和密碼。","首次使用？无需注册，系统将生成编号和密码。","初めての方にはIDとパスワードを自動発行します。","New here? We will generate an ID and password for you."],
["創建新帳戶","创建新账户","アカウントを作成","Create account"],
["複製","复制","コピー","Copy"],
["可用餘額","可用余额","利用可能残高","Available balance"],
["累計儲值","累计充值","累計チャージ","Total deposits"],
["累計消費","累计消费","累計利用額","Total spent"],
["取消本地合成","取消本地合成","変換を中止","Cancel conversion"],
["保存 MP4 檔案","保存 MP4 文件","MP4を保存","Save MP4"],
["分享或存儲到檔案","分享或存储到文件","共有またはファイルに保存","Share or save to Files"],
["影片由本機合成，下載期間請保持頁面打開。購買後合成失敗可免費重試。","视频由本机合成，下载期间请保持页面打开。购买后合成失败可免费重试。","端末でMP4に変換します。このページを開いたままにしてください。変換に失敗しても無料で再試行できます。","Your device creates the MP4. Keep this page open. If conversion fails, retry for free."],
["儲值 USDT · TRC20","充值 USDT · TRC20","USDT チャージ · TRC20","Add USDT · TRC20"],
["儲值金額（最低 10 USDT）","充值金额（最低 10 USDT）","チャージ金額（最低 10 USDT）","Deposit amount (minimum 10 USDT)"],
["請先保存編號和密碼。單片下載 2.99 USDT，已購影片可重複下載。","请先保存编号和密码。单片下载 2.99 USDT，已购影片可重复下载。","先にIDとパスワードを保存してください。1本 2.99 USDT、再ダウンロードは無料です。","Save your ID and password first. Each video costs 2.99 USDT. Repeat downloads are free."],
["生成儲值訂單","生成充值订单","チャージ注文を作成","Create deposit order"],
["僅限 TRON 主網 USDT (TRC20)。請一次轉入下方精確金額，手續費另付。不要重複支付。","仅限 TRON 主网 USDT (TRC20)。请一次转入下方精确金额，手续费另付。不要重复支付。","TRON メインネットの USDT（TRC20）専用です。下記の金額を正確に一度だけ送金し、手数料は別途お支払いください。","Only send USDT (TRC20) on TRON mainnet. Send the exact amount below in one transfer. Pay fees separately. Do not send twice."],
["複製金額","复制金额","金額をコピー","Copy amount"],
["僅包含收款地址的QR Code","仅包含收款地址的二维码","入金アドレスのみのQRコード","QR code for the deposit address only"],
["複製地址","复制地址","アドレスをコピー","Copy address"],
["QR Code僅包含地址，金額需另填。轉錯網路、金額或超時請保留交易哈希和訂單編號，聯繫管理員核查。","二维码仅包含地址，金额需另填。转错网络、金额或超时请保留交易哈希和订单号，联系管理员核查。","QRコードはアドレスのみです。金額は別途入力してください。ネットワーク・金額の誤りや期限切れの場合、取引ハッシュと注文番号を控えて管理者にご連絡ください。","The QR code contains only the address. Enter the amount separately. For an incorrect network, amount or late payment, keep your transaction hash and order ID and contact support."],
["查詢到帳狀態","查询到账状态","入金状況を確認","Check deposit status"],
["儲值記錄","充值记录","チャージ履歴","Deposits"],
["消費記錄","消费记录","購入履歴","Purchases"],
["帳戶安全","账户安全","アカウントの安全設定","Account security"],
["綁定郵箱（可選）","绑定邮箱（可选）","メールアドレス登録（任意）","Link email (optional)"],
["郵箱","邮箱","メール","Email"],
["郵箱地址","邮箱地址","メールアドレス","Email address"],
["當前登入密碼","当前登录密码","現在のパスワード","Current password"],
["確認綁定","确认绑定","登録する","Link email"],
["請核對拼寫。知道編號和郵箱的人都可以重置密碼，請勿公開這兩項信息。","请核对拼写。知道编号和邮箱的人都可以重置密码，请勿公开这两项信息。","入力内容をご確認ください。IDとメールアドレスを知る人は誰でもパスワードを変更できます。両方とも非公開にしてください。","Check the spelling. Anyone with your ID and email can reset your password. Keep both private."],
["修改密碼","修改密码","パスワード変更","Change password"],
["原密碼","原密码","現在のパスワード","Current password"],
["新密碼，至少 12 位","新密码，至少 12 位","新しいパスワード（12文字以上）","New password, 12+ characters"],
["保存並退出其他設備","保存并退出其他设备","保存して他の端末からログアウト","Save and sign out other devices"],
["本設備登入有效期為 30 天。換設備請使用編號和密碼登入。","本设备登录有效期为 30 天。换设备请使用编号和密码登录。","この端末のログインは30日間有効です。他の端末ではIDとパスワードでログインしてください。","You stay signed in for 30 days. Use your ID and password on other devices."],
["退出並切換帳戶","退出并切换账户","ログアウトして切り替える","Sign out and switch account"],
["暫無記錄","暂无记录","履歴はありません","No records yet"],
["免費重新下載","免费重新下载","無料で再ダウンロード","Download again for free"],
["已綁定郵箱。請妥善保管編號和郵箱，憑這兩項即可重置密碼。","已绑定邮箱。请妥善保管编号和邮箱，凭这两项即可重置密码。","メール登録済みです。IDとメールアドレスのみでパスワードを再設定できるため、公開しないでください。","Email linked. Keep your ID and email private. They are enough to reset your password."],
["尚未綁定郵箱。請保存編號和密碼，遺失後無法找回。","尚未绑定邮箱。请保存编号和密码，遗失后无法找回。","メール未登録です。IDとパスワードを保存してください。紛失すると復元できません。","No email linked. Save your ID and password. Lost credentials cannot be recovered."],
["處理中…","处理中…","処理中…","Processing…"],
["郵箱綁定成功。","邮箱绑定成功。","メールアドレスを登録しました。","Email linked."],
["密碼已更新，其他設備已退出。","密码已更新，其他设备已退出。","パスワードを変更し、他の端末からログアウトしました。","Password updated. Other devices have been signed out."],
["請檢查郵箱格式，新密碼至少 12 位且不能與原密碼相同。","请检查邮箱格式，新密码至少 12 位且不能与原密码相同。","メール形式をご確認ください。新しいパスワードは以前と異なる12文字以上にしてください。","Check your email format. Use a different password of at least 12 characters."],
["編號、郵箱或密碼不匹配，或登入已過期。","编号、邮箱或密码不匹配，或登录已过期。","ID、メール、パスワードの誤り、またはログインの期限切れです。","Incorrect ID, email or password, or your session has expired."],
["無法完成操作，請檢查綁定狀態或重新登入。","无法完成操作，请检查绑定状态或重新登录。","登録状態を確認するか、再ログインしてください。","Check your linked email or sign in again."],
["操作頻繁，請稍後重試。","操作频繁，请稍后重试。","しばらくしてから再試行してください。","Too many attempts. Try again later."],
["服務暫不可用，請稍後重試。","服务暂不可用，请稍后重试。","現在サービスを利用できません。","Service unavailable. Try again later."],
["請求失敗，請檢查網路和瀏覽器 Cookie 設置。","请求失败，请检查网络和浏览器 Cookie 设置。","通信環境とCookie設定をご確認ください。","Check your connection and browser cookie settings."],
["請手動複製並保存","请手动复制并保存","手動でコピーして保存してください","Copy and save manually"],
["已複製","已复制","コピーしました","Copied"],
["儲值服務暫不可用。","充值服务暂不可用。","現在チャージできません。","Deposits are temporarily unavailable."],
["訂單編號","订单号","注文番号","Order ID"],
["已到帳","已到账","入金済み","Credited"],
["請重新整理余額","请刷新余额","残高を更新してください","Refresh your balance"],
["訂單已過期，請勿再轉帳。已付款請等待確認並保留交易哈希。","订单已过期，请勿再转账。已付款请等待确认并保留交易哈希。","期限切れです。送金しないでください。支払い済みの場合は取引ハッシュを保管し、承認をお待ちください。","Order expired. Do not send funds. If you already paid, keep your transaction hash and wait for confirmation."],
["等待鏈上確認 · 剩餘","等待链上确认 · 剩余","承認待ち · 残り","Awaiting confirmation · Time left"],
["登入失效，請重新整理並重新登入。","登录失效，请刷新并重新登录。","ログイン期限切れです。再読み込みしてログインしてください。","Session expired. Refresh and sign in again."],
["請輸入 10–500，最多兩位小數。","请输入 10–500，最多两位小数。","10～500の範囲で小数点以下2桁まで入力してください。","Enter 10–500 with up to two decimal places."],
["操作頻繁，請稍後查詢。","操作频繁，请稍后查询。","しばらく待ってから再確認してください。","Please wait before checking again."],
["暫時無法查詢，請勿轉帳或重複付款，稍後重新查詢。","暂时无法查询，请勿转账或重复付款，稍后重新查询。","現在確認できません。送金や重複払いをせず、後ほどご確認ください。","Status unavailable. Do not send funds or pay twice. Check again later."],
["餘額不足，單片需要 2.99 USDT。請儲值後再次點擊下載。","余额不足，单片需要 2.99 USDT。请充值后再次点击下载。","残高不足です。1本 2.99 USDT です。チャージ後に再度ダウンロードしてください。","Insufficient balance. Each video costs 2.99 USDT. Add funds, then tap Download again."],
["正在核對購買記錄…","正在核对购买记录…","購入履歴を確認中…","Checking purchases…"],
["免費下載","免费下载","無料ダウンロード","Download for free"],
["下載","下载","ダウンロード","Download"],
["已購買，再次下載不扣費。","已购买，再次下载不扣费。","購入済みです。再ダウンロードは無料です。","Already purchased. Repeat downloads are free."],
["購買後瀏覽器直接讀取影片併合成 MP4，失敗可免費重試。","购买后浏览器直接读取视频并合成 MP4，失败可免费重试。","購入後にブラウザでMP4を作成します。再試行は無料です。","Your browser creates the MP4 after purchase. Retries are free."],
["影片已下架或無法下載。","视频已下架或无法下载。","この動画はダウンロードできません。","This video is unavailable."],
["無法讀取購買信息，請重新整理重試。","无法读取购买信息，请刷新重试。","購入情報を読み込めません。再読み込みしてください。","Unable to load purchases. Refresh and try again."],
["檢查本機合成能力…","检查本机合成能力…","端末の対応状況を確認中…","Checking device support…"],
["本機儲存受限","本机存储受限","端末の保存制限","Limited device storage"],
["當前瀏覽器僅支持記憶體合成，檔案超過 128 MB 將無法保存。","当前浏览器仅支持内存合成，文件超过 128 MB 将无法保存。","このブラウザはメモリ上でのみ変換できます。128 MBを超えるファイルは保存できません。","This browser can only convert in memory. Files over 128 MB cannot be saved."],
["繼續下載","继续下载","続行する","Continue"],
["已取消，本次未扣費。","已取消，本次未扣费。","キャンセルしました。課金はありません。","Canceled. No charge."],
["已扣 2.99 USDT","已扣 2.99 USDT","2.99 USDT 支払い済み","Charged 2.99 USDT"],
["已購買，本次免費","已购买，本次免费","購入済み・無料","Already purchased · Free"],
["正在從源站讀取影片，請保持前臺。","正在从源站读取视频，请保持前台。","動画を読み込んでいます。画面を開いたままにしてください。","Loading video. Keep this tab active."],
["本機合成","本机合成","端末で変換中","Converting locally"],
["MP4 已合成（","MP4 已合成（","MP4 作成完了（","MP4 ready ("],
["MB）。請保存檔案後再關閉頁面。","MB）。请保存文件后再关闭页面。","MB）。ページを閉じる前に保存してください。","MB). Save before closing this page."],
["請使用「保存 MP4 檔案」下載。","请使用「保存 MP4 文件」下载。","「MP4を保存」をご利用ください。","Use Save MP4 to download."],
["請重新登入。","请重新登录。","再ログインしてください。","Sign in again."],
["影片不可用。","视频不可用。","動画を利用できません。","Video unavailable."],
["當前片源不支持下載。","当前片源不支持下载。","この配信元はダウンロード非対応です。","This source does not support downloads."],
["操作頻繁，請稍後再試。","操作频繁，请稍后再试。","しばらくしてから再試行してください。","Too many attempts. Try again later."],
["瀏覽器不支持本地合成，請使用新版瀏覽器並通過 HTTPS 訪問。","浏览器不支持本地合成，请使用新版浏览器并通过 HTTPS 访问。","HTTPS接続と最新版のブラウザが必要です。","Use a current browser over HTTPS for local conversion."],
["本機儲存空間不足或檔案超過瀏覽器限制。","本机存储空间不足或文件超过浏览器限制。","容量不足またはブラウザの上限を超えています。","Not enough storage or the file exceeds the browser limit."],
["影片格式不兼容或不支持直播。","视频格式不兼容或不支持直播。","未対応の形式またはライブ配信です。","Unsupported video format or live stream."],
["源站域名未獲授權。","源站域名未获授权。","許可されていない配信元です。","Media host not allowed."],
["已取消本地合成。","已取消本地合成。","変換を中止しました。","Conversion canceled."],
["源站響應超時。","源站响应超时。","配信元がタイムアウトしました。","Media server timed out."],
["無法讀取媒體，請檢查分片、密鑰權限和跨域配置。","无法读取媒体，请检查分片、密钥权限和跨域配置。","動画の分割データ、鍵の権限、CORS設定をご確認ください。","Check media segments, key permissions and CORS."],
["源站拒絕訪問或檔案不可用。","源站拒绝访问或文件不可用。","アクセス拒否またはファイルがありません。","Access denied or file unavailable."],
["下載失敗，請核對消費記錄。","下载失败，请核对消费记录。","ダウンロードに失敗しました。購入履歴をご確認ください。","Download failed. Check your purchases."],
["免費重試","免费重试","無料で再試行","Retry for free"],
["購買已保留，重試不扣費。","购买已保留，重试不扣费。","購入済みです。追加料金なしで再試行できます。","Your purchase is saved. Retries are free."]
];
const locales=['zh-TW','zh-CN','ja','en'];
const names=['繁體中文','简体中文','日本語','English'];
const labels=['語言','语言','言語','Language'];
const storage='wallet-language';
const lookup=new Map();
for(const row of rows) for(const word of row) lookup.set(word,row);
function match(tag){
  const parts=String(tag).toLowerCase().replace(/_/g,'-').split('-');
  if(parts[0]==='ja'||parts[0]==='en') return parts[0];
  if(parts[0]!=='zh') return '';
  if(parts.includes('hant')) return 'zh-TW';
  if(parts.includes('hans')) return 'zh-CN';
  return parts.some(p=>['cn','sg','my'].includes(p))?'zh-CN':'zh-TW';
}
function preferred(){
  let saved;
  try{saved=localStorage.getItem(storage);}catch{}
  if(locales.includes(saved)) return saved;
  return [...(navigator.languages||[]),navigator.language].map(match).find(Boolean)||'zh-TW';
}
let locale=preferred();
function t(value){
  const row=lookup.get(value.trim());
  return row?value.replace(value.trim(),()=>row[locales.indexOf(locale)]):value;
}
function translate(root){
  if(!root) return;
  root.lang=locale;
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
  while(walker.nextNode()){
    const node=walker.currentNode;
    if(node.parentElement.closest('code,select,script,#purchase-title,#gc-history a')) continue;
    const next=t(node.data);
    if(next!==node.data) node.data=next;
  }
  for(const item of root.querySelectorAll('[placeholder],[aria-label]')){
    for(const attr of ['placeholder','aria-label']) if(item.hasAttribute(attr)) item.setAttribute(attr,t(item.getAttribute(attr)));
  }
}
function update(){
  const center=document.getElementById('guest-center');
  if(center){
    document.documentElement.lang=locale;
    document.title=t('客人中心');
  }
  for(const root of document.querySelectorAll('#guest-center,#guest-entry,#download-guest,#delist-entry,.site-prompt')) translate(root);
  window.dispatchEvent(new Event('wallet-language'));
}
function choose(code){
  if(!locales.includes(code)) return;
  locale=code;
  try{localStorage.setItem(storage,locale);}catch{}
  update();
}
window.walletLocale={t,locales,labels,names,choose,translate,get language(){return locale;}};
update();
function sync(){const next=preferred();if(next!==locale){locale=next;update();}}
window.addEventListener('languagechange',sync);
window.addEventListener('pageshow',sync);
window.addEventListener('storage',sync);
}());
