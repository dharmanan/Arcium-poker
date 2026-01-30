FROM node:20-slim

WORKDIR /app

COPY package.json package-lock.json* yarn.lock* ./
RUN npm install

COPY . .

ENV NODE_ENV=production

CMD ["npm", "run", "bot:worker"]
