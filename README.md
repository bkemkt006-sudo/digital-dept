# 數位發展部 需求申請單

- 申請單：https://bkemkt006-sudo.github.io/digital-dept/
- 後台：https://bkemkt006-sudo.github.io/digital-dept/admin.html
- 空白紙本（A4）：[blank-form.pdf](blank-form.pdf)

## 檔案
- `form.json`：表單全部內容（文字、流程、優先等級、部門與人員、欄位）。前台讀它顯示，後台改它。
- `index.html`：申請單。純前端、不上傳資料；填完產生文字複製傳給數位發展部，或列印紙本。
- `admin.html`：後台。可新增、刪除、修改、排序欄位與選項，管理部門、主管、成員；「發布」用 GitHub 權杖把 `form.json` 寫回 `gh-pages` 與 `main`。
- `style.css`：共用樣式。

## 注意
- 網站從 `gh-pages` 分支發布。改程式後 `main`、`gh-pages` 都要推；後台發布會同時更新兩個分支的 `form.json`，改程式前先拉最新。
- 倉庫是公開的，`form.json` 裡的部門、人名任何人都看得到。
