# LINE 官方帳號全套個性視覺規格與實作交接（給 Claude）

> 對象：LINE 官方帳號「BKE數位部小幫手」（`@016owkco`）  
> 視覺語言：**流螢（Firefly）實體工藝系** — 霧面素瓷白 `#FBF9F4` × 青玉綠 `#1A7A65` × 拉絲古銅 `#B08040` × 深炭石墨 `#1A2B29`  
> 視覺預覽總覽圖：[`design/line-ui-preview.png`](./line-ui-preview.png)

---

## 一、LINE 平台可客製化總盤點（能力邊界）

| 介面位置 | 能否客製 | 目前狀態 | 對應檔案／實作位置 |
|---|---|---|---|
| **帳號大頭貼** | 可（1:1 圓形裁切） | 已上線（v3.1） | `design/avatar.png`（1080×1080） |
| **商業簡介背景圖** | 可（2:1 橫幅） | 已上線（v3.1） | `design/line-cover.png`（1440×720） |
| **商業簡介主題色** | 可（後台選色） | 待後台確認 | LINE OA Manager「基本檔案 → 商業簡介 → 背景顏色」建議 `#1A7A65`（或深炭 `#1E2424`） |
| **圖文選單（6 格）** | 可（2500×1686 < 1 MB） | 已上線（v3.1） | `design/richmenu.png` |
| **圖文選單列名稱（Chat Bar）** | 可（後台設定 ≤ 14 字） | 可自訂 | 建議：`開啟選單` 或 `數位部功能選單` |
| **加好友歡迎卡／主選單卡** | 可（Flex Message + Hero 橫幅） | **本次新增設計** | `design/line-flex-welcome.png` + `Line.gs` `helpMsg()` |
| **進度通知／待辦審核卡** | 可（Flex Message 全客製） | **本次升級設計** | `Line.gs` `bubble()` + 7 種流螢狀態語意色階 |
| **排程日期選擇卡** | 可（Flex Message + `datetimepicker`） | **本次升級設計** | 取代舊版 `buttons()` template（`Line.gs` L346, L350） |
| **退回原因選擇卡** | 可（Flex Message + Quick Reply） | **本次新增設計** | 同時相容手機與無 Quick Reply 的電腦版 LINE |
| **系統回饋對話微卡** | 可（Compact Flex Card） | **本次新增設計** | 取代核准／退回／排程／綁定完成的純文字氣泡 |
| **Quick Reply 膠囊圖示** | 可（`imageUrl` 1:1 PNG） | **本次新增設計** | `design/line-icons/qr-*.png`（8 枚 128×128 PNG） |
| **分場景發訊者子頭像／名稱** | 可（Messaging API `sender`） | **本次新增設計（選配）** | `design/line-icons/sender-*.png`（3 枚 256×256 PNG） |
| **聊天室背景桌布** | **不可**（平台鎖死） | — | 由每位使用者的 LINE App 個人設定控制，官方帳號無 API 可改 |
| **純文字氣泡外型與尾巴** | **不可**（平台鎖死） | — | 受使用者 LINE 主題控制；改發 Compact Flex 微卡即可突破限制 |

---

## 二、已部署至 GitHub Pages 的 HTTPS 圖片清單

> 以下檔案均已推至 `main` 與 `gh-pages`，LINE 伺服器可直接以 HTTPS 讀取：

- **歡迎／主選單 Hero 橫幅（1200×450，8:3，487.7 KB）**  
  `https://bkemkt006-sudo.github.io/digital-dept/design/line-flex-welcome.png`

- **Quick Reply 快速回覆圖示（128×128 透明底 PNG，各 4.6～7.5 KB）**
  - 查進度：`https://bkemkt006-sudo.github.io/digital-dept/design/line-icons/qr-progress.png`
  - 綁定通知：`https://bkemkt006-sudo.github.io/digital-dept/design/line-icons/qr-bind.png`
  - 資料不足：`https://bkemkt006-sudo.github.io/digital-dept/design/line-icons/qr-missing.png`
  - 主管確認：`https://bkemkt006-sudo.github.io/digital-dept/design/line-icons/qr-manager.png`
  - 不在範圍：`https://bkemkt006-sudo.github.io/digital-dept/design/line-icons/qr-scope.png`
  - 其他原因：`https://bkemkt006-sudo.github.io/digital-dept/design/line-icons/qr-edit.png`
  - 撞名人員：`https://bkemkt006-sudo.github.io/digital-dept/design/line-icons/qr-person.png`
  - 取消：`https://bkemkt006-sudo.github.io/digital-dept/design/line-icons/qr-cancel.png`

