FROM node:22-alpine
WORKDIR /app
COPY frontend/index.html frontend/app.js frontend/style.css ./
COPY frontend/server.mjs ./server.mjs
ENV PORT=3000
EXPOSE 3000
CMD ["node", "server.mjs"]
