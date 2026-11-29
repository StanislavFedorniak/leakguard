server {
    listen 443 ssl;
    ssl_certificate_key /etc/ssl/private/shop.key;
    location /billing/ {
        proxy_set_header Authorization "Bearer <<secret:alnum40:medium>>";
        proxy_pass http://billing:8080;
    }
    location / {
        proxy_set_header X-Forwarded-Token $http_x_token;
    }
}