- **Sender 分場景子頭像（256×256 1:1 PNG，各 ~70 KB，100% 圓形安全區）**
  - `BKE 審核提醒`（古銅金環）：`https://bkemkt006-sudo.github.io/digital-dept/design/line-icons/sender-approver.png`
  - `BKE 排程進度`（青玉綠環）：`https://bkemkt006-sudo.github.io/digital-dept/design/line-icons/sender-schedule.png`
  - `BKE 退回通知`（朱砂紅環）：`https://bkemkt006-sudo.github.io/digital-dept/design/line-icons/sender-alert.png`

---

## 三、可直接貼入 `apps-script/Line.gs` 的實作範例

> 下列函式完全對齊現有 `Line.gs` 的變數與動作（`SITE`, `LIFF_ID`, `STEPS`, `STEP_AT`, `md()`, `actionsFor()`, `picker()`, `pb()`），**不改動任何業務邏輯與後端欄位**。

### 1. 常數設定（圖片 URL、流螢狀態色表、Quick Reply 圖示、Sender 選配）

```javascript
const DESIGN_BASE = SITE + 'design/';
const FLEX_WELCOME_IMG = DESIGN_BASE + 'line-flex-welcome.png';

const QR_ICON = {
  progress: DESIGN_BASE + 'line-icons/qr-progress.png',
  bind:     DESIGN_BASE + 'line-icons/qr-bind.png',
  missing:  DESIGN_BASE + 'line-icons/qr-missing.png',
  manager:  DESIGN_BASE + 'line-icons/qr-manager.png',
  scope:    DESIGN_BASE + 'line-icons/qr-scope.png',
  edit:     DESIGN_BASE + 'line-icons/qr-edit.png',
  person:   DESIGN_BASE + 'line-icons/qr-person.png',
  cancel:   DESIGN_BASE + 'line-icons/qr-cancel.png'
};

// 選配：掛在 message 物件上的 sender 欄位（name <= 20 字元）
const SENDER = {
  approver: { name: 'BKE 審核提醒', iconUrl: DESIGN_BASE + 'line-icons/sender-approver.png' },
  schedule: { name: 'BKE 排程進度', iconUrl: DESIGN_BASE + 'line-icons/sender-schedule.png' },
  alert:    { name: 'BKE 退回通知', iconUrl: DESIGN_BASE + 'line-icons/sender-alert.png' }
};

// [headerBg, headerText, topBarColor, stepActiveColor, stepActiveText]
const TONE = {
  '待主管審核': ['#F6EFE2', '#7A5318', '#B08040', '#B08040', '#7A5318'],
  '已核准':     ['#E6F2EE', '#125B4A', '#1A7A65', '#1A7A65', '#125B4A'],
  '排程中':     ['#E4F0EE', '#14504A', '#267B73', '#1A7A65', '#125B4A'],
  '進行中':     ['#1A2B29', '#F5F2EA', '#3EB89A', '#1A7A65', '#125B4A'],
  '待驗收':     ['#F7ECE5', '#874124', '#C26B3F', '#C26B3F', '#874124'],
  '已結案':     ['#EFECE5', '#57524A', '#6B655C', '#6B655C', '#57524A'],
  '退回':       ['#F9EAE7', '#8E2E24', '#B84233', '#B84233', '#8E2E24']
};
```

### 2. 共用 Flex 按鈕／鍵值輔助函式

```javascript
function kv(k, v) {
  return {
    type: 'box', layout: 'baseline', spacing: 'sm',
    contents: [
      { type: 'text', text: k, size: 'xs', color: '#7C756B', flex: 2 },
      { type: 'text', text: String(v || '—'), size: 'xs', color: '#221D1A', weight: 'bold', wrap: true, flex: 5 }
    ]
  };
}

// 客製色按鈕盒（可精準控制淡朱砂底＋深朱砂字、暖瓷灰底＋墨黑字）
function softBtn(action, bg, fg) {
  return {
    type: 'box', layout: 'vertical', flex: 1,
    backgroundColor: bg || '#EFECE5', cornerRadius: '8px',
    paddingTop: '9px', paddingBottom: '9px', paddingStart: '10px', paddingEnd: '10px',
    justifyContent: 'center', alignItems: 'center',
    action: action,
    contents: [{ type: 'text', text: action.label, size: 'sm', weight: 'bold', color: fg || '#221D1A', align: 'center' }]
  };
}

function qrItem(action, iconKey) {
  const it = { type: 'action', action: action };
  if (iconKey && QR_ICON[iconKey]) it.imageUrl = QR_ICON[iconKey];
  return it;
}
```

