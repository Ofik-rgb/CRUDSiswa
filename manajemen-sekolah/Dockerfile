# Tahap Build
FROM node:20-alpine as build-stage
WORKDIR /app
COPY package*.json ./
RUN npm install --legacy-peer-deps
COPY . .
RUN npm run build

# Tahap Production dengan Nginx
FROM nginx:alpine
# Sesuaikan /app/dist jika Anda pakai Vite, atau /app/build jika pakai CRA
COPY --from=build-stage /app/dist /usr/share/nginx/html

# Konfigurasi Nginx agar mendukung React Router (mencegah 404 saat refresh)
RUN echo 'server { \
    listen 80; \
    location / { \
        root /usr/share/nginx/html; \
        index index.html index.htm; \
        try_files $uri $uri/ /index.html; \
    } \
    location /api/ { \
        proxy_pass http://backend:5000; \
    } \
}' > /etc/nginx/conf.d/default.conf

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]