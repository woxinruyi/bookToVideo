# 宝塔面板部署指南

> AI Anime Generator 项目宝塔面板部署说明

## 前置要求

- 已安装宝塔面板的服务器（推荐 CentOS 7+ / Ubuntu 18+）
- 服务器配置：2核4G内存以上
- 已安装 Nginx

## 部署步骤

### 1. 上传项目文件

将项目构建后的 `dist` 目录上传到服务器：

```bash
# 方法一：使用宝塔文件管理器
1. 登录宝塔面板
2. 进入"文件"菜单
3. 选择网站根目录（如：/www/wwwroot/yourdomain.com）
4. 上传 dist 目录下的所有文件

# 方法二：使用 FTP/SFTP 工具
# 将 dist 目录内容上传到服务器指定目录
```

### 2. 在宝塔创建网站

1. 登录宝塔面板
2. 进入"网站"菜单
3. 点击"添加站点"
4. 填写以下信息：
   - **域名**：填写你的域名（如：ai.example.com）
   - **根目录**：选择上传的文件目录
   - **PHP版本**：选择"纯静态"（本项目为纯前端项目）
   - **数据库**：不需要（本项目为纯前端项目）
5. 点击"提交"

### 3. 配置 Nginx

进入宝塔面板 → 网站 → 设置 → 配置文件，修改为以下内容：

```nginx
server {
    listen 80;
    server_name yourdomain.com;  # 替换为你的域名
    
    root /www/wwwroot/yourdomain.com;  # 替换为你的网站根目录
    index index.html;
    
    # Gzip 压缩配置
    gzip on;
    gzip_vary on;
    gzip_min_length 1024;
    gzip_types text/plain text/css text/xml text/javascript application/x-javascript application/xml+rss application/json;
    
    # 静态资源缓存
    location ~* \.(js|css|png|jpg|jpeg|gif|ico|svg|woff|woff2|ttf|eot)$ {
        expires 1y;
        add_header Cache-Control "public, immutable";
    }
    
    # SPA 路由支持
    location / {
        try_files $uri $uri/ /index.html;
    }
    
    # 安全配置
    location ~ /\. {
        deny all;
    }
}
```

### 4. 配置 HTTPS（推荐）

1. 进入宝塔面板 → 网站 → 设置 → SSL
2. 选择"Let's Encrypt"免费证书
3. 点击"申请"
4. 开启"强制HTTPS"

### 5. 配置反向代理（如需代理后端API）

如果需要代理后端 API 服务，在 Nginx 配置中添加：

```nginx
# API 反向代理配置
location /api/ {
    proxy_pass http://127.0.0.1:3000;  # 后端服务地址
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection 'upgrade';
    proxy_set_header Host $host;
    proxy_cache_bypass $http_upgrade;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

### 6. 性能优化建议

#### 开启 Brotli 压缩

1. 进入宝塔面板 → 软件商店
2. 安装 "Nginx Brotli" 插件
3. 在 Nginx 配置中添加：

```nginx
brotli on;
brotli_comp_level 6;
brotli_types text/plain text/css text/xml text/javascript application/x-javascript application/xml+rss application/json;
```

#### 配置 CDN（可选）

推荐使用 CDN 加速静态资源：

- 国内：阿里云 CDN、腾讯云 CDN、七牛云
- 国外：Cloudflare、AWS CloudFront

### 7. 安全加固

#### 配置防火墙

1. 进入宝塔面板 → 安全
2. 开放必要端口：80、443
3. 关闭其他不必要端口

#### 配置访问限制

在 Nginx 配置中添加：

```nginx
# 限制访问频率
limit_req_zone $binary_remote_addr zone=one:10m rate=10r/s;

location / {
    limit_req zone=one burst=20 nodelay;
    try_files $uri $uri/ /index.html;
}
```

### 8. 监控与日志

#### 查看访问日志

1. 进入宝塔面板 → 网站 → 日志
2. 查看"访问日志"和"错误日志"

#### 配置日志分析

推荐使用宝塔的"网站监控报表"插件进行流量分析。

### 9. 备份策略

#### 自动备份

1. 进入宝塔面板 → 计划任务
2. 添加备份任务：
   - 任务类型：备份网站
   - 执行周期：每天
   - 保留份数：7份

#### 手动备份

```bash
# 在宝塔终端执行
cd /www/backup
tar -czf backup_$(date +%Y%m%d).tar.gz /www/wwwroot/yourdomain.com
```

### 10. 常见问题

#### Q1: 页面刷新后 404

**原因**：SPA 路由未正确配置

**解决**：确保 Nginx 配置中有 `try_files $uri $uri/ /index.html;`

#### Q2: 静态资源加载慢

**解决**：
1. 开启 Gzip/Brotli 压缩
2. 配置 CDN
3. 增加服务器带宽

#### Q3: 跨域问题

**解决**：在 Nginx 配置中添加 CORS 头：

```nginx
add_header 'Access-Control-Allow-Origin' '*';
add_header 'Access-Control-Allow-Methods' 'GET, POST, OPTIONS';
add_header 'Access-Control-Allow-Headers' 'DNT,User-Agent,X-Requested-With,If-Modified-Since,Cache-Control,Content-Type,Range';
```

#### Q4: 证书自动续期失败

**解决**：
1. 检查域名 DNS 解析是否正确
2. 确保 80 端口可访问
3. 手动删除证书后重新申请

## 快速部署命令

```bash
# 1. 上传文件到服务器
scp -r dist/* root@yourserver:/www/wwwroot/yourdomain.com/

# 2. 设置文件权限
ssh root@yourserver
cd /www/wwwroot/yourdomain.com
chown -R www:www .
chmod -R 755 .

# 3. 重启 Nginx
nginx -t && nginx -s reload
```

## 维护建议

- **定期更新**：关注项目更新，及时升级版本
- **监控性能**：定期检查服务器资源使用情况
- **备份重要数据**：定期备份网站文件和配置
- **安全审计**：定期检查安全日志，及时处理异常

## 技术支持

如遇部署问题，请联系：
- 项目仓库：https://gitcode.com/woxinruyi/director-dongman-video
- 官方文档：https://lcn5lluoc63n.feishu.cn/docx/LtPldsmm7oR9XaxdBP7casW0nUJ

---

*部署完成后，记得测试所有功能是否正常运行！*