### 3. 升級版進度／待辦審核卡片 — `bubble(rec, me)`

```javascript
function bubble(rec, me) {
  const s = rec.summary || {}, p = rec.plan, rv = rec.review, back = rec.status === '退回';
  const at = STEP_AT[rec.status] != null ? STEP_AT[rec.status] : 0;
  const t = TONE[rec.status] || TONE['已結案'];
  const rows = [];
  if (p && p.start) { rows.push(kv('排程', md(p.start) + '～' + md(p.end))); rows.push(kv('負責', p.owner)); }
  if (back && rv && rv.note) rows.push(kv('退回原因', rv.note));
  rows.push(kv('申請', ((s.dept || '') + ' ' + (s.name || '')).trim()));

  const acts = actionsFor(rec, me);
  const foot = [];
  if (acts.length === 2) {
    // 雙按鈕並排（例如：核准＋退回、開始進行＋重新排程）
    const secondIsReject = acts[1].label === '退回';
    foot.push({
      type: 'box', layout: 'horizontal', spacing: 'sm',
      contents: [
        softBtn(acts[0], '#1A7A65', '#FAF7F0'),
        softBtn(acts[1], secondIsReject ? '#F9EAE7' : '#EFECE5', secondIsReject ? '#8E2E24' : '#221D1A')
      ]
    });
  } else if (acts.length === 1) {
    foot.push(softBtn(acts[0], '#1A7A65', '#FAF7F0'));
  }
  foot.push({
    type: 'button', style: 'link', color: '#1A7A65', height: 'sm',
    action: { type: 'uri', label: '看詳細', uri: 'https://liff.line.me/' + LIFF_ID + '/track.html?id=' + encodeURIComponent(rec.id) }
  });

  return {
    type: 'bubble', size: 'kilo',
    styles: {
      body: { backgroundColor: '#FBF9F4' },
      footer: { backgroundColor: '#FBF9F4', separator: true, separatorColor: '#EAE4D8' }
    },
    header: {
      type: 'box', layout: 'vertical', paddingAll: '0px',
      contents: [
        { type: 'box', layout: 'vertical', height: '4px', backgroundColor: t[2], contents: [] },
        {
          type: 'box', layout: 'horizontal', backgroundColor: t[0],
          paddingTop: '11px', paddingBottom: '11px', paddingStart: '14px', paddingEnd: '14px',
          contents: [
            { type: 'text', text: rec.status, weight: 'bold', size: 'sm', color: t[1], flex: 1 },
            { type: 'text', text: rec.id, size: 'xs', color: t[1], align: 'end', gravity: 'center' }
          ]
        }
      ]
    },
    body: {
      type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '14px',
      contents: [
        { type: 'text', text: s.title || '（無標題）', weight: 'bold', size: 'md', color: '#221D1A', wrap: true, maxLines: 3 },
        {
          type: 'box', layout: 'horizontal', spacing: 'xs', margin: 'md',
          contents: STEPS.map((_, i) => ({
            type: 'box', layout: 'vertical', contents: [], height: '5px', cornerRadius: '3px',
            backgroundColor: i <= at ? t[3] : '#DDD7CB', flex: 1
          }))
        },
        {
          type: 'box', layout: 'horizontal', spacing: 'xs',
          contents: STEPS.map((lbl, i) => ({
            type: 'text', text: back && i === 1 ? '退回' : lbl, size: 'xxs', align: 'center', flex: 1,
            color: i === at ? t[4] : '#8A8378', weight: i === at ? 'bold' : 'regular'
          }))
        },
        {
          type: 'box', layout: 'vertical', spacing: 'xs', margin: 'md',
          backgroundColor: '#F3EFE6', cornerRadius: '8px', paddingAll: '10px',
          contents: rows
        }
      ]
    },
    footer: { type: 'box', layout: 'vertical', spacing: 'xs', paddingAll: '10px', contents: foot }
  };
}
```

### 4. 升級版歡迎／主選單小卡 — `helpMsg(me)`

