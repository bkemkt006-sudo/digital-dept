# 數位發展部 需求申請單

- 申請單：https://bkemkt006-sudo.github.io/digital-dept/
- 後台：https://bkemkt006-sudo.github.io/digital-dept/admin.html（需求統整）、admin.html#edit（表單編輯）
- 空白紙本（A4）：[blank-form.pdf](blank-form.pdf)

## 在自己電腦上用
雙擊 `start.bat`，會自動開瀏覽器（申請單 http://localhost:8765/ ，後台 http://localhost:8765/admin.html）。黑色視窗開著就能用，關掉就停止。直接雙擊 html 讀不到 `form.json`，所以要用 `start.bat`。

## 檔案
- `form.json`：表單全部內容（文字、流程、優先等級、部門與人員、欄位）。前台讀它顯示，後台改它。
- `index.html`：申請單。按「送出申請」直接存進 Google 試算表；也可列印空白紙本。
- `admin.html`：後台。可新增、刪除、修改、排序欄位與選項，管理部門、主管、成員；「發布」用 GitHub 權杖把 `form.json` 寫回 `gh-pages` 與 `main`。
- `track.html`：同仁查進度（單號＋申請人姓名）。
- `requests.js`：後台「需求統整」：PIN 登入（主管／數位發展部）、清單、主管核准／退回、排程、進度、留言、匯出 CSV。
- `apps-script/Line.gs`：LINE 機器人（查進度、通知、在 LINE 審核排程）。金鑰放 Apps Script「指令碼屬性」的 `LINE_TOKEN`。
- `apps-script/Code.gs`：後端（Google 試算表＋Apps Script）。部署步驟見後台「需求統整」頁；網址填在 `form.json` 的 `backend.url`（後台「發布設定」）。沒填時同仁無法送出。
- `fx.js`：自製下拉、日期選單與動畫。
- `style.css`：共用樣式。

## 流程
待主管審核 →（主管）核准／退回 →（數位發展部）排程中 → 進行中 → 待驗收 → 已結案。主管核准前不能排程。

## 注意
- 網站從 `gh-pages` 分支發布。改程式後 `main`、`gh-pages` 都要推；後台發布會同時更新兩個分支的 `form.json`，改程式前先拉最新。
- 倉庫是公開的，`form.json` 裡的部門、人名任何人都看得到。
