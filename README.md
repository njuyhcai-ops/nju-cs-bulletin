# 计算机学院科创快报

南京大学计算机学院学生会学术科创部的活动总表。同学打开网页就能看竞赛、招聘、科研、讲座和截止日期；部员投稿后由管理员审核，通过才公开。

这个文件夹就是网站本身。推到 GitHub 后，用 Pages 发布，仓库根目录即网页。

## 本地先看

不要双击 `index.html`。在这个文件夹打开终端：

```powershell
python -m http.server 8765
```

浏览器打开 http://127.0.0.1:8765

此时还没接数据库，全院同学可以看总表。投稿要等下面的配置做完。想先自己点一遍审核，打开页脚「站点维护」，再点「在这台电脑上试用」。

- 部员口令：`member`
- 管理员口令：`kechuang-admin`

试用数据只在这台浏览器里。口令可以在 `js/config.js` 里改。

## 放到 GitHub Pages

仓库里只放本文件夹的内容，不要把整个「学术科创部」目录推上去，否则网页不在仓库根目录。

```powershell
cd 网站所在路径
git init
git add .
git commit -m "发布计算机学院科创快报"
```

在 GitHub 新建空仓库（建议名 `nju-cs-bulletin`），然后：

```powershell
git branch -M main
git remote add origin https://github.com/你的用户名/nju-cs-bulletin.git
git push -u origin main
```

仓库 Settings → Pages → Build and deployment → Deploy from a branch → `main` → `/ (root)`。

地址类似 `https://你的用户名.github.io/nju-cs-bulletin/`。海报二维码可以以后换成这个地址。

没接数据库时，这个地址已经能当公开总表用。数据来自 `data/activities.json`。

## 开通投稿和审核

用的是 [Supabase](https://supabase.com) 免费档。网页继续放在 GitHub Pages，数据库单独放在 Supabase。`anon public` 密钥本来就可以出现在网页里；**不要**把 `service_role` 填进 `js/config.js`。

1. 新建一个 Supabase 项目。
2. Authentication → Sign In / Providers → Email，关掉 **Confirm email**。这样部员注册后立刻能投稿。
3. 打开 SQL Editor。把 `supabase/schema.sql` 最后一行的 `you@smail.nju.edu.cn` 改成管理员邮箱（可以写多个人，每人一行）。整段粘贴运行。
4. Project Settings → API，复制 **Project URL** 和 **anon public** key，填进 `js/config.js` 的 `supabaseUrl`、`supabaseAnonKey`。
5. 把改过的 `config.js` 提交并推上去，等 Pages 更新。
6. 用管理员邮箱在网页上注册，进入「审核」，点「导入现有总表」。

部员自己注册就是使用者：只能投稿和看自己的审核结果。管理员可以收录、退回、直接收录、改重要程度、下架和删除。

如果某人先注册、后才被加进管理员，在 SQL Editor 再执行：

```sql
insert into public.admin_emails (email) values ('新管理员邮箱') on conflict do nothing;
update public.profiles set role = 'admin'
where id = (select id from auth.users where lower(email) = lower('新管理员邮箱'));
```

## 每天怎么用

- 同学：看「快报」或「总表」，用类型、快截止、四星及以上来筛。需要发年级群时，点「复制临近提醒」。
- 部员：投稿前先搜一下，避免和已有活动重复。提交后在「我的」里看待审核、已收录或退回原因。
- 管理员：在「审核」里处理投稿。自己看到的消息可以用「直接收录」，不用再绕一圈投稿。收集人数在「统计」里，按总表上的收集人计数。

「还有 N 天」「已结束」按打开网页的那台设备上的日期计算。

导出 CSV 用的是当前筛选结果，Excel 可以直接打开。

## 旧表进了网页之后

`data/activities.json` 由两期腾讯文档总表整理而来，第二期是累计表，正文以第二期为准。两条处理过：

- 「无偿献血」那一行的亮点实际写的是迎新晚会彩排，已改到「迎新晚会工作人员招募」。
- CSP 保留两条：认证本身，和南京大学考点。

旧表如果又更新了，把新的 xlsx 放回原来的位置，在本文件夹运行：

```powershell
python scripts/import_xlsx.py
```

然后让管理员再导入。数据库里已经有活动时，网页不会自动覆盖，避免和后来的投稿撞车。

旧链接仍可在「说明」页里对照：

- 总表：https://docs.qq.com/smartsheet/DSmFxZ3J6UVFFRVZs
- 收集表：https://docs.qq.com/smartsheet/form/JaqgrzQQEEVl%2Ft00i2h%2FvVLamN?tab=t00i2h