```javascript
function helpMsg(me) {
  const row = (a, b) => ({ type: 'box', layout: 'horizontal', spacing: 'sm', contents: [a, b] });
  const body = [];
  if (me) {
    body.push({
      type: 'box', layout: 'horizontal', backgroundColor: '#E6F2EE', cornerRadius: '4px',
      paddingTop: '4px', paddingBottom: '4px', paddingStart: '9px', paddingEnd: '9px',
      contents: [{
        type: 'text',
        text: (me.role === 'approver' ? '主管權限' : '數位發展部權限') + '・' + me.name,
        size: 'xs', weight: 'bold', color: '#125B4A'
      }]
    });
  }
  body.push(row(
    softBtn({ type: 'uri', label: '填需求單', uri: 'https://liff.line.me/' + LIFF_ID }, '#1A7A65', '#FAF7F0'),
    softBtn({ type: 'message', label: '查進度', text: '查進度' }, '#EFECE5', '#221D1A')
  ));
  body.push(row(
    softBtn({ type: 'uri', label: '綁定通知', uri: 'https://liff.line.me/' + LIFF_ID + '/bind.html' }, '#EFECE5', '#221D1A'),
    softBtn({ type: 'uri', label: '網頁查詢', uri: SITE + 'track.html' }, '#EFECE5', '#221D1A')
  ));
  body.push({
    type: 'text', text: '直接傳單號可查進度；傳「綁定 姓名」可快速綁定。',
    size: 'xs', color: '#7C756B', wrap: true, margin: 'sm'
  });

  return {
    type: 'flex',
    altText: 'BKE 數位部小幫手選單：填需求單、查進度、綁定通知、網頁查詢',
    contents: {
      type: 'bubble', size: 'kilo',
      styles: { body: { backgroundColor: '#FBF9F4' } },
      hero: {
        type: 'image', url: FLEX_WELCOME_IMG,
        size: 'full', aspectRatio: '8:3', aspectMode: 'cover'
      },
      body: { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '14px', contents: body }
    }
  };
}
```

### 5. 排程日期選擇卡 — `planCard()`（取代舊 `buttons()` template）

```javascript
// phase: '1/2' (選開始日) 或 '2/2' (選結束日)
function planCard(id, phase, title, hintLabel, hintValue, dateAction) {
  return {
    type: 'flex',
    altText: id + ' ' + title + '（' + hintLabel + ' ' + hintValue + '）',
    sender: SENDER.schedule, // 可選
    contents: {
      type: 'bubble', size: 'kilo',
      styles: {
        body: { backgroundColor: '#FBF9F4' },
        footer: { backgroundColor: '#FBF9F4', separator: true, separatorColor: '#EAE4D8' }
      },
      header: {
        type: 'box', layout: 'vertical', paddingAll: '0px',
        contents: [
          { type: 'box', layout: 'vertical', height: '4px', backgroundColor: '#1A7A65', contents: [] },
          {
            type: 'box', layout: 'horizontal', backgroundColor: '#1E2424',
            paddingTop: '11px', paddingBottom: '11px', paddingStart: '14px', paddingEnd: '14px',
            contents: [
              { type: 'text', text: '排程設定 · ' + phase, weight: 'bold', size: 'sm', color: '#F5F2EA', flex: 1 },
              { type: 'text', text: id, size: 'xs', color: '#CFC9BC', align: 'end', gravity: 'center' }
            ]
          }
        ]
      },
      body: {
        type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '14px',
        contents: [
          { type: 'text', text: title, weight: 'bold', size: 'md', color: '#221D1A' },
          {
            type: 'box', layout: 'baseline', spacing: 'sm',
            backgroundColor: '#F3EFE6', cornerRadius: '8px', paddingAll: '10px',
            contents: [
              { type: 'text', text: hintLabel, size: 'xs', color: '#7C756B', flex: 2 },
              { type: 'text', text: hintValue, size: 'sm', weight: 'bold', color: '#125B4A', flex: 4 }
            ]
          }
        ]
      },
      footer: {
        type: 'box', layout: 'vertical', paddingAll: '10px',
        contents: [{ type: 'button', style: 'primary', color: '#1A7A65', height: 'sm', action: dateAction }]
      }
    }
  };
}
```

### 6. 退回原因卡片（相容電腦版＋附 Quick Reply 客製圖示）— `rejectCard(id)`

