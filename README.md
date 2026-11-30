# Journal Club 排表网站

纯静态网站（英文界面、深色科技风），免费挂在 GitHub Pages 上。每周一 13:00–14:00（美东时间），汇报人自动轮流。

- 首页显示下一次、接下来的安排、每个人下次汇报的日期、往期记录
- 登录后每个人可以在网页上填写论文（标题/作者/期刊/DOI/摘要）并上传 PDF
- 「管理」面板可以改成员、自动往后排表、跳过假期、单独加一期、改时间地点
- 「订阅日历」生成 `calendar.ics`，可加到 Google 日历 / Outlook，自动同步

所有数据都存在这个仓库里：`data/schedule.json`（排表）、`papers/`（PDF）、`calendar.ics`。网页上每次保存就是一次 git commit，历史都可追溯、可回滚。

---

## 一、第一次部署（约 10 分钟）

### 1. 在 GitHub 新建仓库
打开 https://github.com/new
- Repository name：`Journal_club`
- 选 **Public**（免费的 GitHub Pages 需要公开仓库）
- 不要勾选 “Add a README”
- 点 **Create repository**

### 2. 把本文件夹推上去
在终端运行（把 `你的用户名` 换掉）：

```bash
cd ~/Documents/journal-club
git init -b main
git add .
git commit -m "feat: journal club site"
git remote add origin git@github.com:Soulnature/Journal_club.git
git push -u origin main
```

### 3. 打开 GitHub Pages
仓库页面 → **Settings** → 左侧 **Pages** →
- Source：**Deploy from a branch**
- Branch：**main**，文件夹 **/ (root)** → **Save**

约 1 分钟后网站上线：`https://soulnature.github.io/Journal_club/`

### 4. 邀请组员
仓库 → **Settings** → **Collaborators** → **Add people**，输入每个人的 GitHub 用户名。对方会收到邮件，需要点接受。

---

## 二、怎么登录编辑（每个人做一次）

1. 打开网站，点右上角 **登录以编辑**
2. 点 **去 GitHub 创建 token**（会自动勾好 `public_repo` 权限）
   - Expiration 可以选 “No expiration” 或 1 年
   - 拉到最下面点 **Generate token**，复制 `ghp_...` 开头的字符串
3. 粘贴到网站里，点登录

token 只保存在自己浏览器里，之后打开网页自动是登录状态。换电脑需要重新粘贴。

登录后：
- 每一期右边有 **填写我的论文 / 编辑**：填论文信息、上传 PDF（≤25 MB）、标记“本周不开会”
- 页面最下面 **⚙ 管理**：改成员名单、自动排表、加一期、改时间地点

保存后自己马上能看到；没登录的人大约 1 分钟后能看到（GitHub Pages 重新构建）。

---

## 三、常见操作

| 想做的事 | 怎么做 |
|---|---|
| 某周放假 | 编辑那一期 → 勾选“本周不开会”；或排表时在“跳过的日期”填上 |
| 两个人换日期 | 分别编辑两期，互换汇报人 |
| 新成员加入 | 管理 → 汇报人，加一行；再让他成为仓库 Collaborator |
| 往后再排几轮 | 管理 → 自动排表，会接着上一个人继续轮 |
| 改时间/地点/Zoom | 管理 → 基本设置 |
| 撤销误操作 | 仓库的 Commits 页面能看到每次修改，可在 GitHub 上 revert |

也可以直接在 GitHub 网页上编辑 `data/schedule.json`，或用 “Add file → Upload files” 往 `papers/` 传 PDF——网站读取的就是这些文件。

---

## 注意

- 仓库是公开的，**上传的 PDF 任何人都能下载**。如果论文有版权顾虑，可以只填 DOI 链接不传 PDF。
- token 相当于密码：不要发给别人，不要在公共电脑上登录。泄露了去 https://github.com/settings/tokens 删除即可。
- 默认时区为 `America/New_York`，可在“基本设置”里修改。

## 开发

```bash
node --test tests/*.test.mjs        # 单元测试
python3 -m http.server 8000         # 本地预览 http://localhost:8000（本地只读，登录需在 js/config.js 填 owner/repo）
node scripts/build-data.mjs         # 手动改了 schedule.json 后重新生成 calendar.ics
```
