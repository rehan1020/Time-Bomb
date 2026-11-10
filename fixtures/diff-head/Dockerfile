FROM node:20-alpine
WORKDIR /app
COPY certs/server.crt /etc/ssl/certs/server.crt
COPY package.json .
COPY src/ ./src/
CMD ["node", "src/routes.js"]
