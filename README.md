# 木棋 Go｜KataGo 網頁圍棋

免費開源取向的自架圍棋網站：C++ HTTP 後端 + KataGo GTP 引擎 + 原生 HTML/CSS/JS 前端。

## 功能
- 9×9、13×13、19×19 棋盤
- 玩家執黑／執白、AI 難度、讓子設定（以貼目呈現）
- KataGo AI 落子、Pass、悔棋、重新開始
- 傳統木質棋盤介面、手機版排版
- C++ 後端透過 GTP 控制 KataGo；合法性、提子、劫爭與終局判定交由引擎處理

## 需求
- Linux 伺服器（Ubuntu 22.04/24.04 建議）
- C++17、CMake、Make
- KataGo 可執行檔與相容的神經網路模型檔
- 網站對外公開時，建議加 HTTPS 反向代理（Caddy/Nginx）

> 注意：KataGo 本身免費開源，但模型檔、伺服器運算與網域可能產生費用。免費靜態網站託管通常不能長時間執行 KataGo；要公開多人使用，需有可執行常駐程序的主機。此專案預設單一共享對局，正式多人服務應再加入帳號／房間隔離、限流與安全機制。

## 安裝 KataGo
請依 KataGo 官方文件安裝適合主機的 CPU／CUDA／OpenCL 版本，並下載相容模型：
- https://github.com/lightvector/KataGo
- https://github.com/lightvector/KataGo/releases

把模型放在例如 `/opt/katago/models/model.bin`。建立 `config/gtp.cfg`，可先使用 KataGo 發行包附帶的 GTP 範例設定檔。若沒有設定檔，先建立空白檔亦可，並依官方文件調整搜尋參數。

## 編譯
```bash
sudo apt update
sudo apt install -y build-essential cmake git
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build -j
```
CMake 會透過 FetchContent 下載 cpp-httplib 與 nlohmann/json，因此編譯時需要網路。

## 啟動
```bash
export KATAGO_BIN=/usr/local/bin/katago
export KATAGO_MODEL=/opt/katago/models/model.bin
export KATAGO_CONFIG=/opt/katago/gtp.cfg
export PORT=8080
./build/go_server
```
瀏覽器開啟 `http://伺服器IP:8080`。

## 公開上線
請勿直接把 8080 暴露在公網。建議用 Caddy 反向代理並啟用 HTTPS，並設定防火牆只開 80/443。反向代理範例：
```caddy
go.example.com {
    reverse_proxy 127.0.0.1:8080
}
```
此初版沒有登入與多人房間；不要把同一個服務執行個體當成多個陌生玩家的隔離遊戲房間。若要公開給多人同時玩，下一階段應改成每個房間各自建立 KataGo session，並加上 WebSocket／資料庫／速率限制。

## API
- `GET /api/health`
- `POST /api/new` `{ "size": 9|13|19, "human": "B"|"W", "komi": 7.5, "strength": "easy"|"normal"|"strong" }`
- `POST /api/move` `{ "vertex": "D4" }`（玩家落子後由後端產生 AI 回應）
- `POST /api/pass`
- `POST /api/undo`

座標採 GTP 格式，跳過字母 I。AI 強度透過 KataGo `kata-analyze` 不在此版動態調整；目前 strength 對應不同 `visits`，以 `kata-genmove_analyze` 的 `maxVisits` 參數控制。若你的 KataGo 版本不支援此指令，請更新至近期版本。


## 免費雲端部署準備（Render）

專案已附 `Dockerfile`、`render.yaml` 與啟動腳本，可作為 Render 免費 Web Service 的部署起點。

1. 將整個專案上傳到自己的 Git 儲存庫。
2. 在 Render 選擇以 Blueprint 建立服務，連結該儲存庫並套用 `render.yaml`。
3. 在服務環境變數設定 `KATAGO_MODEL_URL`：必須是你選定的 KataGo 相容模型檔「直接下載網址」，不是模型介紹頁。
4. 等待 Docker 建置與模型下載完成，再開啟 Render 提供的 `onrender.com` 網址。

### 免費方案的實際限制
- Render 免費 Web Service：512 MB RAM、每月 750 小時；閒置 15 分鐘會休眠，下一次請求約需 1 分鐘喚醒。
- 免費服務檔案系統是暫存的，因此模型會在服務啟動時重新下載。
- KataGo 使用 Eigen CPU 後端，沒有 GPU；在 512 MB RAM 下，模型可能無法載入或被系統終止。必須選擇足夠小且相容的模型，並以實際部署測試為準。
- 免費方案適合實驗與個人測試，不保證高棋力、穩定性或多人同時對弈。若模型超過記憶體限制，不能靠修改程式解決，需更小模型或更高資源主機。
- Render 官方說明：<https://render.com/docs/free>、<https://render.com/docs/docker>。
- KataGo 官方專案與模型資訊：<https://github.com/lightvector/KataGo>、<https://github.com/lightvector/KataGo/releases>。

### 重要：目前仍是部署候選版，不是已驗證的正式服務
此包已加入容器建置與 Render Blueprint，但尚未在 Render 實際建置、下載模型或完成對弈壓力測試。原型仍缺完整終局計分、棋譜管理及可靠的悔棋／棋盤狀態同步；部署前應先補齊並測試。請勿把服務網址公開給大量使用者，直到完成房間隔離、請求限流及安全測試。