```javascript
function rejectCard(id) {
  const reasons = [
    ['資料不足', 'missing'],
    ['請先跟部門主管確認', 'manager'],
    ['不在處理範圍', 'scope']
  ];
  const webUri = 'https://liff.line.me/' + LIFF_ID + '/track.html?id=' + encodeURIComponent(id) + '&act=reject';
  const bodyBtns = reasons.map(r => softBtn({ type: 'message', label: r[0], text: r[0] }, '#EFECE5', '#221D1A'));
  bodyBtns.push(softBtn({ type: 'uri', label: '填寫其他原因（開網頁）', uri: webUri }, '#F9EAE7', '#8E2E24'));
  bodyBtns.push({ type: 'button', style: 'link', color: '#7C756B', height: 'sm', action: { type: 'message', label: '取消', text: '取消' } });

  return {
    type: 'flex',
    altText: '選擇 ' + id + ' 的退回原因',
    sender: SENDER.alert, // 可選
    quickReply: {
      items: reasons.map(r => qrItem({ type: 'message', label: r[0], text: r[0] }, r[1]))
        .concat([
          qrItem({ type: 'uri', label: '其他原因', uri: webUri }, 'edit'),
          qrItem({ type: 'message', label: '取消', text: '取消' }, 'cancel')
        ])
    },
    contents: {
      type: 'bubble', size: 'kilo',
      styles: { body: { backgroundColor: '#FBF9F4' } },
      header: {
        type: 'box', layout: 'vertical', paddingAll: '0px',
        contents: [
          { type: 'box', layout: 'vertical', height: '4px', backgroundColor: '#B84233', contents: [] },
          {
            type: 'box', layout: 'horizontal', backgroundColor: '#F9EAE7',
            paddingTop: '11px', paddingBottom: '11px', paddingStart: '14px', paddingEnd: '14px',
            contents: [
              { type: 'text', text: '選擇退回原因', weight: 'bold', size: 'sm', color: '#8E2E24', flex: 1 },
              { type: 'text', text: id, size: 'xs', color: '#8E2E24', align: 'end', gravity: 'center' }
            ]
          }
        ]
      },
      body: { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '14px', contents: bodyBtns }
    }
  };
}
```

### 7. 系統操作回饋微卡（取代關鍵純文字回覆）— `noticeCard()`

```javascript
// kind: 'ok' | 'info' | 'warn'
function noticeCard(kind, title, detail, quickItems, senderObj) {
  const pal = {
    ok:   ['#1A7A65', '#125B4A'],
    info: ['#B08040', '#7A5318'],
    warn: ['#B84233', '#8E2E24']
  }[kind] || ['#1A7A65', '#125B4A'];

  const msg = {
    type: 'flex',
    altText: title + (detail ? '：' + detail : ''),
    contents: {
      type: 'bubble', size: 'kilo',
      body: {
        type: 'box', layout: 'horizontal', paddingAll: '0px', backgroundColor: '#FBF9F4',
        contents: [
          { type: 'box', layout: 'vertical', width: '5px', backgroundColor: pal[0], contents: [] },
          {
            type: 'box', layout: 'vertical', flex: 1, paddingAll: '12px', spacing: 'xs',
            contents: [
              { type: 'text', text: title, weight: 'bold', size: 'sm', color: pal[1], wrap: true },
              detail ? { type: 'text', text: detail, size: 'xs', color: '#5B554C', wrap: true } : null
            ].filter(Boolean)
          }
        ]
      }
    }
  };
  if (quickItems && quickItems.length) msg.quickReply = { items: quickItems };
  if (senderObj) msg.sender = senderObj;
  return msg;
}
```

---

## 四、給 Claude 的接線對照表

1. **`Line.gs` `helpMsg(me)`** → 換成第 4 節版本（自動涵蓋 `follow` 加好友歡迎＋電腦版選單＋「說明／選單」）。
   - *注意*：請確認 LINE OA Manager 後台「回應設定 → 加入好友的歡迎訊息」已關閉，避免與 Webhook `follow` 事件重複發兩則。
2. **`Line.gs` `bubble(rec, me)` + `TONE`** → 換成第 1、3 節版本；推播 `cardFor()` 可依狀態選配加上 `sender: SENDER.approver / schedule / alert`。
3. **`Line.gs` `onPostback` `case 'plan'` / `'pstart'`** → 改呼叫 `planCard(...)`，淘汰舊 `buttons()` template。
4. **`Line.gs` `onPostback` `case 'reject'`** → 改呼叫 `rejectCard(id)`，電腦版也能直接點退回原因。
5. **`Line.gs` `act()`、`bindByName()` 關鍵完成回覆** → 改用 `noticeCard('ok' / 'info' / 'warn', ...)`，並於 `quickReply` 使用 `qrItem(..., 'progress' / 'person')`。
6. **LINE OA Manager 後台微調（人工點一次）**：
   - 基本檔案 → 商業簡介 → 設計 → 背景顏色：設為 `#1A7A65`（深松石青）或 `#1E2424`（深炭墨）。
   - 圖文選單 → 選單列顯示文字：設為 `開啟選單` 或 `數位部功能選單`。
