# SQL 练习室

给零基础学习者的浏览器 SQL 练习工具。23 节教程、20 个引导练习、80 道渐进题目、38 张语法与函数卡片。

## 使用

在发布后的 GitHub Pages 网址中打开即可。无需登录，查询在浏览器 Web Worker 中使用 SQLite WebAssembly 运行，SQL 和学习记录不发送到服务器。

学习进度保存在当前浏览器。切换设备或网址前，先在“设置与备份”导出 JSON，再到新网址导入。

首次打开需要网络；等待“离线资源已就绪”后，出行前请实际断网刷新并运行一道题。浏览器清理缓存会影响离线使用。

## GitHub Pages 发布

将本目录文件提交到仓库 main 分支。打开仓库 Settings → Pages，Source 选择 Deploy from a branch，Branch 选择 main，目录选择 / (root)，保存。发布完成后使用 Pages 页面提供的 HTTPS 网址。

所有应用资源均使用相对路径，支持 GitHub Pages 的仓库子目录网址。仓库根目录保留 .nojekyll，直接发布静态文件，无需安装依赖或构建。

## 内容与许可

题库数据为教学用的虚构数据。这里没有网站作者或访客的进度、草稿、云账号凭据或 API 密钥。
sql.js 许可证见 vendor/sqljs-LICENSE.txt。

GitHub Pages 的实际访问情况因用户所在网络而异；请邀请目标用户测试页面加载、SQL 运行和草稿保存。
